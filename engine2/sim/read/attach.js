'use strict';
// Reader for the part attach (P25, 10 Dec): what is attached to what, read once when the card is loaded. effects.js
// OPS.attach reads e.rd only:
//
//   form   'enchant'  the Aura's own "Enchant <object>" line (filed by the data as an attach effect of a static): what it
//                     may enchant is read/keyword.js rdKw.enchant's (P38c); nothing happens when the line "resolves"
//          'equip'    an equip ability ("Equip {N}", "Equip legendary creature {1}", "Equip—<cost>"): the host was chosen
//                     as the ability was activated (ctx.equipHost); its qualifier is rdKw.equip's (P38c)
//          'target'   the wearer is attached to a target ("attach it / this Equipment to target creature you control",
//                     reconfigure): targeted as the ability goes on the stack
//          'host'     the wearer is attached to an object an earlier part of the ability or the trigger names, not a
//                     target ("then attach this Equipment to it", "attach this Aura to it" after Animate Dead's return,
//                     "attach it to that creature")
//          'role'     the split-off "attached to …" of a Role token (P40b): create_token makes it attached (roles.js)
//          'self_host' a wearer is put onto the battlefield attached to the card with the ability ("attached to this
//                     creature", "attached to ~")
//   wearer 'self'     the card with the ability (an Equipment or Aura)
//          'made'     the Equipment or Aura an earlier effect made or put (Job select's token, "create an Equipment token,
//                     then attach it")
//   host   (form 'host') 'it' the object the effect before acted on (ctx.last), else the trigger's object;
//          'that' the trigger's object ("that creature"), else ctx.last
//   whose  (form 'target') 'you' (… you control) | 'any'
//   kind   (form 'target') 'creature' | 'permanent'
//   may    "you may attach …"
//   unread the words, when not understood (the handler records a gap and does nothing)

const { lc, assign } = require('./clauses');

const VERB = /\b(?:un)?attach(?:ed|es)?\b|^enchant\b|^equip\b|^reconfigure\b|\bsticker\b/;
const SELF = '(?:it|this|~|this (?:equipment|aura|enchantment|artifact|vehicle|card))';
const KW_IT = new Set(['job select', 'living weapon', 'for mirrodin!']);

function isWearable(def) { return !!def && (def.isEquipment || def.isAura || (def.types && def.types.has && def.types.has('equipment'))); }

