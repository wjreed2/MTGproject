'use strict';
// Reader for the part copy_spell (P21, 9 Dec): every wording decision about copying a spell or an ability on the stack is
// made here, once, when the card is loaded. The handler (effects.js OPS.copy_spell and copyStackSpell, Game#castable /
// activatable's "a spell to copy" checks) reads only `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'copy'      copy a spell and/or ability on the stack
//          'noop'      a piece of the sentence filed on its own ("You may choose new targets for the copies."): its
//                      meaning is on the copy effects beside it (newTargets)
//          'cast_copy' the card exiled with this permanent is copied and the copy cast without paying its mana cost
//                      (`of` 'exiled_with', `free`; Isochron Scepter; `all`: each card exiled with it, Arcane Bombardment)
//          'by'        another part does it (`by`: 'cast_copy' = "copy it, and you may cast the copy" of a card in exile or a
//                      graveyard: the cast is the next clause's (play_from_zone / Game#castCopyOf); 'splice' / 'prepared' /
//                      'cipher' = that mechanic's own code)
//          'unread'    not understood: the handler records a gap and does nothing
//   what   'spell' | 'ability' | 'spell_or_ability'
//   src    'target'  a target chosen as it goes on the stack: `spells` (alternatives { types, notTypes }), `abilities`
//                    ({ activated, triggered, from }), `ctl` ('you' | null), `mv` ({ op, n }), `notCast` (a spell that wasn't
//                    cast), `nTargets` (1 or 'any': "copy any number of target instant and/or sorcery spells")
//          'evt'     the trigger's own object ("copy that spell", "copy it": the spell just cast, the ability just activated)
//          'self'    this spell, as it resolves ("you may copy this spell")
//          'newest'  the newest other spell or ability of yours on the stack (older data with no target words)
//          'all'     every spell you control on the stack, then every other activated and triggered ability you control
//   n      { k: 'fixed', n } | { k: 'count', of } (the effect's own count, F.quantity) | { k: 'commander' } (times you've
//          cast your commander from the command zone) | { k: 'storm_before' } (other instant and sorcery spells you've
//          cast before it this turn) | { k: 'per_creature' } (one copy for each other creature you control the spell could
//          target, each copy targeting a different one)
//   newTargets  'may' ("you may choose new targets for the copy": the copier may change any, all or none, each new one
//          legal, 707.10c) | 'keep' (the copy has the same targets)
//   copier 'you' | 'each_other' (each other player copies it, Hive Mind: other than the spell's controller) | 'that' ("that
//          player may copy this spell": `thatIs` 'target_player' | 'removed_controller' (of the permanent it removed); T26)
//   may    "you may copy"; once ("do this only once each turn"); except { notLegendary, colour }
//   unread the words, when not understood
//
// def.rdTwin: "If you would copy a spell one or more times, instead copy it that many times plus an additional time"
// (Twinning Staff), a replacement every copy of a spell its controller makes reads (copyStackSpell).
// rec.a.trigger.rdCopyWatch: "Whenever you copy a[n instant | instant or sorcery] spell" (Kalamax): { instant } —
// copyStackSpell puts it on the stack for each copy.

const { lc, num, assign } = require('./clauses');
const VERB = /\bcop(?:y|ies)\b/;
const TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'battle', 'land', 'permanent', 'aura'];
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const NEW_T = /\b(?:you may|and may|each of those players may|may) choose (?:a )?new targets? for (?:the|that|their) cop(?:y|ies)\b/;
const TIMES = { once: 1, twice: 2, 'three times': 3, 'four times': 4, 'five times': 5 };

function read(e, a, def, cl) {
  if (!e || e.op !== 'copy_spell') return null;
  const own = lc(e.text).replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + (f.text || '') + '|' + (f.types || []).join(',') + '|' + lc(e.condition && e.condition.text) + '|' + (e.rdBy || '') + '|' + (a && a.kind || '') + '|' + JSON.stringify(e.n || null);
  if (e.rd && (e.rd.key === key || (!a && e.rd.form))) return e.rd;
  if (require('./draft').noted(own || lc(a && a.text))) { e.rd = { key, form: 'by', by: 'draft' }; return e.rd; }   // e3e415 (Arcane Savant: "copy a card you exiled with cards named ~"): no card was exiled in a draft (read/draft.js)
  // e3e415 (Meletis Charlatan): "The controller of target instant or sorcery spell copies it. That player may choose new targets for
  // the copy.": the plain target copy ("copy target … spell. you may choose new targets …"), its copier the spell's controller
  // (copier 'caster': effects.js copy_spell, the player whose spell it is)
  { const cm = /^the controller of target (instant or sorcery|instant|sorcery) spell copies it\. that player may choose new targets for the copy$/.exec(own);
    if (cm) { const t2 = 'Copy target ' + cm[1] + ' spell. You may choose new targets for the copy.', e2 = Object.assign({}, e, { text: t2 }); delete e2.rd;
      const r2 = read(e2, Object.assign({}, a || {}, { text: t2, effects: [e2] }), def);
      if (r2 && !r2.unread) { e.rd = Object.assign({}, r2, { key, copier: 'caster' }); return e.rd; } } }
  if (cl === undefined && a && Array.isArray(a.effects)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  let words = lc(cl || own).replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').replace(/^\+\s*(?:\{[^}]+\})+\s*[—–-]\s*/, '');   // (a spree mode's cost: "+ {1} — ")
  // T326: the tail of a cast trigger's head with commas in it left on the clause ("Whenever you cast a Pegasus, Unicorn, or Horse
  // creature spell, copy it": Thurid, Mare of Destiny): the head is the trigger's (it hears those spells), the copy reads the rest
  { const t = /^[a-z ,]*? spell, (copy (?:it|that spell)\b.*)$/.exec(words);
    if (t && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell' && new RegExp('^whenever you cast [a-z ,]+? spell, ' + t[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.?$').test(lc(a.text).replace(/\s*\([^)]*\)/g, '').trim())) words = t[1]; }
  const rd = { key, own, words, form: null };
  e.rd = rd;
  // trip3 (Myra the Magnificent): "For as long as that Attraction is on the battlefield, whenever you visit it, copy the exiled card":
  // no player has an Attraction (read/attraction.js), none is chosen or visited, so no copy is ever made
  if (/^for as long as that attraction is on the battlefield, whenever you visit it, copy\b/.test(words)) { rd.form = 'noop'; rd.attraction = true; return rd; }
  // c5c34c (Baron Helmut Zemo): "Copy those exiled cards. You may cast up to three of the copies without paying their mana costs.":
  // the cards its cost exiled (ctx.exiledWay), up to three of them cast as copies, free (effects.js castFreeNow copy; an
  // instant or sorcery is cast itself and goes back to exile: the same outcome); the cast that follows is this reading's (rdBy)
  if (words === 'copy those exiled cards' && a && a.kind === 'activated' && /\bcopy those exiled cards\. you may cast up to three of the copies without paying their mana costs\b/.test(lc(a.text))) {
    rd.form = 'exiled_cast'; rd.max = 3;
    const nx = (a.effects || [])[(a.effects || []).indexOf(e) + 1];
    if (nx && nx.op === 'play_from_zone') try { Object.defineProperty(nx, 'rdBy', { value: 'copy_spell', enumerable: false, configurable: true, writable: true }); } catch (_) {}
    return rd;
  }
  classify(e, rd, words, a, def);
  return rd;
}

function kindsOf(seg, rd) {
  let from = null;
  seg = seg.replace(/ from an? ([a-z]+(?:,? (?:or )?[a-z]+)*) source$/, (m, t) => { from = t.split(/,? or |, /).map(x => x.trim()); return ''; });
  if (from && from.some(t => !TYPES.includes(t) && t !== 'colorless')) return false;
  const parts = seg.split(/,? and\/or |, or |,? or |, /).map(s => s.trim()).filter(Boolean);
  const nouns = parts.map(p => (/\b(spells?|abilit(?:y|ies))$/.exec(p) || [])[1] || null);
  for (let i = nouns.length - 2; i >= 0; i--) if (!nouns[i]) nouns[i] = nouns[i + 1];
  if (!parts.length || nouns.some(n => !n)) return false;
  const spells = [], ab = { activated: false, triggered: false, from: from && from.length ? from : null };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].replace(/\s*\b(spells?|abilit(?:y|ies))$/, '').trim();
    if (/^spells?$/.test(nouns[i])) {
      const alt = { types: [], notTypes: [], colours: [] };
      for (let w of p.split(' ').filter(Boolean)) {
        const non = /^non/.test(w) ? w.slice(3) : null, b = non != null ? non : w;
        if (TYPES.includes(b)) (non != null ? alt.notTypes : alt.types).push(b);
        else if (COLOURS[b] && non == null) alt.colours.push(COLOURS[b]);
        else return false;
      }
      spells.push(alt);
    } else if (/^activated$/.test(p)) ab.activated = true;
    else if (/^triggered$/.test(p)) ab.triggered = true;
    else if (/^(?:activated or triggered|triggered or activated|)$/.test(p)) { ab.activated = true; ab.triggered = true; }
    else if (/^loyalty$/.test(p)) ab.activated = true;
    else return false;
  }
  rd.spells = spells.length ? spells : null;
  rd.abilities = ab.activated || ab.triggered ? ab : null;
  rd.what = rd.spells && rd.abilities ? 'spell_or_ability' : rd.spells ? 'spell' : 'ability';
  return true;
}

const thatOf = at => /^target player [^.]*\. that player may copy this spell\b/.test(at) ? 'target_player'
  : /^(?:return|destroy|exile) target [^.]*\. then that (?:permanent|creature)'s controller may sacrifice [^.]*\. if the player does, they may copy this spell\b/.test(at) ? 'removed_controller' : null;
function classify(e, rd, w0, a, def) {
  let w = w0;
  const at = lc(a && a.text).replace(/\s*\([^)]*\)/g, '');
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // Ulalek's second clause, filed on its own: its meaning is on the copy effect before it (src 'all', spells and abilities)
  if (/^then copy all other activated and triggered abilities you control$/.test(w)) return set('noop');
  // T326 (Speedball, New Warrior): "Whenever a player casts a spell that targets ~, … You may choose new targets for that spell.": the
  // spell that triggered it, retargeted as the trigger resolves (effects.js retarget_evt; not a copy)
  if (/^you may choose new targets for that spell$/.test(w) && a && a.kind === 'triggered' && /^whenever a player casts a spell that targets /.test(at)) return set('retarget_evt', { may: true });
  // c5 (Garth One-Eye): "Create a copy of the card with the chosen name. You may cast the copy. (You still pay its costs.)": a copy of
  // the named card (cards.js def.namedEntries) in exile, cast paying its costs or gone (effects.js cast_copy of 'named'); the "you
  // may cast the copy" sentence is this one's (rdBy)
  if (/^create a copy of the card with the chosen name$/.test(w) && /\bchoose a card name that hasn'?t been chosen from among\b/.test(at)) {
    for (const x of (a && a.effects) || []) if (x && x !== e && x.op === 'play_from_zone' && /^you may cast the copy\.?$/i.test(String(x.text || '').trim())) { try { Object.defineProperty(x, 'rdBy', { value: 'copy_spell', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
    return set('cast_copy', { of: 'named' }); }
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (e.rdBy) return set('by', { by: e.rdBy });
  // T326 (Zevlor, Elturel Exile): "{2}, {T}: When you next cast an instant or sorcery spell that targets only a single opponent or a single
  // permanent an opponent controls this turn, for each other opponent, choose that player or a permanent they control, copy that spell, and
  // the copy targets the chosen player or permanent.": a delayed trigger for the rest of the turn, once, on the next such spell (effects.js
  // 'next_zev'); its effect (the emblem's, 'zev_each') one copy per other opponent, aimed at that player or a permanent of theirs
  if (/^(?:when you next cast [^,]+(?:,[^,]+)*?, )?for each other opponent, choose that player or a permanent they control, copy that spell, and the copy targets the chosen player or permanent$/.test(w)) {
    if (e.condition && /^when you next cast an instant or sorcery spell that targets only a single opponent or a single permanent an opponent controls this turn$/.test(lc(e.condition.text).trim().replace(/[.,]$/, ''))) return set('next_zev', { condRead: true });
    if (!e.condition || /^(?:whenever you cast an instant or sorcery spell, )?for each other opponent, choose that player or a permanent they control/.test(at)) return set('zev_each', {});
  }
  // T326 (Repeated Reverberation): "When you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn,
  // copy that spell or ability twice …": one delayed trigger (effects.js form 'next_rr'); the data's condition is its head
  if (/^when you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice\. you may choose new targets for the copies\.?$/.test(at.trim()) && (!e.condition || /^when you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn$/.test(lc(String(e.condition.text || '')).trim().replace(/[.,]$/, ''))))
    return set('next_rr', { what: 'spell_or_ability', condRead: !!e.condition });
  // e2 (Pit Automaton): "When you next activate an exhaust ability that isn't a mana ability this turn, copy it. You may choose new
  // targets for the copy.": one delayed trigger for the rest of the turn, used once (603.7c; effects.js form 'next_kind')
  { const nk = /^when you next activate an? (exhaust|boast|loyalty) ability( that isn't a mana ability)? this turn, copy it\. you may choose new targets for the copy$/.exec(w);
    if (nk) return set('next_kind', { kind: nk[1], noMana: !!nk[2], newTargets: 'may' }); }
  // T326 (Dynaheir, Invoker Adept): "{T}: When you next activate an ability that isn't a mana ability this turn by spending four or
  // more mana to activate it, copy that ability. You may choose new targets for the copy.": the same delayed trigger, any kind, heard
  // only when that much mana paid for it (read/trigger_activates_ability.js minSpent); the data's condition is its head
  { const ns = /(?:^|: )when you next activate an ability that isn't a mana ability this turn by spending (one|two|three|four|five|six|seven|eight) or more mana to activate it, copy that ability\. you may choose new targets for the copy\.?$/.exec(at.trim());
    if (ns && (/^copy that ability\b/.test(w) || /^when you next activate\b/.test(w))) return set('next_kind', { kind: null, noMana: true, minSpent: ns[1], newTargets: 'may', condRead: !!e.condition }); }
  // T326 (Dig Up the Body): the data filed the Casualty line, reminder and all, as a branch of the spell's own ability with a
  // wordless copy under it: casualty's (def.casualty: Game#castable / cast copy the spell), never a copy of this ability's own
  if (!w && !lc(e.text).trim() && def && def.casualty && /^casualty (?:\d+|x)\b/.test(lc(a && a.text).trim())) return set('by', { by: 'casualty' });
  if (!w) return unread('(no words)');
  // c5c34c (Spellweaver Helix): "you may copy the other. If you do, you may cast the copy without paying its mana cost.": the other card
  // exiled with it (filter.js helix_name: ctx.helixOther), copied and cast free, the card staying (effects.js copy_spell 'helix')
  if (/^you may copy the other$/.test(w) && /^whenever a player casts a card, if it has the same name as one of the cards exiled with this artifact, you may copy the other\. if you do, you may cast the copy without paying its mana cost\.?$/.test(lc(at).trim())) return set('helix', { condRead: false });
  // T326 (Mysterious Stranger): "choose one of them at random and copy it. You may cast the copy without paying its mana cost.": one of
  // the cards exiled this way at random (effects.js 'rand_pick' narrows ctx.last); the next clause casts its copy (read/play_from_zone.js copyAfter)
  // c5c34c (Capricious Hellraiser): "exile three cards at random from your graveyard. Choose a noncreature, nonland card from among them and
  // copy it. You may cast the copy without paying its mana cost.": its controller chooses one of those cards (effects.js 'pick_kind' narrows
  // ctx.last; none such: nothing); the next clause casts its copy (read/play_from_zone.js copyAfter)
  if (/^choose a noncreature, nonland card from among them and copy it$/.test(w) && /\bexile three cards at random from your graveyard\. choose a noncreature, nonland card from among them and copy it\. you may cast the copy without paying its mana cost\.?$/.test(lc(a && a.text))) return set('pick_kind', { notTypes: ['creature', 'land'] });
  if (/^choose one of them at random and copy it$/.test(w) && /\. you may cast the copy without paying its mana cost\.?$/.test(lc(a && a.text))) return set('rand_pick');
  // trip3 (Chandra, Pyromaster's -7): "Choose an instant or sorcery card exiled this way and copy it three times. You may cast the
  // copies without paying their mana costs.": one card exiled this way (effects.js 'pick_times' narrows ctx.last, ctx.copyTimes); the
  // next clause casts its copies (read/play_from_zone.js copyAfter, times)
  { const pt = /^choose an? (instant or sorcery|instant|sorcery) card exiled this way and copy it (two|three|four) times$/.exec(w);
    if (pt && /\. you may cast the copies without paying their mana costs\.?$/.test(lc(a && a.text))) return set('pick_times', { types: pt[1].split(' or '), times: { two: 2, three: 3, four: 4 }[pt[2]] }); }
  // T326 (Banish into Fable): "copy it if you control an artifact, then copy it if you control an enchantment": one copy for each
  // card type you control, checked as it resolves (rd.ctlEach; effects.js copies that many)
  { const ce = /^copy it if you control an? (artifact|creature|enchantment|land|planeswalker), then copy it if you control an? (artifact|creature|enchantment|land|planeswalker)$/.exec(w);
    if (ce) { rd.ctlEach = [ce[1], ce[2]]; w = 'copy it'; } }
  // T326: "copy it if you control a planeswalker, Cleric, Druid, Shaman, Warlock, or Wizard" (Mentor's Guidance): checked as it
  // resolves (rd.ifCtl: card types / subtypes, any one of them among the permanents you control)
  { const ic = /^(copy it) if you control (?:an? )?([a-z ,]+)$/.exec(w);
    if (ic) { const ws = ic[2].split(/,? or |, /).map(x => x.trim().replace(/^an? /, '')).filter(Boolean);
      const TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'];
      let SUB = null; try { SUB = new Set(require('../subtypes.json').map(x => String(x).toLowerCase())); } catch (_) { SUB = null; }
      if (ws.length && SUB && ws.every(x => TYPES.includes(x) || SUB.has(x))) { rd.ifCtl = ws; w = ic[1]; } } }
  // keyword mechanics the data files as copy_spell (their own code: splice, prepared, cipher, replicate, storm, casualty)
  if (/^splice onto\b|\bsplice cost\b|\badd this card'?s effects to that spell\b/.test(w)) return set('by', { by: 'splice' });
  if (/\bprepared\b/.test(w)) return set('by', { by: 'prepared' });
  if (/\bencoded card\b/.test(w)) return set('by', { by: 'cipher' });
  if (/^replicate\b|^storm\b|^casualty\b/.test(w)) return set('by', { by: w.split(' ')[0] });
  w = w.replace(/["”]+$/, '').trim();
  if (def && def.name) { const nm = lc(def.name.split(' // ')[0]); if (nm.length > 3) w = w.split(nm).join('this spell'); }
  // the piece "You may choose new targets for the copies." on its own (Increasing Vengeance): read with the copies beside it
  if (/^(?:you may|each of those players may) choose (?:a )?new targets? for (?:the|that|their) cop(?:y|ies)$/.test(w)) {
    // "Whenever you cast …, copy that spell. You may choose new targets for the copy." with the copy itself missing from the data
    // (Sevinne, the Chronoclasm: only this piece was filed): this piece is the copy (before: nothing was copied)
    // (T326 batch 11, Ancestral Communion: "When you cast this spell while you control your commander, copy this spell. You may choose a
    // new target for the copy.": the same, the spell itself)
    const cm = a && a.trigger && a.trigger.event === 'cast_spell' && /, copy (that|this) spell\. you may choose (?:a )?new targets? for the copy\.?$/.exec(at);
    if (cm && !((a.effects || []).some(x => x && x !== e && x.op === 'copy_spell'))) {
      classify(e, rd, 'copy ' + cm[1] + ' spell', a, def);
      if (rd.form === 'copy' && rd.newTargets !== 'may') rd.newTargets = 'may';
      return rd;
    }
    // c5c34c (Resonance Technician: "{T}, Tap X untapped artifacts you control: Copy target instant or sorcery spell you control with
    // mana value X. You may choose new targets for the copy."): the copy sentence of an activated ability left out of the data
    const am = a && a.kind === 'activated' && /: (copy target instant or sorcery spell you control with mana value x)\. you may choose new targets for the copy\.?$/.exec(at);
    if (am && !((a.effects || []).some(x => x && x !== e && x.op === 'copy_spell'))) {
      classify(e, rd, am[1], a, def);
      if (rd.form === 'copy' && rd.newTargets !== 'may') rd.newTargets = 'may';
      return rd;
    }
    return set('noop', { newTargets: 'may' });
  }
  if (/^copy it for each time you paid its replicate cost\b/.test(w)) return set('by', { by: 'replicate' });
  // T178: "Until end of turn, whenever a player casts an instant or sorcery spell, that player copies it and may choose new targets
  // for the copy" (Bonus Round; 603.7c): a delayed trigger for the rest of the turn (form 'turn_watch', `kinds`), each copy made
  // by the player who cast the spell (copier 'caster'); its own condition is this sentence's timing (condRead)
  { const tw = /^until end of turn, whenever a player casts an? (instant|sorcery|instant or sorcery) spell, that player copies it and may choose new targets for the copy$/.exec(w);
    if (tw && a && a.kind === 'static' && def && !def.isPermanent) return set('turn_watch', { kinds: tw[1].split(' or '), copier: 'caster', newTargets: 'may', condRead: true }); }
  // T225: "Whenever a player casts an instant or sorcery spell that targets only this creature, that player copies that spell for
  // each other creature they control that the spell could target. Each copy targets a different one of those creatures."
  // (Mirrorwing Dragon): the caster copies it, one copy aimed at each of the caster's other creatures (effects.js per_creature)
  if (/^that player copies that spell for each other creature they control that the spell could target(?:\. each copy targets a different one of those creatures)?$/.test(w) && /^whenever a player casts an? (?:instant|sorcery)\b[^.]*, that player copies that spell for each other creature they control that the spell could target\. each copy targets a different one of those creatures\.?$/.test(at))
    return set('copy', { src: 'evt', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], copier: 'caster', newTargets: 'forced', n: { k: 'per_creature' } });
  // c5c34c (Agrus Kos, Eternal Soldier): "Whenever ~ becomes the target of an ability that targets only it, you may pay {1}{R/W}. If
  // you do, copy that ability for each other creature you control that ability could target. Each copy targets a different one of
  // those creatures.": the ability that targeted it (the becomes_target event's item), one copy aimed at each of the copier's other
  // creatures (effects.js per_creature, copyStackAbility aims)
  if (/^(?:if you do, )?copy that ability for each other creature you control that ability could target(?:\. each copy targets a different one of those creatures)?$/.test(w) && /^whenever [a-z ,~]+? becomes the target of an ability that targets only it, you may pay (?:\{[^}]+\})+\. if you do, copy that ability for each other creature you control that ability could target\. each copy targets a different one of those creatures\./.test(at.trim()))
    return set('copy', { src: 'evt', what: 'ability', spells: null, abilities: { activated: true, triggered: true }, copier: 'you', newTargets: 'forced', n: { k: 'per_creature' } });
  // T326 (Ink-Treader Nephilim): "…, if that spell targets only this creature, copy the spell for each other creature that spell could
  // target. Each copy targets a different one of those creatures.": this creature's controller copies it, one copy aimed at each
  // other creature anyone controls (effects.js per_creature anyWho)
  if (/^copy the spell for each other creature that spell could target(?:\. each copy targets a different one of those creatures)?$/.test(w) && /^whenever a player casts an instant or sorcery spell, if that spell targets only (?:this creature|~), copy the spell for each other creature that spell could target\. each copy targets a different one of those creatures\.?$/.test(at.trim()))
    return set('copy', { src: 'evt', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], copier: 'you', newTargets: 'forced', n: { k: 'per_creature', anyWho: true } });
  // c5c34c (Exterminator Magmarch): "Whenever you cast an instant or sorcery spell that targets only a single nonland permanent an opponent
  // controls, if another opponent controls one or more nonland permanents that spell could target, choose one of those permanents. Copy
  // that spell. The copy targets the chosen permanent.": one copy aimed at a nonland permanent of another opponent (effects.js rd.aimOtherOpp;
  // none: no copy, as the intervening if, 603.4)
  // T326 (Chef's Kiss): "Gain control of target spell that targets only a single permanent or player. Copy it, then reselect the targets at
  // random for the spell and the copy. The new targets can't be you or a permanent you control.": the spell the control change took (its
  // pick), copied once; each one's target chosen again at random among its legal targets other than you and yours (effects.js 'kiss')
  if (/^copy it, then reselect the targets at random for the spell and the copy(?:\. the new targets can'?t be you or a permanent you control)?$/.test(w) && /^gain control of target spell that targets only a single permanent or player\. copy it, then reselect the targets at random for the spell and the copy\. the new targets can'?t be you or a permanent you control\.?$/.test(lc(a && a.text).trim()))
    return set('kiss', { copier: 'you', n: { k: 'fixed', n: 1 } });
  if (/^choose one of those permanents\. copy that spell\. the copy targets the chosen permanent$/.test(w) && /^whenever you cast an instant or sorcery spell that targets only a single nonland permanent an opponent controls, if another opponent controls one or more nonland permanents that spell could target, /.test(lc(at).trim()))
    return set('copy', { src: 'evt', what: 'spell', spells: [{ types: ['instant', 'sorcery'], notTypes: [], colours: [] }], copier: 'you', newTargets: 'forced', n: { k: 'fixed', n: 1 }, aimOtherOpp: true });
  // c5c34c (Radiate / Radiant Performer): "Choose target instant or sorcery spell [spell or ability] that targets only a single permanent or
  // player. Copy that spell [or ability] for each other permanent or player the spell [or ability] could target. Each copy targets a different
  // one of those permanents and players.": the target has exactly one target (rd.single); one copy aimed at each other legal target
  // (effects.js perOtherAim: retargetAims' candidates, setRetarget on each copy)
  { const rm = /^choose target (instant or sorcery spell|spell or ability) that targets only a single permanent or player\. copy that (spell|spell or ability) for each other permanent or player the (?:spell|spell or ability) could target\. each copy targets a different one of those permanents and players$/.exec(w);
    if (rm && e.target && e.target.n_targets) { const ab = rm[1] === 'spell or ability';
      return set('copy', { src: 'target', nTargets: 1, ctl: null, copier: 'you', may: false, newTargets: 'keep', what: ab ? 'spell_or_ability' : 'spell', spells: [{ types: ab ? [] : ['instant', 'sorcery'], notTypes: [], colours: [] }], abilities: ab ? { activated: true, triggered: true } : null, n: { k: 'fixed', n: 1 }, except: null, once: false, single: true, perOtherAim: true }); } }
  // T326 (Precursor Golem): "Whenever a player casts an instant or sorcery spell that targets only a single Golem, that player copies
  // that spell for each other Golem that spell could target. Each copy targets a different one of those Golems.": the caster copies
  // it, one copy aimed at each other Golem on the battlefield (effects.js per_creature sub, notAimed)
  { const gm = /^that player copies that spell for each other ([a-z]+) that spell could target(?:\. each copy targets a different one of those [a-z]+)?$/.exec(w);
    if (gm && new RegExp('^whenever a player casts an instant or sorcery spell that targets only a single ' + gm[1] + ', ').test(lc(at).trim()))
      return set('copy', { src: 'evt', what: 'spell', spells: [{ types: ['instant', 'sorcery'], notTypes: [], colours: [] }], copier: 'caster', newTargets: 'forced', n: { k: 'per_creature', anyWho: true, sub: gm[1], notAimed: true } }); }
  if (/^that player copies (?:it|that spell) and may choose new targets for the copy$/.test(w) && (!a || a.rdTurnWatch || /^whenever a player casts an? (?:instant|sorcery)\b/.test(at))) return set('copy', { src: 'evt', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], copier: 'caster', newTargets: 'may', n: { k: 'fixed', n: 1 } });
  // T326 (Psychic Rebuttal): "you may copy the spell countered this way" after this spell's counter (effects.js ctx.counteredIt)
  if (/^(?:you may )?copy the spell countered this way$/.test(w)) return set('copy', { src: 'countered', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, copier: 'you', newTargets: NEW_T.test(at) || / you may choose new targets for the copy/.test(String(e.text || '').toLowerCase()) ? 'may' : 'keep', n: { k: 'fixed', n: 1 }, except: null, once: false });
  // T326 (Split Decision): "Choose target instant or sorcery spell. … If duplication gets more votes or the vote is tied, copy the spell.
  // You may choose new targets for the copy.": a copy of the spell the ability's first sentence targets (the effect holds that target)
  { const cm = /^(?:[a-z ]+ — )?choose target (instant or sorcery|instant|sorcery) spell\./.exec(at.trim());
    if (cm && /^copy the spell$/.test(w) && e.target && e.target.n_targets) return set('copy', { src: 'target', nTargets: 1, ctl: null, copier: 'you', may: false, newTargets: /\byou may choose new targets for the copy\b/.test(at) ? 'may' : 'keep', what: 'spell', spells: [{ types: cm[1].split(' or '), notTypes: [], colours: [] }], abilities: null, n: { k: 'fixed', n: 1 }, except: null, once: false }); }
  // T66: tempting offer copies (Tempt with Mayhem): "Choose target instant or sorcery spell. Each opponent may copy that spell
  // and may choose new targets for the copy they control." (copier 'tempt': each opponent decides, the copy theirs; ctx.tempted
  // counts them) and "You copy that spell once plus an additional time for each opponent who copied the spell this way."
  // (src 'tempted': the same spell, 1 + that many copies)
  { const tm = /^tempting offer — choose target (instant or sorcery|instant|sorcery) spell\. each opponent may copy that spell and may choose new targets for the copy they control$/.exec(w);
    if (tm && e.target && e.target.n_targets) return set('copy', { src: 'target', nTargets: 1, ctl: null, copier: 'tempt', may: false, newTargets: 'may', what: 'spell', spells: [{ types: tm[1].split(' or '), notTypes: [], colours: [] }], abilities: null, n: { k: 'fixed', n: 1 }, except: null, once: false });
    if (/^you copy that spell once plus an additional time for each opponent who copied the spell this way(?:\. you may choose new targets for the copies you control)?$/.test(w)) return set('copy', { src: 'tempted', copier: 'you', may: false, newTargets: 'may', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, n: { k: 'tempted' }, except: null, once: false }); }
  w = w.replace(/^if you do,? /, '').replace(/, then return it to its owner'?s hand$/, '');
  rd.newTargets = NEW_T.test(w) || NEW_T.test(at) ? 'may' : 'keep';
  rd.copier = 'you'; rd.may = false; rd.once = /\bdo this only once each turn\b/.test(w) || /\bdo this only once each turn\b/.test(at); rd.except = null; rd.n = { k: 'fixed', n: 1 };
  // (T326 Gandalf, Westward Voyager: "…, and each opponent draws a card" is the draw beside it in the data)
  if (/, and each opponent draws a card$/.test(w) && a && (a.effects || []).some(b => b && b.op === 'branch' && (b.sub || []).includes(e) && b.sub.some(x => x && x !== e && x.op === 'draw'))) w = w.replace(/, and each opponent draws a card$/, '');
  // T326 (Spider-Verse): "you may copy it. If you do, you may choose new targets for the copy. If the copy is a permanent spell, it
  // gains haste. Do this only once each turn.": the token a permanent spell's copy becomes has haste (rd.gains: copyStackSpell); the
  // grant filed beside it is this copy's words (by: 'copy_spell')
  if (/^(?:you may )?copy it\. if you do, you may choose new targets for the copy$/.test(w) && /\. if the copy is a permanent spell, it gains haste\. do this only once each turn\.?$/.test(at)) {
    w = /^you may /.test(w) ? 'you may copy it' : 'copy it'; rd.newTargets = 'may'; rd.once = true; rd.gains = { haste: true };
    for (const x of require('./clauses').listOf((a && a.effects) || [], [])) if (x && x !== e && x.op === 'grant_keyword' && /^it gains haste$/.test(lc(x.text || '').replace(/\.$/, '')) && x.condition && /^if the copy is a permanent spell$/i.test(String(x.condition.text || '').trim()))
      Object.defineProperty(x, 'rd', { value: { kw: 'haste', until: null, form: 'read_elsewhere', where: 'copy_spell', by: 'copy_spell', condRead: true }, enumerable: false, writable: true, configurable: true });
  }
  w = w.replace(/\.\s*(?:you may choose new targets for the cop(?:y|ies)|do this only once each turn)\b.*$/, '')
    .replace(/,? (?:and )?(?:you )?may choose (?:a )?new targets? for (?:the|that|their) cop(?:y|ies)$/, '')
    .replace(/\. do this only once each turn$/, '').trim();
  // T326 (Shiko and Narset, Unified): "copy that spell if it targets a permanent or player, and you may choose new targets": the data
  // filed the condition as the branch around this copy (read/branch.js 'evt_targets')
  if (/^copy that spell if it targets a permanent or player$/.test(w) && a && (a.effects || []).some(b => b && b.op === 'branch' && (b.sub || []).includes(e) && /^if it targets a permanent or player$/i.test(String((b.condition && b.condition.text) || '').trim()))) w = 'copy that spell';
  // T151: "copy the next [instant or sorcery] spell [with mana value N or less] you cast this turn when you cast it" (Flamehold
  // Grappler, Tzaangor Shaman), "When you next cast an instant or sorcery spell this turn, copy it" (Rimefire Torque): a delayed
  // trigger for the rest of the turn, once (603.7c; effects.js makes it: form 'next', kinds, mvLe). Not when the ability copies
  // again in another clause ("If this creature was kicked, copy that spell twice instead": Sea Gate Stormcaller)
  { const nm = /^copy the next ((?:instant or sorcery|instant|sorcery) )?spell(?: with mana value (\d+) or less)? you cast this turn when you cast it$/.exec(w)
      || /^when you next cast an? ((?:instant or sorcery|instant|sorcery) )?spell this turn, copy (?:it|that spell)( twice| three times| an additional time)?$/.exec(w);   // (T326: "an additional time", Howl of the Horde's raid: a second delayed trigger)   // (T259: "copy it twice", Summon: G.F. Cerberus)
    if (nm) {
      // (T326: Howl of the Horde: another "when you next cast …, copy that spell an additional time" is a delayed trigger of its own,
      // made beside this one (both hear the same next spell: two copies))
      const NEXT2 = /^when you next cast an? (?:(?:instant or sorcery|instant|sorcery) )?spell this turn, copy (?:it|that spell)(?: an additional time)?\./i;
      const others = require('./clauses').listOf((a && a.effects) || [], []).filter(x => x && x !== e && x.op === 'copy_spell' && !(NEXT2.test(String(x.text || '').trim()) && NEXT2.test(String(e.text || '').trim())));
      // (T214: the data may keep the delayed trigger's head as the effect's condition (Adaptive Training Post): effects.js runList
      // makes that delayed trigger itself (RB.flow 24), and the copy below is "copy that spell", read on)
      const headCond = e.condition && /^when you next cast an? (?:(?:instant or sorcery|instant|sorcery) )?spell this turn$/.test(lc(e.condition.text).trim().replace(/[.,]$/, ''));
      // T326: "If this creature was kicked, copy that spell twice instead." (Sea Gate Stormcaller): the delayed trigger copies twice
      // when its source was kicked (rd.kickedTimes, effects.js form 'next'); that branch is this reading's (rdBy: runList skips it)
      const kb = !e.condition && others.length === 1 && nm[0].startsWith('copy the next') ? ((a && a.effects) || []).find(b => b && b.op === 'branch' && (b.sub || []).length === 1 && b.sub[0] === others[0]
        && /^if this creature was kicked$/i.test(String((b.condition && b.condition.text) || '').trim().replace(/[.,]$/, '')) && /^if this creature was kicked, copy that spell twice instead\.?$/i.test(String(b.text || '').trim())) : null;
      if (kb) { for (const x of [kb, others[0]]) try { Object.defineProperty(x, 'rdBy', { value: 'copy_spell', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
        return set('next', { kinds: nm[1] ? nm[1].trim().split(' or ') : null, mvLe: nm[2] != null && /^\d+$/.test(nm[2]) ? +nm[2] : null, what: 'spell', times: 1, kickedTimes: 2 }); }
      if (headCond && !others.length) w = w.replace(/^when you next cast [^,]+, /, '');
      else if (others.length || e.condition) return unread(w0);
      else return set('next', { kinds: nm[1] ? nm[1].trim().split(' or ') : null, mvLe: nm[2] != null && /^\d+$/.test(nm[2]) ? +nm[2] : null, what: 'spell', times: / twice$/.test(w) ? 2 : / three times$/.test(w) ? 3 : 1 });
    } }
  // "When you next cast a spell with {X} in its mana cost or activate an ability with {X} in its activation cost this turn, copy
  // that spell or ability" (Magus Lucea Kane): one delayed trigger for the rest of the turn, used once (603.7c), on whichever
  // comes first (effects.js form 'next_x')
  if (e.condition && /^when you next cast a spell with \{x\} in its mana cost or activate an ability with \{x\} in its activation cost this turn$/.test(lc(String(e.condition.text || '')).trim().replace(/[.,]$/, ''))
    && /^(?:when you next [^,]+, )?copy that spell or ability$/.test(w)) return set('next_x', { what: 'spell_or_ability', condRead: true });
  // T321: "copy the next loyalty ability you activate this turn when you activate it" (Jaya's Phoenix): a delayed trigger for the
  // rest of the turn, once, on the next loyalty ability its controller activates (603.7c; effects.js form 'next_loyalty')
  if (/^copy the next loyalty ability you activate this turn when you activate it$/.test(w) && !e.condition) {
    const others = require('./clauses').listOf((a && a.effects) || [], []).filter(x => x && x !== e && x.op === 'copy_spell');
    if (!others.length) return set('next_loyalty', { what: 'ability' });
  }
  // the condition the data kept as the effect's own words ("When you next cast …, copy …", "If this spell was cast from a
  // graveyard, copy that spell twice instead"): it is the effect's condition (e.condition), read by runList
  if (/^(?:when|if|whenever) [^,]+, (?:instead )?/.test(w) && e.condition && e.condition.text) w = w.replace(/^(?:when|if|whenever) [^,]+, /, '');
  // T29: "… they may pay {2}. If they don't, you may copy that spell" (Wandering Archaic): the payment and its "if they don't" are
  // the branch's the data put this under (its condition); the copy is ours
  if (/^if they don'?t, /.test(w) && a && (a.effects || []).some(b => b && b.op === 'branch' && (b.sub || []).includes(e) && /\bmay pay (?:\{[^}]+\})+\. if they don'?t$/i.test(String((b.condition && b.condition.text) || '').trim()))) w = w.replace(/^if they don'?t, /, '');
  w = w.replace(/^(?:then|and|and then),? /, '').replace(/^instead /, '').replace(/ instead$/, '');
  // T178: "Then if it has four or more quest counters on it, you may copy that ability" (Firebender Ascension): the condition is
  // the branch's own (the data's branch around this effect), not part of the copy
  { const bc = /^(?:then )?(if [^,]+), ((?:you may )?copy .+)$/.exec(w);
    if (bc && a && (a.effects || []).some(x => x && x.op === 'branch' && (x.sub || []).includes(e) && lc(x.condition && x.condition.text).replace(/\.$/, '').trim() === bc[1])) w = bc[2]; }
  if (/^you may /.test(w)) { rd.may = true; w = w.replace(/^you may /, ''); }
  // T26: "That player may copy this spell" (Chain of Smog: the target player), "If the player does, they may copy this spell"
  // (Chain of Vapor: the player the step before named, who did it): that player copies it and chooses the copy's new target
  // which player is read from the sentences before it: "Target player …. That player may copy" ('target_player'); "Return /
  // Destroy / Exile target … . Then that permanent's controller may sacrifice …. If the player does, they may copy"
  // ('removed_controller'); any other player stays unread
  // (any other player: not this reader's; the sentence falls through to the forms below, Chain of Silence's T21 path)
  else if ((/^that player may copy this spell$/.test(w) || (/^they may copy this spell$/.test(w) && /^if the player does$/.test(lc(e.condition && e.condition.text).replace(/[.,]$/, '').trim()))) && thatOf(at)) {
    const thatIs = thatOf(at);
    rd.may = true; rd.copier = 'that'; rd.thatIs = thatIs; w = w.replace(/^(?:that player|they) may /, ''); }
  // "except it isn't legendary [if the spell is legendary]", "except that the copy is red"
  { let m;
    if ((m = /,? except (?:that )?(?:it|the copy) (?:isn'?t|is not) legendary(?: if the spell is legendary)?$/.exec(w)) || (m = /^except (?:that )?(?:it|the copy) (?:isn'?t|is not) legendary(?: if the spell is legendary)?$/.exec(w))) { rd.except = { notLegendary: true }; w = w.slice(0, m.index).trim(); }
    else if ((m = /,? except (?:that )?the copy is (white|blue|black|red|green)$/.exec(w)) || (m = /^except (?:that )?the copy is (white|blue|black|red|green)$/.exec(w))) { rd.except = { colour: COLOURS[m[1]] }; w = w.slice(0, m.index).trim(); }
    else if ((m = /,? except (?:that )?the copy is an? (artifact|enchantment|creature) in addition to its other types$/.exec(w))) { rd.except = { addType: m[1] }; w = w.slice(0, m.index).trim(); }   // T214 (Tawnos, the Toymaker)
    // T321: "except the copy is a 1/1 Spirit in addition to its other types" (Donal, Herald of Wings; 707.9b): base power and
    // toughness and one more creature type, on the copy and the token it becomes
    // (trip3 Salinae, the Ocean Mother: "a 1/1 Fish creature in addition to its other types": a creature too, an artifact spell's copy as well)
    else if ((m = /,? except (?:that )?the copy is an? (\d+)\/(\d+) ([a-z]+)( creature)? in addition to its other types$/.exec(w))) { rd.except = { becomes: Object.assign({ power: +m[1], toughness: +m[2], sub: m[3].charAt(0).toUpperCase() + m[3].slice(1) }, m[4] ? { creature: true } : {}) }; w = w.slice(0, m.index).trim(); }
    else if (/\bexcept\b/.test(w)) return unread(w0); }
  // the data kept only the except-clause as the words (Double Major, Fork): the copy's object is the target's own
  if (!w && rd.except) {
    const f = (e.target && e.target.object) || {};
    const ts = (f.types || []).map(t => String(t).toLowerCase()).filter(t => t !== 'spell');
    if (!(e.target && e.target.n_targets)) return unread(w0);
    rd.src = 'target'; rd.nTargets = 1; rd.ctl = f.controller === 'you' ? 'you' : null;
    rd.spells = [{ types: ts, notTypes: [], colours: [] }]; rd.abilities = null; rd.what = 'spell';
    return set('copy');
  }
  // Ulalek: every spell of yours on the stack, then every other activated and triggered ability of yours (707.10)
  if (/^copy all spells you control, then copy all other activated and triggered abilities you control$/.test(w)) return set('copy', { what: 'spell_or_ability', src: 'all', ctl: 'you' });
  // T326 (Magar of the Magic Strings, its gained trigger): "you may create a copy of the card with the noted name. You may cast the copy
  // without paying its mana cost": the card the permanent noted (obj.noted, read/reanimate.js 'noted_down'), copied and cast free (the
  // sibling cast is this one's: claimed)
  if (/^you may create a copy of the card with the noted name\.?$/.test(String(e.text || '').toLowerCase().trim())) {
    const es = (a && a.effects) || [], sibs = es.includes(e) ? es : ((es.find(x => x && (x.sub || []).includes(e)) || {}).sub || []);   // (in the gaining ability's words: the grant's own list)
    const sib = sibs.find(x => x && x !== e && x.op === 'play_from_zone' && /^you may cast the copy without paying its mana cost\.?$/i.test(String(x.text || '').trim()));
    if (sib) { sib.rdBy = 'copy_spell'; return set('cast_copy', { of: 'noted', free: true }); } }
  // e3 (Reversal of Fortune): "Target opponent reveals their hand. You may copy an instant or sorcery card in it. If you do, you may
  // cast the copy without paying its mana cost.": a card of the hand the reveal showed (ctx.revealedHand), its copy cast free (the
  // sibling cast is this one's: claimed)
  if (/^you may copy an instant or sorcery card in it\.?$/.test(String(e.text || '').toLowerCase().trim()) && /^target opponent reveals their hand\. you may copy an instant or sorcery card in it\. if you do, you may cast the copy without paying its mana cost\.?$/.test(at.trim())) {
    const sib = require('./clauses').listOf((a && a.effects) || [], []).find(x => x && x !== e && x.op === 'play_from_zone' && /^you may cast the copy without paying its mana cost\.?$/i.test(String(x.text || '').trim()));
    if (sib) { sib.rdBy = 'copy_spell'; return set('cast_copy', { of: 'revealed_hand', types: ['instant', 'sorcery'], free: true }); } }
  if (/^copy all spells you control$/.test(w)) return set('copy', { what: 'spell', src: 'all', ctl: 'you' });
  if (/^(?:for each card exiled this way, )?copy (?:it|that card)(?:,? and|, then) you may cast the copy without paying its mana cost$/.test(w)) {
    // (T326: ", then" (Shiko, Paragon of the Way), whose data also files "you may cast the copy …" as a play_from_zone of its own:
    // that one casts it (read/play_from_zone.js copyAfter), this is its copy (two copies were cast: Shock dealt 4)
    const sib = require('./clauses').listOf((a && a.effects) || [], []).some(x => x && x !== e && x.op === 'play_from_zone' && /\bcast the copy\b/i.test(String(x.text || '')));
    return sib && /^copy (?:it|that card), then\b/.test(w) ? set('by', { by: 'cast_copy' }) : set('cast_copy', { of: 'last', free: true }); }
  // how many copies
  { let m;
    if ((m = / (twice|three times|four times|five times|x times|(\d+) times)$/.exec(w))) { rd.n = m[1] === 'x times' ? { k: 'count', of: 'x' } : { k: 'fixed', n: TIMES[m[1]] || +m[2] }; w = w.slice(0, m.index); }
    else if ((m = / for each time you'?ve cast your commander from the command zone this game$/.exec(w))) { rd.n = { k: 'commander' }; w = w.slice(0, m.index); }
    else if ((m = / for each other instant (?:and|or) sorcery spells? you'?ve cast (?:before it )?this turn$/.exec(w))) { rd.n = { k: 'storm_before' }; w = w.slice(0, m.index); }
    else if ((m = / for each other creature you control that the spell could target\. each copy targets a different one of them$/.exec(w)) || (m = / for each other creature you control that the spell could target$/.exec(w))) { rd.n = { k: 'per_creature' }; rd.newTargets = 'forced'; w = w.slice(0, m.index); }
    // e3 (Beamsplitter Mage): "…, choose one of those creatures. Copy that spell. The copy targets the chosen creature.": one of the
    // other creatures you control the spell could target (effects.js per_creature pickOne); none: no copy
    else if ((m = /\. the copy targets the chosen creature$/.exec(w)) && /\bif you control one or more other creatures that spell could target, choose one of those creatures\. copy that spell\. the copy targets the chosen creature\.?$/.test(at)) { rd.n = { k: 'per_creature', pickOne: true }; rd.newTargets = 'forced'; w = w.slice(0, m.index); }
    // T321: "copy it for each kind of counter among permanents you control" (Storm of Forms): one copy per distinct counter kind
    // on the copier's permanents (122.1), counted as it resolves
    else if ((m = / for each kind of counter among permanents you control$/.exec(w))) { rd.n = { k: 'counter_kinds' }; w = w.slice(0, m.index); }
    else if (/\bfor each\b|\bthat many\b|\bonce plus\b/.test(w)) return unread(w0); }
  w = w.trim();
  // "[For each card exiled this way,] copy it, and you may cast the copy without paying its mana cost" (Mizzix's Mastery):
  // the card an earlier clause exiled, copied and cast (form 'cast_copy', of 'last')
  // "Each other player copies that spell" (Hive Mind): each player other than the spell's controller makes a copy
  // e2 (Curse of Echoes): "Whenever enchanted player casts an instant or sorcery spell, each other player may copy that spell and may
  // choose new targets for the copy they control.": each player other than the caster decides, the copy theirs (effects.js
  // 'each_other_may', as the tempting offer's)
  if (/^each other player may copy that spell and may choose new targets for the copy they control$/.test(w) && /^whenever enchanted player casts an? (?:instant or sorcery|instant|sorcery) spell\b/.test(at))
    return set('copy', { src: 'evt', what: 'spell', copier: 'each_other_may', may: false, newTargets: 'may', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, n: { k: 'fixed', n: 1 }, except: null, once: false });
  if (/^each other player copies (?:that spell|it)$/.test(w)) return set('copy', { src: 'evt', what: 'spell', copier: 'each_other', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null });
  // T326 (Parnesse, the Subtle Brush): "Whenever you copy a spell, up to one target opponent may also copy that spell. They may
  // choose new targets for that copy.": copier 'tgt_opp' (effects.js: the opponent chosen as the trigger goes on the stack decides)
  if (/^up to one target opponent may also copy that spell(?:\.? they may choose new targets for (?:that|the) copy)?\.?$/.test(w) && /^whenever you copy (?:an? )?spell, up to one target opponent may also copy that spell\. they may choose new targets for (?:that|the) copy\.?$/.test(at.trim()))
    return set('copy', { src: 'evt', what: 'spell', copier: 'tgt_opp', may: false, newTargets: 'may', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, n: { k: 'fixed', n: 1 }, except: null, once: false });
  // T21: the "chain" spells (Chain of Smog, Chain of Acid, Chain of Vapor, Chain of Silence): another player may copy this spell
  // as it resolves, and may choose new targets for the copy (707.10c): copier 'that_player' (the target player of the effect
  // before it) or 'that_ctl' (the controller of the permanent the effect before it targeted, as it last existed); did: "If the
  // player does, they …" (the optional action before it was done, ctx.prevDid)
  { const m = /^(if the player does,? )?(that player|that (?:permanent|creature)'s controller|they) may copy this spell$/.exec(w);
    const did = !!(m && (m[1] || /^if the player does,? they may copy this spell\b/.test(w0) || /^if the player does$/i.test(String((e.condition && e.condition.text) || '').trim())
      /* c5c34c (Chain of Plasma): the branch around it is "If the player does", after a discard by that player */
      || (a && (a.effects || []).some(x => x && x.op === 'branch' && (x.sub || []).includes(e) && /^if the player does$/i.test(String((x.condition && x.condition.text) || '').trim())) && /\. then that player or that permanent's controller may discard a card\. if the player does, they may copy this spell\b/.test(at))));
    if (m && (m[2] !== 'they' || did)) return set('copy', { src: 'self', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], copier: m[2] === 'that player' ? 'that_player' : 'that_ctl', may: true, did }); }
  // T326: "exile up to one target black card from your graveyard and copy it. You may cast the copy." (Kaervek, the Punisher):
  // the exile clause (read/exile.js) holds "and copy it"; this one is the cast of that copy, paying its costs (paid)
  if (/^(?:you may )?cast the copy$/.test(w) && a) { const es = (a.effects || []).filter(x => x && typeof x === 'object'), i = es.indexOf(e);
    if (i > 0 && es[i - 1].op === 'exile' && /\band copy it\.?$/.test(lc(es[i - 1].text || ''))) return set('cast_copy', { of: 'last', paid: true }); }
  // T151: "exile [up to one] target instant or sorcery card from a graveyard and copy it. You may cast the copy …" (Psionic
  // Ritual, Renegade Bull): the clause holds the exile (read/exile.js) before "copy it": the copy is of the card it exiled
  if (/^exile (?:up to one )?target [^.]*? card[^.]* from (?:a|your) graveyard and copy it$/.test(w) && a && (a.effects || []).some(x => x && x.op === 'exile' && x !== e)) w = 'copy it';
  // T178: "copy it, then exile the spell you cast with four time counters on it" (Taigam): the exile is read/exile.js's
  // (form 'evt_spell'), the copy is of the trigger's spell
  if (/^copy it, then exile the spell you cast\b/.test(w) && a && a.trigger && a.trigger.event === 'cast_spell') w = 'copy it';
  // T288: "You may choose new targets for target instant or sorcery spell. Then copy that spell." (Wild Ricochet): the spell's own
  // target, first given new targets (effects.js copy_spell rd.retarget, as choose's 'retarget'), then copied
  { const rt = /^copy that spell$/.test(w) && e.target && e.target.n_targets === 1 && !(a && a.trigger)
      && /^(you may )?(?:change the target of|choose new targets for) target ((?:instant or sorcery |instant |sorcery )?spell)\. then copy that spell\b/.exec(lc(at));
    if (rt) return set('copy', { src: 'target', nTargets: 1, what: 'spell', retarget: { may: !!rt[1] }, spells: [{ types: rt[2] === 'spell' ? [] : rt[2].replace(/ spell$/, '').split(' or '), notTypes: [], colours: [] }], abilities: null }); }
  // T321: "Whenever you cast a spell that targets only a single creature you control, create a 1/1 … token …, then copy that spell.
  // The copy targets that token." (Frontline Heroism): the clause assigner hands this effect the token sentence too; the token is
  // create_token's (the effect before it), the copy is of the trigger's spell, its one target the token just made (aimLast)
  if (/^then copy that spell\. the copy targets that token$/.test(rd.own) && a && a.trigger && a.trigger.event === 'cast_spell') {
    const es = (a.effects || []).filter(x => x && typeof x === 'object'), i = es.indexOf(e);
    if (i > 0 && es[i - 1].op === 'create_token') return set('copy', { src: 'evt', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, newTargets: 'forced', aimLast: true });
  }
  // e2 (Ivy, Gleeful Spellthief): "you may copy that spell. The copy targets ~": the trigger's spell, its one target this permanent
  // (effects.js aimSelf; 707.10c: a target it can't have stays as it was)
  if (/^(?:you may )?copy that spell\. the copy targets ~$/.test(String(rd.own || '').replace(new RegExp(lc(String((def && def.name) || '').split(' // ')[0].split(',')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '~')) && a && a.trigger && a.trigger.event === 'cast_spell')
    return set('copy', { src: 'evt', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }], abilities: null, newTargets: 'forced', aimSelf: true });
  // the trigger's object / this spell
  { const m = /^copy (that spell|it|that ability|that spell or ability|this spell|those spells|each of those spells)$/.exec(w);
    if (m) {
      if (m[1] === 'this spell') return set('copy', { src: 'self', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }] });
      // T326: "If X is 10 or more, copy each of those spells twice" after "You may cast up to one target instant card and/or …
      // from your graveyard …" (Finale of Promise): the spells this ability cast (effects.js cast_now ctx.castWayAll)
      if (/those spells/.test(m[1])) return /^you may cast (?:up to one target|target) [a-z]+ card\b[^.]*\bwithout paying (?:its|their) mana costs?\./.test(at) ? set('copy', { src: 'cast_way', what: 'spell', spells: [{ types: [], notTypes: [], colours: [] }] }) : unread(w0);
      // "copy it" of a card that an earlier clause exiled / found, cast by the next clause: not a spell on the stack
      // (T288: also "… exile a nonland card at random from your graveyard. Copy it. You may cast the copy …", Wondrous Crucible)
      // c5c34c (Soundwave, Sonic Spy): "Exile target … card … Copy it. You may cast the copy without paying its mana cost. If you do,
      // <effect>." whose data files the cast as the may of a branch holding only the effect after "if you do": this is the cast
      // (of 'last', free; Game#castCopyOf asks), and the branch runs its effect when it was cast (rd.castMay: effects.js branch)
      if (m[1] === 'it' && w === 'copy it' && a && /\bexile target [^.]*\. copy it\. you may cast the copy without paying its mana cost\. if you do, /.test(at)
        && require('./clauses').listOf(a.effects || [], []).some(x => x && x.op === 'branch' && /^you may cast the copy without paying its mana cost\. if you do, /i.test(String(x.text || '')) && !(x.sub || []).some(y => y && /\bcast the copy\b/i.test(String(y.text || ''))))) return set('cast_copy', { of: 'last', free: true, castMay: true });
      if (m[1] === 'it' && /\bcopy it,? and you may cast the copy\b|\bexile\b[^.]*\bcopy it\b|\bexile\b[^.]*\. copy it\. you may cast the copy\b/.test(at) && !/\bwhenever you cast\b|\bwhen you (?:next )?cast\b|\bwhen you cast your next\b/.test(at)) return /\byou may cast the copy\b/.test(at) ? set('by', { by: 'cast_copy' }) : unread(w0);
      // e2 (Wyll's Reversal): "Choose target spell or ability with one or more targets. … Then copy it.": the spell or ability
      // the choice held (effects.js choose 'retarget' hold: ctx.heldItem)
      if (m[1] === 'it' && /^choose target spell or ability with one or more targets\./.test(at)) return set('copy', { src: 'held', what: 'spell_or_ability', spells: [{ types: [], notTypes: [], colours: [] }], abilities: { activated: true, triggered: true, from: null } });
      const ab = /ability/.test(m[1]) || (m[1] === 'it' && a && a.trigger && /^(?:activates_ability|activate)/.test(String(a.trigger.event || '')));
      const sp = /spell/.test(m[1]) || (m[1] === 'it' && !ab);
      return set('copy', { src: 'evt', what: ab && sp ? 'spell_or_ability' : ab ? 'ability' : 'spell', spells: sp ? [{ types: [], notTypes: [], colours: [] }] : null, abilities: ab ? { activated: true, triggered: true, from: null } : null });
    } }
  // T321: "Exile target … card from your graveyard and target … card from an opponent's graveyard. Copy those cards. Cast the
  // copies if able without paying their mana costs." (Spelltwine): every card this ability exiled (ctx.exiled), each copy cast,
  // not optional ("if able": must, 608.2g / 117.1)
  if (/^copy those cards\. cast the copies if able without paying their mana costs$/.test(w) && a && (a.effects || []).filter(x => x && x.op === 'exile' && x !== e && x.target && x.target.n_targets).length >= 2) return set('cast_copy', { of: 'exiled', all: true, free: true, must: true });
  // c5c34c (Wizard's Spellbook): "20 | Copy each card exiled with this artifact.": a die row's own words, the cast after it (read/play_from_zone.js)
  if (/^\d+(?:[—–-]\d+)? \| copy each card exiled with (?:this artifact|~)$/.test(w) && /\bmay cast any number of the copies\b/.test(at)) return set('by', { by: 'cast_copy' });
  // (e2: Panoptic Mirror: "you may copy a card exiled with this artifact", one of the cards it imprinted)
  if (/^copy (?:that|the exiled|those exiled|the) cards?\b|^copy each card exiled\b|^copy the card\b|^(?:you may )?copy a card exiled with this (?:artifact|permanent|creature|enchantment)$/.test(w)) return /\bcast the copy\b|\bmay cast (?:it|them|the copies)\b/.test(at) ? set('by', { by: 'cast_copy' }) : unread(w0);
  // a306 g49 (Uldaros Theorix): "Copy those cards. You may cast any number of spells with total mana value 6 or less from among the
  // copies …": the cast after it (read/play_from_zone.js copyAfter, totalMv) casts the copies
  if (/^copy those cards$/.test(w) && /\bcopy those cards\. you may cast [^.]* from among the copies\b/.test(at)) return set('by', { by: 'cast_copy' });
  // a target
  const m = /^copy (?:(any number of) )?target (.+)$/.exec(w);
  if (!m) return unread(w0);
  rd.nTargets = m[1] ? 'any' : 1;
  let rest = m[2];
  rest = rest.replace(/ that wasn'?t cast$/, () => { rd.notCast = true; return ''; });
  rest = rest.replace(/ that targets you$/, () => { rd.aimsYou = true; return ''; });   // c5 (Mirror Sheen): a spell with you among its targets (effects.js cpFits)
  { const mm = / with mana value (\d+) or (less|greater)$/.exec(rest); if (mm) { rd.mv = { op: mm[2] === 'less' ? '<=' : '>=', n: +mm[1] }; rest = rest.slice(0, mm.index); } }
  // T326: "Copy target instant or sorcery spell you control with mana value X" (League Guildmage, {X}{R}, {T}): X paid for the
  // ability (effects.js copy_spell rd.mvX: the spell's mana value on the stack, its X included, equals it)
  // (c5c34c, Resonance Technician: "{T}, Tap X untapped artifacts you control: …": the X of that cost, the same)
  if (/ with mana value x$/.test(rest) && a && a.cost && (/\{x\}/i.test(String(a.cost.mana || '')) || /^tap x untapped\b/i.test(String(a.cost.other || '').trim()))) { rd.mvX = true; rest = rest.replace(/ with mana value x$/, ''); }
  rest = rest.replace(/ you control$/, () => { rd.ctl = 'you'; return ''; });
  if (/ you control /.test(rest)) { rest = rest.replace(/ you control /, ' '); rd.ctl = 'you'; }       // "triggered ability you control from an artifact source"
  rest = rest.replace(/ you control$/, () => { rd.ctl = 'you'; return ''; });
  // T321: "… ability you control from another legendary source that's not a commander" (The Peregrine Dynamo): the source is
  // legendary, not this permanent, and not a commander (abilities.legendOther)
  let legendOther = false;
  rest = rest.replace(/ from another legendary source that'?s not a commander$/, () => { legendOther = true; return ''; });
  if (/\b(?:that|with|chosen|named)\b/.test(rest)) return unread(w0);
  if (legendOther) { if (!kindsOf(rest.trim(), rd) || !rd.abilities || rd.spells) return unread(w0); rd.abilities.legendOther = true; return set('copy', { src: 'target' }); }
  if (!kindsOf(rest.trim(), rd)) return unread(w0);
  return set('copy', { src: 'target' });
}

function walkAbility(a, def) {
  const map = assign(a, 'copy_spell', VERB);
  // (T326: an effect whose own words are a whole "when you next cast …, copy …" sentence keeps them: two such sentences (Howl of
  // the Horde, the second under Raid) were matched the wrong way round)
  for (const [e, { clause }] of map) { const own = lc(e.text).replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').trim(); read(e, a, def, /^when you next cast /.test(own) && clause && !lc(clause).startsWith(own.split('. ')[0]) ? own : clause); }
  // a copy inside a branch whose words still carry the branch's own condition ("if you win the flip, copy that spell":
  // Krark): the branch decides that condition, the copy reads the rest
  const unCond = list => { for (const x of list || []) {
    if (!x || typeof x !== 'object') continue;
    const c = lc(x.condition && x.condition.text).replace(/[.,]$/, '').trim();
    if (x.op === 'branch' && c) for (const e of x.sub || []) if (e && e.op === 'copy_spell' && e.rd && e.rd.words && e.rd.words.startsWith(c + ', ')) { const rest = e.rd.words.slice(c.length + 2); delete e.rd; read(e, a, def, rest); }
    // (e2 Breeches, the Blastmaker: "flip a coin. When you win the flip, copy that spell": the flip's own effects are the win's)
    if (x.op === 'flip_coin') for (const e of x.sub || []) { const wm = e && e.op === 'copy_spell' && e.rd && e.rd.words && /^(?:when|if) you win the flip, /.exec(e.rd.words); if (wm) { const rest = e.rd.words.slice(wm[0].length); delete e.rd; read(e, a, def, rest); } }
    unCond(x.sub); if (x.modes && x.modes.options) for (const o of x.modes.options) unCond([].concat(o));
  } };
  unCond(a.effects);
  // T24: "copy it. … If it's a permanent spell, the copy gains haste and 'At the beginning of the end step, sacrifice this
  // permanent.'" (Nalfeshnee): the copy keeps both as the token it becomes (rd.gains: copyStackSpell, which applies them to a
  // permanent copy only, the branch's condition); the two grants in the branch are this copy's words (by: 'copy_spell')
  { const es = (a.effects || []).filter(x => x && typeof x === 'object'), cp = es.filter(x => x.op === 'copy_spell');
    const br = es.find(x => x.op === 'branch' && /^if it'?s a permanent spell$/.test(lc(x.condition && x.condition.text).replace(/[.,]$/, '').trim()));
    if (cp.length === 1 && cp[0].rd && cp[0].rd.form === 'copy' && br && (br.sub || []).length === 2) {
      const kw = br.sub.find(x => x.op === 'grant_keyword' && /^the copy gains haste$/.test(lc(x.text || '').replace(/\.$/, '')));
      const tr = br.sub.find(x => x.op === 'grant_ability' && x.granted && x.granted.kind === 'triggered' && x.granted.event === 'end_step' && /^at the beginning of the end step, sacrifice this (?:permanent|token)\.?$/.test(lc(x.text || '')));
      if (kw && tr) {
        cp[0].rd.gains = { haste: true, sacEnd: true };
        Object.defineProperty(cp[0], '_cpGains', { value: cp[0].rd.gains, enumerable: false, writable: true, configurable: true });   // (kept if the copy is read again at run time)
        const by = (x, v) => Object.defineProperty(x, 'rd', { value: v, enumerable: false, writable: true, configurable: true });
        by(kw, { kw: 'haste', until: null, form: 'read_elsewhere', where: 'copy_spell', by: 'copy_spell' });
        by(tr, { key: 'by:copy_spell', standing: false, st: null, form: 'by', by: 'copy_spell', unread: null });
      } } }
  // e2 (Mizzix, Replica Rider): "… copy that spell … If the copy is a permanent spell, it gains haste and "At the beginning of your end
  // step, sacrifice this permanent."": the two grants beside the copy (in the same list, on that condition) are this copy's words;
  // the token keeps haste and is sacrificed at its controller's next end step (rd.gains sacEnd 'yours': copyGains)
  { const lists = []; const fl = ys => { if (!Array.isArray(ys)) return; lists.push(ys); for (const y of ys) if (y) { fl(y.sub); } }; fl(a && a.effects);
    const ifCopy = x => x && x.condition && /^if the copy is a permanent spell$/i.test(String(x.condition.text || '').trim().replace(/\.$/, ''));
    for (const L of lists) {
      const e = L.find(x => x && x.op === 'copy_spell' && x.rd && x.rd.form === 'copy');
      if (!e) continue;
      const kw = L.find(x => x && x.op === 'grant_keyword' && ifCopy(x) && /\bit gains haste\b/i.test(String(x.text || '') + ' ' + String(a.text || '')));
      const tr = L.find(x => x && x.op === 'grant_ability' && ifCopy(x) && x.granted && x.granted.kind === 'triggered' && /^at the beginning of your end step, sacrifice this (?:permanent|token)\.?$/i.test(String(x.text || '').trim()));
      if (!kw || !tr) continue;
      e.rd.gains = { haste: true, sacEnd: 'yours' };
      Object.defineProperty(e, '_cpGains', { value: e.rd.gains, enumerable: false, writable: true, configurable: true });
      const by = (x, v) => Object.defineProperty(x, 'rd', { value: v, enumerable: false, writable: true, configurable: true });
      by(kw, { kw: 'haste', until: null, form: 'read_elsewhere', where: 'copy_spell', by: 'copy_spell', condRead: true });
      by(tr, { key: 'by:copy_spell', standing: false, st: null, form: 'by', by: 'copy_spell', unread: null, condRead: true });
    } }
  // a modal ability whose bullets match its options one to one (Choreographed Sparks): each option's copy reads its own
  // bullet's copy sentence (the clause assigner can hand a text-less copy another mode's words), "you may choose new
  // targets" in that bullet speaking for it
  for (const x of a.effects || []) {
    if (!x || x.op !== 'modal' || !x.modes || !Array.isArray(x.modes.options)) continue;
    const bullets = String(/•/.test(x.text || '') ? x.text : a.text || '').split('•').slice(1).map(b => lc(b).replace(/\s*\([^)]*\)/g, '').trim());
    if (bullets.length !== x.modes.options.length) continue;
    x.modes.options.forEach((opt, i) => {
      const sents = bullets[i].split(/\.\s+/).map(z => z.replace(/\.$/, '').trim());
      const main = sents.filter(z => /^(?:you may )?cop(?:y|ies)\b/.test(z));
      const newT = sents.some(z => /^you may choose new targets\b/.test(z));
      const cps = [].concat(opt).filter(e => e && e.op === 'copy_spell');
      if (main.length !== 1 || cps.length !== 1) return;
      const e = cps[0]; delete e.rd; read(e, a, def, main[0]);
      if (newT && e.rd && e.rd.form === 'copy') e.rd.newTargets = 'may';
      // "The copy gains haste and 'At the beginning of the end step, sacrifice this token.'" (Choreographed Sparks): the
      // copy of the creature spell keeps both as the token it becomes (rd.gains: copyStackSpell). The two grants filed
      // beside the copy are this copy's words (by: 'copy_spell'): their handlers pass them by.
      if (e.rd && e.rd.form === 'copy' && sents.some(z => /^the copy gains haste and "at the beginning of the end step, sacrifice this token\.?"?$/.test(z))) {
        const sibs = [].concat(opt).filter(x => x && x !== e);
        const kw = sibs.find(x => x.op === 'grant_keyword' && /^the copy gains haste$/.test(lc(x.text || '').replace(/\.$/, '')));
        const tr = sibs.find(x => x.op === 'grant_ability' && x.granted && x.granted.kind === 'triggered' && x.granted.event === 'end_step' && /^at the beginning of the end step, sacrifice this token\.?$/.test(lc(x.text || '')));
        if (kw && tr) {
          e.rd.gains = { haste: true, sacEnd: true };
          const by = (x, v) => Object.defineProperty(x, 'rd', { value: v, enumerable: false, writable: true, configurable: true });
          by(kw, { kw: 'haste', until: null, form: 'read_elsewhere', where: 'copy_spell', by: 'copy_spell' });
          by(tr, { key: 'by:copy_spell', standing: false, st: null, form: 'by', by: 'copy_spell', unread: null });
        }
      }
    });
  }
  // a lone "you may choose new targets for the copies" piece speaks for the copies beside it
  const es = [...map.keys()];
  if (es.some(e => e.rd && e.rd.form === 'noop')) for (const e of es) if (e.rd && e.rd.form === 'copy' && e.rd.newTargets === 'keep') e.rd.newTargets = 'may';
  // "You may copy the exiled card. If you do, you may cast the copy without paying its mana cost" (Isochron Scepter, Elite
  // Arcanist): the card exiled with this permanent, copied and cast (form 'cast_copy'); the "if you do" clause is this one's
  // (rdDone: runList passes it by); "copy the exiled card" followed by anything else is left unread.
  const list = a.effects || [];
  // (T326: the list that holds an effect, a branch's included)
  const listOf = (l, x) => { if (!Array.isArray(l)) return null; if (l.includes(x)) return l; for (const y of l) { const r = y && (listOf(y.sub, x) || listOf(y.then, x) || listOf(y.else, x)); if (r) return r; } return null; };
  let nx2 = null;
  // trip3 (Spellweaver Volute): "copy the enchanted instant card. You may cast the copy without paying its mana cost. If you do, exile the
  // enchanted card and attach this Aura to another instant card in a graveyard.": the card this Aura enchants in a graveyard (its
  // enchantsCard), copied and cast free; the "if you do" branch is this one's (effects.js cast_copy of 'enchanted' rd.thenMove)
  for (const e of es) {
    if (lc(e.text || '').replace(/\.$/, '') !== 'copy the enchanted instant card') continue;
    const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null, subs = nx && nx.op === 'branch' ? nx.sub || [] : [];
    if (!(nx && /^you may cast the copy without paying its mana cost\. if you do\.*$/i.test(String((nx.condition && nx.condition.text) || '').trim()) && subs.length === 2
      && /^exile the enchanted card\.?$/i.test(String(subs[0].text || '').trim()) && /^attach this aura to another instant card in a graveyard\.?$/i.test(String(subs[1].text || '').trim()))) continue;
    if (!(def && require('./keyword').enchantOf(def) && require('./keyword').enchantOf(def).card)) continue;
    e.rd = Object.assign(e.rd || {}, { form: 'cast_copy', of: 'enchanted', free: true, thenMove: true }); delete e.rd.by; delete e.rd.unread;
    Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    for (const x of subs) Object.defineProperty(x, 'rdBy', { value: 'copy_spell', enumerable: false, configurable: true, writable: true });
  }
  for (const e of es) {
    if (!e.rd || !((e.rd.form === 'by' && e.rd.by === 'cast_copy') || (e.rd.form === 'unread' && (e.rd.unread === 'copy them' || !String(e.text || '').trim())))) continue;   // (T326: Tamiyo's "copy them", below; Bloodthirsty Adversary's textless one)
    const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
    const w = lc(e.text || '').replace(/\.$/, '');
    const subs = nx && nx.op === 'branch' && /^if you do$/i.test(String((nx.condition && nx.condition.text) || '').trim()) ? (nx.sub || []) : null;
    const said = subs && subs.map(x => lc(x.text || '').replace(/\.$/, '')).join(' ');
    if (subs && /^(?:you may )?copy (?:the exiled card|a card exiled with this (?:artifact|permanent|creature|enchantment))$/.test(w) && said === 'you may cast the copy without paying its mana cost') {
      Object.assign(e.rd, { form: 'cast_copy', of: 'exiled_with', free: true }); delete e.rd.by;
      Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (/^(?:you may )?copy a card exiled with this (?:artifact|permanent|creature|enchantment)$/.test(w) && nx && nx.op === 'play_from_zone' && /^if you do$/i.test(String((nx.condition && nx.condition.text) || '').trim()) && /^you may cast the copy without paying its mana cost\.?$/.test(lc(nx.text || ''))) {
      // e2 (Panoptic Mirror): the "if you do" filed on the cast itself; one card exiled with it (chosen), copied and cast
      Object.assign(e.rd, { form: 'cast_copy', of: 'exiled_with', free: true }); delete e.rd.by;
      Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (/^copy the exiled card$/.test(w) && nx && nx.op === 'play_from_zone' && /^you may cast the copy without paying its mana cost\.?$/.test(lc(nx.text || '')) && a.kind === 'triggered' && /\bthis turn\b/.test(lc(a.text || '')) && def && !def.isPermanent) {
      // T178: a spell's delayed "whenever … this turn, copy the exiled card. You may cast the copy without paying its mana cost"
      // (Surge to Victory; 603.7c): the card the spell exiled, carried on the delayed trigger (Game#armLater carry.exiled)
      Object.assign(e.rd, { form: 'cast_copy', of: 'carried', free: true }); delete e.rd.by;
      Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (/^copy the exiled card$/.test(w) && nx && nx.op === 'play_from_zone' && /^you may cast the copy without paying its mana cost\.?$/.test(lc(nx.text || '')) && a && a.kind === 'triggered' && /^whenever this creature [^"]*, copy the exiled card\. you may cast the copy without paying its mana cost\.?$/.test(lc(a.text || '').trim()) && def && /\bif a card is exiled this way, (?:that|this|the) creature gains "whenever this creature [^"]*, copy the exiled card\. you may cast the copy without paying its mana cost\.?"/.test(lc(def.text || ''))) {
      // T326 (Massimo, the Magician): "exile up to one target … card … If a card is exiled this way, that creature gains "Whenever
      // this creature deals combat damage to a player, copy the exiled card. You may cast the copy without paying its mana cost."":
      // the card that exile took, carried on the granted trigger (effects.js grant_ability 'trigger' rec.carry)
      Object.assign(e.rd, { form: 'cast_copy', of: 'carried', free: true }); delete e.rd.by;
      Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (/^copy the exiled card$/.test(w) && (sl => { const j = sl ? sl.indexOf(e) : -1, px = j > 0 ? sl[j - 1] : null, n2 = j >= 0 ? sl[j + 1] : null; return !!(px && px.op === 'exile' && n2 && n2.op === 'play_from_zone' && /^you may cast the copy without paying its mana cost\.?$/.test(lc(n2.text || '')) && /^exile target [^.]*\bcard\b[^.]* from (?:an opponent's|a|your|target player's) graveyard$/.test(lc(px.text || '').replace(/\.$/, '')) && (nx2 = n2)); })(listOf(a.effects, e))) {
      // T326 (Saruman of Many Colors): "exile target … card … from an opponent's graveyard. Copy the exiled card. You may cast the copy
      // without paying its mana cost.": the card the exile before it took (ctx.exiled), copied, the copy cast free
      Object.assign(e.rd, { form: 'cast_copy', of: 'exiled', free: true }); delete e.rd.by;
      Object.defineProperty(nx2, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (w === 'copy them' && (sl => { const j = sl ? sl.indexOf(e) : -1, px = j > 0 ? sl[j - 1] : null, n2 = j >= 0 ? sl[j + 1] : null; return !!(px && px.op === 'exile' && px.rd && px.rd.form === 'gy_target' && /^exile any number of target [^.]*\bcards from your graveyard$/.test(lc(px.text || '').replace(/\.$/, '')) && n2 && n2.op === 'play_from_zone' && /^you may cast any number of the copies\.?$/.test(lc(n2.text || '')) && (nx2 = n2)); })(listOf(list, e))) {
      // T326 (The Tale of Tamiyo): "Exile any number of target … cards from your graveyard. Copy them. You may cast any number of
      // the copies.": each card the exile before it took (ctx.exiled), copied, each copy cast paying its costs
      Object.assign(e.rd, { form: 'cast_copy', of: 'exiled', all: true, paid: true }); delete e.rd.by; delete e.rd.unread;
      Object.defineProperty(nx2, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (!w && /\bexile up to that many target [^.]*\bcards? [^.]*from your graveyard and copy them\. you may cast any number of the copies without paying their mana costs\b/.test(lc((a && a.text) || '')) && (sl => { const j = sl ? sl.indexOf(e) : -1, px = j > 0 ? sl[j - 1] : null, n2 = j >= 0 ? sl[j + 1] : null; return !!(px && px.op === 'exile' && n2 && n2.op === 'play_from_zone' && /^you may cast any number of the copies without paying their mana costs\.?$/.test(lc(n2.text || '')) && (nx2 = n2)); })(listOf(list, e))) {
      // T326 (Bloodthirsty Adversary): the textless "copy them" of "exile up to that many target … cards … from your graveyard and copy
      // them. You may cast any number of the copies without paying their mana costs." (the reflexive step's, read/repeat_for_each.js
      // 'paid_times'): each card the exile before it took (ctx.exiled), copied, each copy cast free
      Object.assign(e.rd, { form: 'cast_copy', of: 'exiled', all: true, free: true }); delete e.rd.by; delete e.rd.unread;
      Object.defineProperty(nx2, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
    } else if (/^(?:you may )?copy the exiled card$/.test(w)) { e.rd.form = 'unread'; e.rd.unread = 'cast a copy: ' + w + (said ? '; ' + said : ''); }
    // (other "copy it, and you may cast the copy" wordings: the cast is play_from_zone's, form 'by' as read)
  }
  // T326 (God-Eternal Kefnet): "Whenever you reveal an instant or sorcery card this way, copy that card and you may cast the
  // copy. That copy costs {2} less to cast.": the revealed card (the trigger's event card) is copied and the copy may be cast,
  // paying for it less {2} generic (601.2f); the cost clause is this one's (rdBy)
  for (const e of es) {
    const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
    if (!e.rd || e.rd.form !== 'by' || lc(e.text || '').replace(/\.$/, '') !== 'copy that card and you may cast the copy' || !a.trigger || a.trigger.event !== 'draw') continue;
    const m = nx && nx.op === 'cost_reduction' && /^that copy costs \{(\d+)\} less to cast\.?$/.exec(lc(nx.text || ''));
    if (!m) continue;
    Object.assign(e.rd, { form: 'cast_copy', of: 'drawn', paid: true, less: +m[1] }); delete e.rd.by;
    try { Object.defineProperty(nx, 'rdBy', { value: 'copy_spell', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
  }
  // T26: "Then copy each card exiled with this enchantment. You may cast any number of the copies without paying their mana
  // costs." (Arcane Bombardment): every card exiled with this permanent is copied, and each copy may be cast (form
  // 'cast_copy', of 'exiled_with', all); the cast clause is this one's (rdDone)
  for (const e of es) {
    const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
    const w = lc(e.text || '').replace(/\.$/, '');
    if (!/^(?:then )?copy each card exiled with this (?:enchantment|artifact|creature|permanent)$/.test(w) || !nx || nx.op !== 'play_from_zone') continue;
    if (!/^you may cast any number of the copies without paying their mana costs\.?$/.test(lc(nx.text || ''))) continue;
    e.rd.form = 'cast_copy'; e.rd.of = 'exiled_with'; e.rd.free = true; e.rd.all = true; delete e.rd.unread; delete e.rd.by;
    Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
  }
  // T326 (Eye of the Storm): "Then that player copies each instant or sorcery card exiled with this enchantment. For each copy, the
  // player may cast the copy without paying its mana cost.": as Arcane Bombardment's, the copies cast by the player whose cast the
  // trigger is about (rd.byEvt: effects.js)
  for (const e of es) {
    const w = lc(e.text || '').trim().replace(/\.$/, '');
    if (!/^then that player copies each instant or sorcery card exiled with this (?:enchantment|artifact|creature|permanent)\. for each copy, the player may cast the copy without paying its mana cost$/.test(w) || !a || !a.trigger || a.trigger.event !== 'cast_spell') continue;
    e.rd.form = 'cast_copy'; e.rd.of = 'exiled_with'; e.rd.free = true; e.rd.all = true; e.rd.byEvt = true; delete e.rd.unread; delete e.rd.by;
  }
  // T326 batch E (Zethi, Arcane Blademaster): "copy each exiled card you own with a kick counter on it. You may cast the copies.":
  // every such card stays in exile; each copy may be cast, paying its costs (form 'cast_copy', of 'kick_own', all, paid); the cast
  // clause is this one's (rdDone)
  for (const e of es) {
    const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
    if (!/^copy each exiled card you own with a kick counter on it\.?$/.test(lc(e.text || '').trim()) || !nx || nx.op !== 'play_from_zone' || !/^you may cast the copies\.?$/.test(lc(nx.text || '').trim())) continue;
    e.rd.form = 'cast_copy'; e.rd.of = 'kick_own'; e.rd.paid = true; e.rd.all = true; delete e.rd.unread; delete e.rd.by;
    Object.defineProperty(nx, 'rdDone', { value: true, enumerable: false, configurable: true, writable: true });
  }
}

const TWIN = /^if you would copy a spell one or more times, instead copy it that many times plus an additional time\b/;
const WATCH = /^whenever you copy an? (instant |instant or sorcery )?spell$/;

function parse(def) {
  // T82: "Copy target permanent spell you control. (The copy becomes a token.)" (Lithoform Engine) filed as copy_permanent: a
  // spell copy (707.10, 608.3f), this part's (re-filed before the readers run, once)
  for (const k of ['activated', 'triggers', 'statics', 'loyaltyAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r);
    for (const e of (a && a.effects) || []) if (e && e.op === 'copy_permanent' && /^copy target (?:[a-z]+ )?permanent spell(?: you control)?\.?$/i.test(String(e.text || '').trim())) { e.op = 'copy_spell'; delete e.rd; } }
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
  // Twinning Staff's replacement and Kalamax's "whenever you copy" trigger
  def.rdTwin = String(def.text || '').split('\n').some(l => TWIN.test(lc(l)));
  // the replacement's own copy effect is Twinning Staff's rule (def.rdTwin, copyStackSpell), not a copy of its own
  if (def.rdTwin) for (const r of def.replacements || []) for (const e of (r.a || r).effects || []) if (e && e.op === 'copy_spell' && /\binstead copy it that many times plus an additional time\b/.test(lc(e.text || ''))) e.rd = { key: 'twin', words: lc(e.text), form: 'by', by: 'twin' };
  for (const r of def.triggers || []) {
    // (T326: the data may file the head as the subject "a spell you copy" with no condition, The Twelfth Doctor: its own words)
    const t = lc(r.a && r.a.trigger && r.a.trigger.condition && r.a.trigger.condition.text) || (r.a && r.a.trigger && !r.a.trigger.condition ? lc(String(r.a.text || '').split(',')[0]) : '');
    const m = WATCH.exec(t);
    if (m && r.a.trigger) Object.defineProperty(r.a.trigger, 'rdCopyWatch', { value: { instant: !!m[1] && /^instant $/.test(m[1]), spell: !m[1] }, enumerable: false, configurable: true, writable: true });
  }
}

/** read, with `whose` for a target copy ('you': "…spell you control"; 'any': any player's spell), as the first slice had it. */
function readWhose(e, a, def, cl) {
  const rd = read(e, a, def, cl);
  if (rd && rd.src === 'target' && rd.whose === undefined) rd.whose = rd.ctl === 'you' ? 'you' : 'any';
  return rd;
}

module.exports = { parse, read: readWhose };