function readWords(s, def, a) {
  let m, may = false;
  s = s.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().replace(/[.;]$/, '').trim();
  s = s.replace(/^\d+(?:—\d+)? \| /, '').replace(/^if you do, /, '');
  s = s.replace(/^if an? [a-z ,-]+? (?:is|was) put onto the battlefield this way, (?=(?:you may )?attach it\b)/, '');   // T97: the branch's condition (read/branch.js 'way' 'put'), Armored Skyhunter
  if (/^then attach them to another creature$/.test(s) && a && require('./gain_control').FUMBLE.test(String(a.text || '').toLowerCase().trim())) return { form: 'by', by: 'gain_control' };   // c5c34c (Fumble: gain_control fumble attaches them)
  // "create a 2/1 Dwarf Berserker token, then attach this Equipment to it": the create is create_token's; the attach is ours
  s = s.replace(/^(?:create|manifest|put) [^"]*?(?:, then| and) (?=(?:you may )?attach )/, '');
  s = s.replace(/^(?:then|and) /, '').replace(/^you may /, () => { may = true; return ''; }).replace(/^then /, '').trim();
  const self = isWearable(def);
  // c5c34c (Soul Seizer): "When this creature deals combat damage to a player, you may transform it. If you do, attach it to target
  // creature that player controls.": the transformed Aura (Ghastly Haunting) onto a creature of the damaged player (effects.js attach 'flip_attach')
  if (/^attach it to target creature that player controls$/.test(s) && a && a.kind === 'triggered' && (a.effects || []).some(x => x && x.op === 'transform_flip')) return { form: 'flip_attach' };
  // a Licid becomes an Aura and attaches itself (change of type and a cost to end it): not read here
  if (a && /\bloses this ability and becomes an aura\b|\bto end this effect\b/.test(lc(a.text))) {
    // trip3 (Tempting Licid): read/change_type.js reads the Licid line; the attach onto the ability's target is its (effects.js 'licid')
    const ct = (a.effects || []).find(x => x && x.op === 'change_type');
    // (T326 Dominating Licid: its change filed as transform_flip, the "you may pay {U} to end this effect" in the attach's own words)
    if (!ct && (a.effects || []).some(x => x && x.op === 'transform_flip') && require('./change_type').licidEnd(a) && /^attach it to target creature(?:\. you may pay (?:\{[0-9wubrgc]\})+ to end this effect)?$/.test(s)) return { form: 'licid' };
    // (e3e415 Transmogrifying Licid: the end cost in the attach's words too, the one change_type read)
    { const cr = ct && (require('./change_type').read(ct, a, def) || {}); const m = /^attach it to target creature(?:\. you may pay ((?:\{[0-9wubrgc]\})+) to end this effect)?$/.exec(s);
      return cr && cr.form === 'licid' && m && (!m[1] || lc(cr.endCost || '') === m[1]) ? { form: 'licid' } : null; }
  }
  // the Aura's own enchant line
  // e3 (Next of Kin): "return this card to the battlefield attached to that creature at the beginning of the next end step", filed as
  // an attach: a return of this card (read/reanimate.js reads it: delay 'end', attachedTo 'that creature'; effects.js attach as_return)
  if (/^return this card to the battlefield attached to that creature at the beginning of the next end step$/.test(s) && def && def.isAura) return { form: 'as_return' };
  if (/^enchant [a-z ,'-]+$/.test(s) && a && a.kind === 'static') return { form: 'enchant' };
  // an equip ability, with or without its reminder
  if (/^equip\b/.test(s) || (a && a.rd && a.rd.equip)) return { form: 'equip', may };
  // T326 (Lynde, Cheerful Tormentor): "you may attach a Curse attached to you to one of your opponents" (effects.js 'curse_to_opp')
  if (/^attach a curse attached to you to one of your opponents$/.test(s)) return { form: 'curse_to_opp', may };
  // K8b: reconfigure's other half, "unattach from a creature" (702.151a; cards.js reconfigureAbilities)
  if (/^reconfigure: unattach$/.test(s)) return { form: 'unattach_self' };
  // c5c34c (Elbrus, the Binding Blade): "When equipped creature deals combat damage to a player, unattach Elbrus, then transform it."
  if (/^unattach ~$/.test(s) && def && def.subLc && def.subLc.includes('equipment')) return { form: 'unattach_self' };
  // c5c34c (Carry Away): "When this Aura enters, unattach enchanted Equipment.": the Equipment it enchants comes off what it equips
  if (/^unattach enchanted equipment$/.test(s) && def && def.isAura) return { form: 'unattach_host' };
  // c5c34c (Disarm): "Unattach all Equipment from target creature.": every Equipment attached to the target comes off (effects.js attach 'unattach_target')
  if (/^unattach all equipment from target creature$/.test(s)) return { form: 'unattach_target' };
  // T326 (Stolen Uniform): "Attach it to the chosen creature." the Equipment the control change took (ctx.last) onto this effect's own
  // target, chosen with it; "When you lose control of that Equipment this turn, … unattach it." the control change's (read/gain_control.js)
  if (/^attach it to the chosen creature$/.test(s) && a && /^choose target creature you control and target (?:equipment|aura)\. gain control of that (?:equipment|aura) until end of turn\./.test(String(a.text || '').toLowerCase())) return { form: 'target', wearer: 'made', whose: 'you', kind: 'creature', quals: [], upTo: false, may };
  if (/^when you lose control of that (?:equipment|aura) this turn, if it'?s attached to a creature you control, unattach it$/.test(s) && a && (a.effects || []).some(x => x && x.op === 'gain_control') && require('./gain_control').LOSE_UNATTACH.test(String(a.text || '').toLowerCase())) return { form: 'by', by: 'gain_control' };
  // T326 (Tamiyo's Compleation): "When this Aura enters, tap enchanted permanent. If it's an Equipment, unattach it.": the enchanted
  // permanent (an Equipment) becomes unattached from what it equips (effects.js attach 'unattach_host')
  if (/^unattach it$/.test(s) && a && /\benchanted permanent\. if it'?s an equipment, unattach it\.?$/.test(String(a.text || '').toLowerCase())) return { form: 'unattach_host' };
  // T26: "You may unattach an Equipment from a creature you control. If you do, tap that creature …" (Akiri): an Equipment
  // of yours attached to a creature of yours, chosen as it resolves (not a target); that creature is "that creature" (ctx.last)
  if (/^unattach an equipment from a creature you control$/.test(s)) return { form: 'unattach_choose', may };
  // e3 (Fulgent Distraction): "Choose two target creatures. Tap those creatures, then unattach all Equipment from them.": every Equipment on
  // the creatures the tap before it took (effects.js attach 'unattach_them')
  if (/^unattach all equipment from them$/.test(s)) return { form: 'unattach_them' };
  // c5 (Crown of the Ages): "Attach target Aura attached to a creature to another creature.": any Aura on a creature, targeted; the new
  // creature is not targeted, one the Aura could enchant (effects.js 'aura_move')
  if (/^attach target aura attached to a creature to another creature$/.test(s)) return { form: 'aura_move', may: false };
  // c5c34c (Kudzu): "When enchanted land becomes tapped, destroy it. That land's controller may attach this Aura to a land of their
  // choice.": the destroyed land's controller moves this Aura (still on the battlefield until state-based actions) to a land of their
  // choice, or lets it go (effects.js attach ctl_move)
  if (/^that land'?s controller may attach this aura to a land of their choice$/.test(s) && def && def.isAura && a && a.kind === 'triggered') return { form: 'ctl_move', may: true };
  // T326 (Steam Vines): "… destroy it and this Aura deals 1 damage to that land's controller. That player attaches this Aura to a land of
  // their choice.": the same move, not optional (with no other player's land, one of their own)
  if (/^that player attaches this aura to a land of their choice$/.test(s) && def && def.isAura && a && a.kind === 'triggered' && /\bdestroy it and this aura deals \d+ damage to that land'?s controller\. that player attaches this aura\b/.test(lc(a.text || ''))) return { form: 'ctl_move', may: false };
  // reconfigure: attach to target creature you control (the unattach half is the keyword's own)
  if (/^reconfigure\b/.test(s)) return { form: 'target', wearer: 'self', whose: 'you', kind: 'creature', may };
  // e3e415 (Kjeldoran Pride): "{2}{U}: Attach this Aura to target creature other than enchanted creature.": any creature but the one it
  // enchants (effects.js 'target' leaves its host out); the AI moves its own Aura to one of its own creatures (friendly)
  if (/^attach this aura to target creature other than enchanted creature\.?$/.test(s) && def && def.isAura && a && a.kind === 'activated') return { form: 'target', wearer: 'self', whose: 'any', kind: 'creature', friendly: true, may: false };
  // T326: "If you control Equipment named Helm of Kaldra, Sword of Kaldra, and Shield of Kaldra, create Kaldra, a legendary 4/4 …
  // token. Attach those Equipment to it." (Helm of Kaldra): each Equipment of yours with one of those names, onto the token made
  { const nm = /^attach those equipment to it$/.test(s) && a && /\bif you control equipment named ((?:[a-z' -]+, )+and [a-z' -]+), create [^.]*\btoken\b/.exec(lc(a.text));
    if (nm) return { form: 'those_named', names: nm[1].split(/, (?:and )?/).map(x => x.trim()).filter(Boolean), may }; }
  // "attach that Equipment to target creature you control" (Hammer of Nazahn): the trigger's Equipment
  if ((m = /^attach that equipment to target creature( you control)?$/.exec(s))) return { form: 'target', wearer: 'evt', whose: m[1] ? 'you' : 'any', kind: 'creature', quals: [], upTo: false, may };
  // "attach [up to one] target Equipment you control to [up to one] target creature you control" (Brass Squire, Kor
  // Outfitter, Blacksmith's Talent): two targets, the Equipment and the creature (form 'equip_to')
  if ((m = /^attach (up to one )?target equipment you control to (up to one )?target creature( you control)?$/.exec(s))) return { form: 'equip_to', upToW: !!m[1], upTo: !!m[2], whose: m[3] ? 'you' : 'any', may };
  // T103: "[you may] attach any number of Auras and Equipment you control to target permanent or player / target creature you
  // control / it" (Ardenn, Beatrix, Heavenly Blademaster): the wearers are NOT targets: its controller chooses any number of
  // its own as it resolves (pilot.chooseWearers, anyNumber); the host is a target (kind creature | permanent | permanent or
  // player) or the trigger's own object. A player can wear only an Aura that enchants players; one that can't go there stays
  // (701.3b). form 'any_to': wKinds, host 'target' | 'self' | 'it' | 'that', kind, whose
  // T220: "attach all Equipment you control to ~" (Balan): every one that can go there, nobody chooses (all). The card itself
  // ("~", "this creature") is a host for any kind of ability; a spell's "it" only when the spell's one earlier target is that
  // creature ("Target creature gets +2/+2 … you may attach any number of Equipment you control to it": Battlefield
  // Improvisation, host 'it' = ctx.last); "Choose a Dwarf you control. … to it" (Armed and Armored) stays unread
  if ((m = /^attach (any number of|all) (auras and equipment|equipment and auras|auras|equipment) you control to (?:target (creature|permanent|permanent or player)( you control)?|(it|that creature|~|this creature))$/.exec(s))) {
    const host = m[5] ? (m[5] === 'that creature' ? 'that' : m[5] === 'it' ? 'it' : 'self') : 'target';
    const aText = lc(a && a.text);
    const spellIt = host === 'it' && /^target creature\b/.test(aText) && !/\bchoose\b/.test(aText) && (aText.match(/\btarget\b/g) || []).length === 1;
    const choseIt = host === 'it' && /\bchoose an? [a-z]+ you control\. attach any number of equipment you control to it\b/.test(aText) && !/\btarget\b/.test(aText);   // (e2 Armed and Armored: read/choose.js own_pick, ctx.last)
    if (host !== 'target' && host !== 'self' && !(a && a.kind === 'triggered') && !spellIt && !choseIt) return null;   // (a spell's "it" is a chosen object no field holds: Armed and Armored)
    return Object.assign({ form: 'any_to', wKinds: m[2].replace(/s\b/g, '').split(' and '), host, kind: m[3] ? m[3].replace(/ /g, '_') : 'creature', whose: m[4] ? 'you' : 'any', may }, m[1] === 'all' ? { all: true } : {}, spellIt || choseIt ? { spellIt: true } : {});
  }
  // e2 (Bruna, Light of Alabaster): "[you may] attach to it any number of Auras on the battlefield": any_to as above, every seat's
  // Auras (wAny), chosen as it resolves; "it" is the trigger's own creature (the ability's source: host 'self')
  if (/^(?:you may )?attach to (?:it|~|this creature) any number of auras on the battlefield$/.test(s) && a && a.kind === 'triggered' && /^whenever (?:~|this creature) (?:attacks|blocks|attacks or blocks)\b/.test(lc(a.text).replace(new RegExp('^whenever ' + lc((def && def.name) || '').split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b'), 'whenever ~')))
    return { form: 'any_to', wKinds: ['aura'], host: 'self', kind: 'creature', whose: 'any', may, wAny: true };
  // T326 (Arcanum Wings): aura swap's own ability "Exchange this Aura with an Aura card in your hand." (702.65a; effects.js aura_swap)
  if (/^exchange this aura with an aura card in your hand$/.test(s) && a && a.kind === 'activated' && /^aura swap\b/i.test(String(a.text || '').trim()) && def && def.isAura) return { form: 'aura_swap' };
  // e2 (Bruna): "[you may] put onto the battlefield attached to it any number of Aura cards that could enchant it from your graveyard
  // and/or hand": Aura cards of those zones onto the source, chosen as it resolves (effects.js aura_any_self)
  if (/^(?:you may )?put onto the battlefield attached to (?:it|~|this creature) any number of aura cards that could enchant it from your (graveyard and\/or hand|hand and\/or graveyard)$/.test(s) && a && a.kind === 'triggered')
    return { form: 'aura_any_self', may };
  // T314: "attach all Equipment on the battlefield to it" (Vulshok Battlemaster): every Equipment of every player that can go
  // there, nobody chooses; control does not change (701.3). any_to with all + wAny (the wearers of every seat)
  if ((m = /^attach all (equipment|auras) on the battlefield to (it|~|this creature)$/.exec(s)) && a && a.kind === 'triggered') return { form: 'any_to', wKinds: [m[1].replace(/s$/, '')], host: m[2] === 'it' ? 'it' : 'self', kind: 'creature', whose: 'any', may, all: true, wAny: true };
  // P25c, the general form of it: the wearers are targets ("[up to one | any number of] target Equipment / Aura / Aura or
  // Equipment [you control]"), the host a target ("target [attacking] creature [you control]") or named ("it", "that
  // creature", "~", "this creature", "her") (Codsworth, Magnetic Theft, Aura Finesse, Raubahn, Weapons Vendor, Amy Rose,
  // Armory Automaton, Super-Soldier Serum, Kemba, Sokka, Kazuul's Toll Collector). wKinds, wWhose, wN (Infinity: any
  // number), upToW; host 'target' (whose, hq qualifier) | 'self' | 'that' | 'it'
  // T65: "target Aura or Equipment attached to a creature you control" (Halvar, God of Battle): a wearer of anyone's, on a
  // creature of yours (wOn 'your_creature')
  // T220: the target creature may be named by its creature type ("to target Rebel you control": Barret): hostSub
  // e2 (Frodo, Determined Hero): "target Equipment you control with mana value 2 or 3": wMv, the wearer's mana values
  let wMv = null; { const mv = / with mana value (\d+) or (\d+)(?= to )/.exec(s); if (mv && /^attach (?:up to one |any number of )?target (?:equipment|aura|aura or equipment) you control with mana value/.test(s)) { wMv = [+mv[1], +mv[2]]; s = s.replace(mv[0], ''); } }
  // e3 (Simic Guildmage): "attach target Aura attached to a permanent to another permanent with the same controller": the Aura's
  // present host is the anchor; the new host a target of that host's controller (wOn 'any', hKind, sameCtl)
  if ((m = /^attach target aura attached to an? (permanent|creature) to another (permanent|creature) with the same controller$/.exec(s))) return { form: 'equip_to', wKinds: ['aura'], wWhose: 'any', wOn: m[1] === 'creature' ? 'creature' : 'any', wN: 1, upToW: false, host: 'target', upTo: false, whose: 'any', hq: null, hKind: m[2], sameCtl: true, may, gen: true };
  if ((m = /^attach (up to one |any number of )?target (equipment|aura|aura or equipment)( you control| attached to a creature you control)? to (?:(up to one )?target (attacking )?([a-z]+)( you control)?|(it|that creature|~|this creature|him|her))$/.exec(s))) {
    const hostSub = m[6] && m[6] !== 'creature' ? m[6] : null;
    if (hostSub && !require('./filter').isSub(hostSub)) return null;
    const host = m[8] ? (m[8] === 'that creature' ? 'that' : m[8] === 'it' ? 'it' : 'self') : 'target';
    const on = m[3] === ' attached to a creature you control';
    return Object.assign({ form: 'equip_to', wKinds: m[2].split(' or '), wWhose: m[3] && !on ? 'you' : 'any', wOn: on ? 'your_creature' : null, wN: m[1] === 'any number of ' ? Infinity : 1, upToW: !!m[1], host, upTo: !!m[4], whose: m[7] ? 'you' : 'any', hq: m[5] ? 'attacking' : null, may, gen: true }, hostSub ? { hostSub } : {}, wMv ? { wMv } : {});
  }
  // T326 (Enchantment Alteration): "Attach target Aura attached to a creature or land to another permanent of that type": the Aura is the
  // target; where it goes is chosen as it resolves, another permanent of the type its host has that it can enchant (effects.js aura_move)
  if ((m = /^attach target aura attached to an? (creature|land|artifact|enchantment)(?: or (creature|land|artifact|enchantment))? to another permanent of that type$/.exec(s))) return { form: 'aura_move', onKinds: [m[1], m[2]].filter(Boolean), may };
  // "you may attach an Equipment you control to it" (Nahiri, the Lithomancer; Goldwardens' Gambit): no target; the creature
  // the ability made or named (form 'eq_to_host')
  if (/^attach an equipment you control to (?:it|him|her|that creature|the token)$/.test(s)) return { form: 'eq_to_host', host: 'it', may };   // (trip3 Winter Soldier, Icy Assassin: "him", the card it returned)
  // T326 batch E (Unexpected Request): "… to that creature. If you do, unattach it at the beginning of the next end step." (effects.js later 'end')
  if (/^attach an equipment you control to (?:it|that creature)\. if you do, unattach it at the beginning of the next end step\.?$/.test(s)) return { form: 'eq_to_host', host: 'it', may, unattachEnd: true };
  // T326 batch E (Reckless Crew): "For each of those tokens, you may attach an Equipment you control to it." filed on its own (no
  // repeat_for_each around it): once per token the ability just made, a different Equipment each (effects.js eq_each)
  if (/^for each of those (?:creature )?tokens, (?:you may )?attach an equipment you control to it$/.test(s) && a && (a.effects || []).some(x => x && x.op === 'create_token')) return { form: 'eq_each', may: true };
  // T220: "then you may attach an Equipment you control to ~" (Yuffie): onto the card itself
  if (/^attach an equipment you control to (?:~|this creature)$/.test(s)) return { form: 'eq_to_host', host: 'self', may };
  // T326: "As this permanent transforms into Curse of Leeches, attach it to a player." (read/replacement.js as_transform)
  if (/^(?:as (?:this permanent|~) transforms into ~, )?attach it to a player\.?$/.test(s) && a && a.kind === 'replacement' && /^as (?:this permanent|.+?) transforms into [^,]+, attach it to a player\.?$/i.test(String(a.text || ''))) return { form: 'player_choose', wearer: 'self', may: false };
  // a curse that moves on: "attach this Aura to another one of your opponents chosen at random" (Maddening Hex)
  // e2 (Archnemesis): "Whenever a player attacks you, you may attach this Aura to that player.": the attacking player (effects.js player_attacker)
  if (/^(?:you may )?attach this aura to that player$/.test(s) && /^whenever a player attacks you, (?:you may )?attach this aura to that player\.?$/.test(lc(a && a.text).trim())) return { form: 'player_attacker', wearer: 'self', may: /^you may\b/.test(s) || may };
  if (/^attach this aura to another one of your opponents chosen at random$/.test(s)) return { form: 'player_random', wearer: 'self', may };
  // "attach [it / this Equipment] to target creature [you control]"
  if ((m = new RegExp('^attach (?:' + SELF + ' )?to (?:(up to one|one) )?target ((?:legendary |nontoken |untapped |tapped |attacking |non-[a-z]+ )?[a-z]+)( you control| an opponent controls)?$').exec(s))) {   // (c5 Rosethorn Halberd: 'non-human', a subtype it isn't: effects.js quals)
    const it = /^attach it\b/.test(s);
    const kind = m[2].split(' ').pop();
    if (kind === 'player' || kind === 'opponent' || kind === 'land') return null;
    return { form: 'target', wearer: it && !self ? 'made' : 'self', whose: m[3] === ' you control' ? 'you' : m[3] ? 'opp' : 'any', kind, quals: m[2].split(' ').slice(0, -1), upTo: !!m[1], may };
  }
  // T29: "attach an Equipment that was attached to ~ to that creature" (Zack Fair, after it was sacrificed): an Equipment of
  // yours whose last host was this card (Game#move lastHost), onto the creature the ability named (form 'was_attached')
  if (/^attach an equipment that was attached to ~ to that creature$/.test(s)) return { form: 'was_attached', host: 'that', may };
  // trip3 (Rhuk, Hexgold Nabber): "Whenever an equipped creature you control other than ~ attacks or dies, you may attach all Equipment
  // attached to that creature to ~": the Equipment on that creature now, or (it died) those whose last host it was and that are
  // unattached (Game#move lastHost), onto this creature
  if (/^attach all equipment attached to that creature to ~$/.test(s) && a && a.kind === 'triggered' && /^whenever an equipped creature you control other than [^,]+ attacks or dies, /i.test(String(a.text || ''))) return { form: 'all_from_that', may };
  // T29: "you may attach one of them to a Samurai you control" (Gilgamesh): one of the Equipment the ability just put onto the
  // battlefield, onto a creature of yours (of that subtype) chosen as it resolves, no target (form 'one_of_them')
  if ((m = /^attach one of them to an? ([a-z]+) you control$/.exec(s))) return { form: 'one_of_them', hostSub: m[1] === 'creature' ? null : m[1], may };
  // T29: "… to the battlefield attached to that creature" split off by the data (Unfinished Business): the return's own rider
  // (read/reanimate.js attachedTo, effects.js putBack0): nothing of its own
  // T151: the same rider after a return of the card itself that reads it (read/reanimate.js rd.attachedTo 'that creature':
  // Dragon Breath, Smoke Shroud, Dragon Shadow); the data's attach may hold the whole sentence
  if (/^(?:(?:you may )?return this card from your graveyard to the battlefield )?attached to that creature$/.test(s) && a && (a.effects || []).some(x => { if (!x || (x.op !== 'reanimate' && x.op !== 'return_from_gy')) return false; const r = require('./reanimate').readIn(x, a, def); return !!r && r.attachedTo === 'that creature' && r.form === 'self'; })) return { form: 'role', may: false };
  // T326 day A (Gryff's Boon): "… attached to target creature": the return's own target (read/reanimate.js rd.attachedTo; chosen by
  // effects.js gyReturn 'self' as the ability is put on the stack)
  if (/^(?:return this card from your graveyard to the battlefield )?attached to target creature\.?$/.test(s) && a && (a.effects || []).some(x => { if (!x || x.op !== 'return_from_gy') return false; const r = require('./reanimate').readIn(x, a, def); return !!r && r.attachedTo === 'target creature' && r.form === 'self'; })) return { form: 'role', may: false };
  // T326 (Vengeful Strangler): "… transformed under your control attached to target creature or planeswalker an opponent controls":
  // the return's own target (read/reanimate.js rd.attachedTo 'target'; chosen by effects.js gyReturn 'evt' as the trigger goes on the stack)
  if (/^attached to target (?:creature or planeswalker|creature|planeswalker) an opponent controls$/.test(s) && a && require('./reanimate').dfcAttachTarget(a) && (a.effects || []).some(x => { if (!x || x.op !== 'reanimate') return false; const r = require('./reanimate').readIn(x, a, def); return !!r && r.attachedTo === 'target'; })) return { form: 'role', may: false };
  // T220: "… attached to a creature you control" split off a return that reads it (read/reanimate.js rd.attachedTo; One Last Job)
  if (/^attached to a creature you control$/.test(s) && a && reRider(a, 'a creature you control', def)) return { form: 'role', may: false };
  // T326 (Rohirrim Chargers): "Whenever you exert a creature, reveal cards … until you reveal an Equipment card. Put that card onto the
  // battlefield attached to that creature, …": the Equipment the put just made, onto the exerted creature (effects.js attach put_to_evt)
  if (/^attached to that creature$/.test(s) && a && /^whenever you exert a creature, reveal cards from the top of your library until you reveal an equipment card\. put that card onto the battlefield attached to that creature\b/.test(lc(a.text).trim())) return { form: 'put_to_evt', may: false };
  if (/^attached to that creature$/.test(s) && a && /\bto the battlefield attached to that creature\b/.test(lc(a.text)) && (a.effects || []).some(x => x && x.op === 'reanimate' && /attached to that creature/i.test(x.text || ''))) return { form: 'role', may: false };
  // T314: "attach this Aura / Equipment to a creature you control" (Breath of Fury): the card itself, onto a creature its
  // controller chooses as it resolves (no target, 701.3)
  if (/^attach this (?:aura|equipment) to a creature you control$/.test(s) && self) return { form: 'made_to_yours', wearer: 'self', may };
  // T314: "… then create a … token and attach that Equipment to it" (Grip of Phyresis): the Equipment the ability targeted
  // before (ctx.picked), onto the object the ability just made (ctx.last); neither is a new target
  if (/^attach that (?:equipment|aura) to (?:it|the token|that token)$/.test(s) && !self && a && (a.effects || []).some(x => x && x.target && x.target.n_targets && x.op !== 'attach')) return { form: 'host', wearer: 'picked', host: 'it', may };
  // T11: "attach it to a creature you control" (Stonehewer Giant, Inventory Management): what the ability just put, onto a
  // creature its controller chooses as it resolves (no target, 701.3)
  if (/^(?:you may )?attach it to a creature you control$/.test(s) && !self) return { form: 'made_to_yours', wearer: 'made', may: may || /^you may\b/.test(s) };
  // T326 (Quest for the Holy Relic): "search your library for an Equipment card, put it onto the battlefield, attach it to a creature
  // you control, then shuffle": the shuffle is the search's own (effects.js search_library)
  if (/^attach it to a creature you control, then shuffle$/.test(s) && !self && a && (a.effects || []).some(x => x && x.op === 'search_library')) return { form: 'made_to_yours', wearer: 'made', may };
  // "if it's an Equipment, attach it to ~ / this creature" (Thieving Skydiver): what the ability took, onto the card itself
  if (/^attach it to (?:this creature|~)$/.test(s) && !self) return { form: 'self_host', wearer: 'made', may };
  // T326 (Goblin Plate Mail): "amass Goblins 1, then attach this Equipment to the amassed Army": the Army the amass before it
  // put the counters on (effects.js ctx.amassed)
  if (/^(?:then )?attach this (?:equipment|aura) to the amassed army$/.test(s) && self && a && /\bamass [a-z]+ \d/.test(lc(a.text || ''))) return { form: 'host', wearer: 'self', host: 'amassed', may };
  // "[then] attach this Equipment / it to it / to that creature / to the token / to this creature"
  if ((m = new RegExp('^attach ' + SELF + ' to (it|that creature|the token|that token|him|her|them)$').exec(s))) {
    const it = /^attach it\b/.test(s);
    if (it && !self && m[1] === 'it') return null;
    // Necromancy: "attach this enchantment to it" — the enchantment has just become an Aura (its own enters trigger)
    // (T326 Last Voyage of the _____: "then it becomes an Aura with enchant creature. … attach this Aura to it": the Aura it just became)
    const asAura = !self && (/^attach this enchantment\b/.test(s) || /^attach this aura\b/.test(s) && /\bit becomes an aura with enchant creature\b/.test(lc((a && a.text) || ''))) && !!def && !!def.types && def.types.has('enchantment');
    // (T326, Ratonhnhaké꞉ton: "create a … token. When you do, return target Equipment card …, then attach it to that token": the
    // token this ability made, a return between them; effects.js reads ctx.madeAll)
    const hostToken = it && !self && m[1] === 'that token' && !!a && (a.effects || []).some(x => x && x.op === 'create_token') && (a.effects || []).some(x => x && x.op === 'reanimate');
    return Object.assign({ form: 'host', wearer: it && !self ? 'made' : 'self', host: m[1] === 'that creature' ? 'that' : 'it', may }, asAura ? { asAura: true } : {}, hostToken ? { hostToken: true } : {});
  }
  // e2 (Cass, Hand of Vengeance): "… return any number of Aura cards that were attached to it from your graveyard to the battlefield
  // attached to target creature, then attach any number of Equipment that were attached to it to that creature": the Equipment on the
  // creature as it died (read/trigger_leave.js snapshot equips) that you control, onto the return's target (effects.js lki_equips)
  if (/^(?:then )?attach any number of equipment that were attached to it to that creature$/.test(s) && a && /\battached to target creature, then attach any number of equipment that were attached to it to that creature\b/.test(lc(a.text))) return { form: 'lki_equips' };
  // T326 (Liberated Livestock): "create a … Cat …, a … Bird … and a … Ox token. For each of those tokens, you may put an Aura card
  // from your hand and/or graveyard onto the battlefield attached to it": each token this ability made (ctx.madeAll), one Aura each
  if (/^for each of those tokens, you may put an aura card from your hand and\/or graveyard onto the battlefield attached to it$/.test(s) && a && (a.effects || []).some(x => x && x.op === 'create_token')) return { form: 'aura_each_made' };
  // T326 (Auratouched Mage): "search your library for an Aura card that could enchant it. If this creature is still on the battlefield,
  // put that Aura card onto the battlefield attached to it": the source wears the card found (ctx.last)
  if (/^put that aura card onto the battlefield attached to it$/.test(s) && /\bsearch your library for an aura card that could enchant it\. if this creature is still on the battlefield, put that aura card onto the battlefield attached to it\b/.test(lc(a && a.text))) return { form: 'found_aura' };
  // e2 (Light-Paws, Emperor's Voice): "you may search your library for an Aura card … , put that card onto the battlefield
  // attached to ~, then shuffle": the source wears the card found (found_aura), the library shuffled after
  if (/^put that (?:aura )?card onto the battlefield attached to (?:~|this creature)(, then shuffle)?$/.test(s) && /\bsearch your library for an aura card\b[^.]*, put that (?:aura )?card onto the battlefield attached to\b/.test(lc(a && a.text))) return { form: 'found_aura', shuffle: /, then shuffle$/.test(s) || undefined };
  // "… onto the battlefield attached to this creature / to ~": the card with the ability wears what was put
  if (/(?:^|\b)attached to (?:this creature|~)$/.test(s) && def && !self) return { form: 'self_host', wearer: 'made', may };
  // T326: "Whenever equipped creature deals combat damage, you may put an Aura card from your hand onto the battlefield attached
  // to it" (Holy Avenger): "it" is the creature this Equipment / Aura is attached to (ctx.src.attachedTo, effects.js hostWorn)
  if (/(?:^|\b)attached to it$/.test(s) && def && isWearable(def) && a && /^whenever (?:equipped|enchanted) creature\b/.test(lc(a.text)) && /\bonto the battlefield attached to it\b/.test(lc(a.text))) return { form: 'self_host', wearer: 'made', may, hostWorn: true };
  return null;
}

/** T220: does a return of the ability (any depth: modes, subs) read the rider "attached to <host>" itself? */
function reRider(a, host, def) {
  const rdOf = x => { try { return require('./reanimate').readIn(x, a, def); } catch (_) { return x.rd; } };
  const walk = l => (l || []).some(x => x && ((x.op === 'reanimate' || x.op === 'return_from_gy') && (rdOf(x) || {}).attachedTo === host
    || ['sub', 'then', 'else'].some(k => x[k] && walk([].concat(x[k]))) || (x.modes && Array.isArray(x.modes.options) && x.modes.options.some(o => walk([].concat(o))))));
  return walk(a.effects);
}
function read(e, a, def, clause) {
  if (!e || e.op !== 'attach') return null;
  const nm = lc(def && def.name), short = nm.split(/,| \/\/ /)[0].trim();
  let s = lc(clause != null ? clause : e.text);
  if (!s && a && a.kind === 'static' && /^enchant /i.test(String(a.text || '').trim())) s = lc(a.text);
  // trip3 (Command Performance): "You may put a sticker on a nonland permanent you own" (Unfinity stickers, 123.?): no player here
  // brings a sticker sheet (as no deck brings an Attraction deck, read/attraction.js), so no sticker is put (effects.js 'sticker')
  if (/^(?:you may )?put an? (?:name |art |ability )?sticker on (?:(?:a|target|another) [a-z ,-]+?|it|~|this [a-z]+)\.?$/.test(s.trim())) return { form: 'sticker' };
  if (!s && a && a.rd && a.rd.equip) s = 'equip';
  // c5 (Nyxborn Eidolon): bestow's reminder ("If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It
  // becomes a creature again if it's not attached.") filed as an attach: the keyword's own rules (702.103; Game#castable 'bestow')
  if (/^it'?s an aura spell with enchant creature\. it becomes a creature again if it'?s not attached\.?$/.test(s.trim()) && e.condition && /^if you cast this card for its bestow cost$/i.test(String(e.condition.text || '').trim()) && def && def.keywords && def.keywords.has('bestow')) return { form: 'by', by: 'bestow' };
  // T326: 'Noncreature, non-Equipment artifacts you control are Equipment in addition to their other types and have "Equipped
  // creature gets +1/+0" and equip {1}.' (Dan Lewis): the data's granted equip ability has no words of its own; the static's are these
  if (!s && a && a.kind === 'static' && /^[a-z ,-]+ you control are equipment in addition to their other types and have "[^"]+" and equip \{\d+\}\.?$/.test(lc(a.text).trim())) s = 'equip';
  // e2 (Gift of Doom): "As this Aura is turned face up, you may attach it to a creature." (Game#turnFaceUp runs it as a replacement):
  // a creature chosen, not targeted (303.4f); unattached, the Aura goes to the graveyard (704.5m)
  if (/^you may attach it to a creature\.?$/.test(s) && a && /^as this aura is turned face up, you may attach it to a creature\.?$/i.test(String(a.text || '').trim())) return { form: 'face_up_aura' };
  // e2 (Gemcutter Buccaneer: 'Treasures you control are Equipment … and have "Equipped creature gets +2/+0," equip Pirate {1}, and
  // equip {3}.'): each granted equip line the data split out, with no words on its attach (its qualifier the grant's own words)
  if (!s && a && a.kind === 'static' && (a.effects || []).some(x => x && x.op === 'grant_ability' && (x.sub || []).includes(e) && /^equip(?: [a-z]+)? \{\d+\}$/i.test(String(x.text || '').trim()))) s = 'equip';
  // e2 (Syr Gwyn, Hero of Ashvale): "Equipment you control have equip Knight {0}.": the granted equip ability (its qualifier the
  // granted line's own: read/keyword.js equipQualOf)
  if (!s && a && a.kind === 'static' && /^equipment you control have equip(?: [a-z]+)? \{\d+\}\.?$/.test(lc(a.text).trim())) s = 'equip';
  // T326 day D (Galea, Kindler of Hope: '… it gains "When this Equipment enters, attach it to target creature you control."'): the
  // effect under the static's grant is the quoted ability's; with "attach" only inside the quotes, its words past the trigger head
  { const q = /"([^"]*)"/.exec(s); if (q && /\battach\b/.test(q[1]) && !/\battach\b/.test(s.replace(/"[^"]*"/g, ' '))) { let w2 = q[1].replace(/\.$/, ''); const h = /^when(?:ever)? [^,]+, (.+)$/.exec(w2); if (h) w2 = h[1]; s = w2; } }
  // (the same trigger's own words, the granted rec Game#_entered built from them: past the head)
  if (!s && a && /^when this [a-z]+ enters, attach (?:it|this [a-z]+) to [^.]+\.?$/.test(lc(a.text).trim())) s = lc(a.text).trim();
  if (/^when this [a-z]+ enters, attach (?:it|this [a-z]+) to /.test(s)) s = s.replace(/^when this [a-z]+ enters, /, '').replace(/\.$/, '');
  if (nm) s = s.split(nm).join('~'); if (short && short.length > 3) s = s.split(short).join('~');
  const key = s + '|' + ((def && def.name) || '') + '|' + ((a && a.kind) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  if (e.rdBy === 'sacrifice_forced') { e.rd = { key, form: 'by', by: e.rdBy }; return e.rd; }   // T326 (Nettlevine Blight: read/sacrifice_forced.js 'self_move_grantor' attaches)
  let rd = null;
  // the keyword lines whose own trigger makes a carrier and attaches the card to it (Job select's Hero, living weapon's Germ)
  const kwl = lc(a && a.text).replace(/\([^)]*\)/g, '').trim();
  if (KW_IT.has(kwl)) rd = { form: 'host', wearer: 'self', host: 'it', may: false, kw: kwl };
  // P40b: the "attached to …" half of "create a Monster Role token attached to …", split off by the data: the Role is made
  // attached by create_token (roles.js, rd.role of read/create_token.js); this effect does nothing of its own
  if (!rd && /\brole token attached to\b/.test(lc(a && a.text)) && (!s || /^attached to\b|\brole token attached to\b/.test(s))) rd = { form: 'role', may: false };
  // e2 (Curse of Misfortunes): the Curse the search puts onto the battlefield enchants that player (read/search_library.js auraOn)
  if (!rd && /^put it onto the battlefield attached to that player(?:, then shuffle)?\.?$/.test(s) && /\bsearch your library for a curse card that doesn'?t have the same name as a curse attached to enchanted player, put it onto the battlefield attached to that player\b/.test(lc(a && a.text))) { rd = { form: 'by', by: 'search_library', may: false }; if (!e.rdBy) Object.defineProperty(e, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
  // T3 (Necrotic Plague): the return's own "attached to that creature" (read/reanimate.js chooser 'evtCtl')
  if (!rd && /^return this card from its owner'?s graveyard to the battlefield attached to that creature\.?$/.test(s) && /^when enchanted creature dies, its controller chooses target creature one of their opponents controls\. return this card from its owner'?s graveyard to the battlefield attached to that creature\.?$/.test(lc(a && a.text).trim())) { rd = { form: 'by', by: 'return_from_gy', may: false }; if (!e.rdBy) Object.defineProperty(e, 'rdBy', { value: 'return_from_gy', configurable: true, writable: true, enumerable: false }); }
  // trip3 (Radiant Grace): the return's own "… transformed under your control attached to target opponent" (read/reanimate.js attachOpp)
  if (!rd && /^return this card to the battlefield transformed under your control attached to target opponent\.?$/.test(s) && /^when enchanted creature dies, return this card to the battlefield transformed under your control attached to target opponent\.?$/.test(lc(a && a.text).trim())) { rd = { form: 'by', by: 'return_from_gy', may: false }; if (!e.rdBy) Object.defineProperty(e, 'rdBy', { value: 'return_from_gy', enumerable: false }); }
  // e2 (Sovereigns of Lost Alara): the Aura the search puts onto the battlefield enchants the trigger's creature (read/search_library.js auraOn 'evt')
  if (!rd && /^attached to that creature, then shuffle\.?$/.test(s) && /\bsearch your library for an aura card that could enchant that creature, put it onto the battlefield attached to that creature, then shuffle\b/.test(lc(a && a.text))) { rd = { form: 'by', by: 'search_library', may: false }; if (!e.rdBy) Object.defineProperty(e, 'rdBy', { value: 'search_library', enumerable: false }); }
  // T326 batch E (Bitterheart Witch): "search your library for a Curse card, put it onto the battlefield attached to target
  // player": the Curse the search puts onto the battlefield enchants that target player (read/search_library.js auraOn 'target')
  // c5c34c (Accursed Witch): "When this creature dies, return it to the battlefield transformed under your control attached to target
  // opponent.": the target opponent only (chosen as the trigger goes on the stack); the transform_flip return puts the Curse back
  // face enchanting that player (effects.js transform_flip 'return', ctx.tpPick), or nothing if that player is no longer legal (608.2b)
  if (!rd && /^attached to target opponent\.?$/.test(s) && e.target && e.target.who === 'target_opponent' && /^when this creature dies, return it to the battlefield transformed under your control attached to target opponent\.?$/.test(lc(a && a.text).trim())) { rd = { form: 'by', by: 'transform_flip', may: false, tp: true }; }
  if (!rd && /^attached to target player\.?$/.test(s) && e.target && /^target_(?:player|opponent)$/.test(e.target.who || '') && /\bsearch your library for an? curse card, put it onto the battlefield attached to target player\b/.test(lc(a && a.text))) { rd = { form: 'by', by: 'search_library', may: false, tp: true }; }   // (no rdBy: announce skips rdBy effects, and the player is chosen there)
  // e3 (Aura Graft): "Gain control of target Aura that's attached to a permanent. Attach it to another permanent it can enchant.": the
  // Aura the step before took, moved to another permanent its enchant line allows (chosen, not targeted; effects.js reattach_other)
  if (!rd && /^attach it to another permanent it can enchant\.?$/.test(s) && /\bgain control of target aura\b/.test(lc(a && a.text))) rd = { form: 'reattach_other', may: false };
  // e3e415 (Glamer Spinners): "attach all Auras enchanting target permanent to another permanent with the same controller": every Aura
  // on the target moves onto one other permanent its controller controls, each that can legally enchant it (701.3b; effects.js move_auras)
  if (!rd && /^attach all auras enchanting target permanent to another permanent with the same controller\.?$/.test(s)) rd = { form: 'move_auras', may: false };
  if (!rd && s) rd = readWords(s, def, a);
  if (!rd && !s && e.target && e.target.object && e.target.n_targets && a && /^equip\b/i.test(String(a.text || '').trim())) rd = { form: 'equip', may: false };
  if (!rd && !s && e.target && e.target.object && e.target.n_targets && a && a.kind === 'activated' && /^fortify (?:\{[^}]+\})+$/i.test(String(a.text || '').replace(/\s*\([^)]*\)/g, '').trim())) rd = { form: 'fortify', may: false };   // T326 (Darksteel Garrison)
  rd = rd || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

/** The attach effects of one ability, each read from its clause. */
function readAbility(a, def) {
  if (!a) return;
  const m = assign(a, 'attach', VERB);
  for (const e of require('./clauses').listOf(a.effects, [])) if (e.op === 'attach') { const c = m.get(e); read(e, a, def, c ? (c.own && VERB.test(c.own) ? c.own : c.clause) : null); }
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) readAbility(rec && (rec.a || rec), def);
  return def;
}

/** The reading of an effect at run time (an engine-built effect, or one the data copied, is read on the spot). */
function of(e, ctx) {
  if (e.rd && e.rd.key != null) return e.rd;
  const a = ctx && ctx.rec && ctx.rec.a, def = ctx && ctx.src && ctx.src.def;
  if (ctx && ctx.equipText) { const rd = { form: 'equip', may: false, key: 'equip' }; return rd; }
  return read(e, a || (ctx && ctx.abilityText ? { text: ctx.abilityText } : null), def, null) || { unread: '(no reading)' };
}

/**
 * The card's own rules about being attached to (read once, def.rdAttach): "~ can't be equipped" (noEquip); "Enchanted
 * <permanent> … can't be enchanted by other Auras" (shield: the host this Aura is on takes no other Aura).
 */
function rules(def) {
  if (!def) return {};
  if (def.rdAttach) return def.rdAttach;
  const nm = lc(def.name), short = nm.split(/,| \/\/ /)[0].trim();
  const lines = String(def.text || '').replace(/\([^)]*\)/g, '').split(/\n/).map(l => { let t = lc(l); if (nm) t = t.split(nm).join('~'); if (short && short.length > 3) t = t.split(short).join('~'); return t; });
  const r = {
    noEquip: lines.some(t => /^(?:~|this creature) can't be equipped\b/.test(t)),
    shield: !!def.isAura && lines.some(t => /^enchanted [a-z]+ [^.]*?\bcan't be enchanted by other auras\b/.test(t)),
  };
  Object.defineProperty(def, 'rdAttach', { value: r, enumerable: false, writable: true, configurable: true });
  return r;
}
/** May Equipment be attached to `host` (its own "can't be equipped")? */
const cantEquip = host => !!(host && host.def && rules(host.def).noEquip);
// T215: "This Equipment / <Name> can be attached only to a creature with power N or greater / toughness N or greater / a
// legendary creature" (O-Naginata, Gate Smasher, Konda's Banner; 301.5c): { powerMin | toughnessMin | legendary }, or null.
// Equip's target (read/keyword.js equipQualOf / equipFits), any attach (effects.js attach) and 704.5n (Game#sba) honour it.
const ATTACH_ONLY = /^(?:this equipment|~) can be attached only to (?:a creature with (power|toughness) (\d+) or greater|a (legendary) creature)\.?$/;
function attachOnlyLine(line, def) {
  const nm = def && def.name ? String(def.name).split(' // ')[0].toLowerCase() : null;
  let t = String(line || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').trim(); if (nm && t.indexOf(nm + ' ') === 0) t = '~' + t.slice(nm.length);
  const m = ATTACH_ONLY.exec(t); if (!m) return null;
  return m[3] ? { legendary: true } : m[1] === 'power' ? { powerMin: +m[2] } : { toughnessMin: +m[2] };
}
function attachOnly(def) {
  if (!def) return null; if ('_attachOnly' in def) return def._attachOnly;
  let out = null; for (const l of String(def.faceText || def.text || '').split('\n')) { const r = attachOnlyLine(l, def); if (r) out = Object.assign(out || {}, r); }
  Object.defineProperty(def, '_attachOnly', { value: out, writable: true, configurable: true, enumerable: false }); return out;
}
/** May Equipment `w` (attachOnly) be attached to creature `o` of seat `g`? */
function attachOnlyOk(g, w, o) { const r = w && attachOnly(w.def); return !r || aoFits(g, r, o); }
function aoFits(g, r, o) {
  if (r.legendary && !(o.def.supertypes && o.def.supertypes.has('legendary'))) return false;
  if (r.powerMin != null || r.toughnessMin != null) { const c = (o.home || g).chars(o); if (r.powerMin != null && !(c.power >= r.powerMin)) return false; if (r.toughnessMin != null && !(c.toughness >= r.toughnessMin)) return false; }
  return true;
}
/** May Aura `aura` enchant `host` (another Aura on it says "can't be enchanted by other Auras")? */
function cantEnchant(g, aura, host) {
  if (!host || !g) return false;
  if (host.def && host.def.noEnchant) return true;   // T326 (a Tetravite token: cards.js tokenDef def.noEnchant)
  const all = (g.bf || []).concat(g.foreignBf ? g.foreignBf() : []);
  return all.some(x => x !== aura && x.attachedTo === host && x.zone === 'battlefield' && x.def && x.def.isAura && rules(x.def).shield && !(aura && aura.def && aura.def.name === x.def.name && aura === x));
}

module.exports = { read, parse, readWords, readAbility, of, rules, cantEquip, cantEnchant, attachOnly, attachOnlyLine, attachOnlyOk, aoFits };
