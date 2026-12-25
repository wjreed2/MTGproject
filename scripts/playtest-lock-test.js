#!/usr/bin/env node
'use strict';
// Tests for the card lock's comparison and part list (scripts/playtest-card-lock.js) and the reading check's rules
// (scripts/playtest-reading-check.js). No database: synthetic card data only.
const L = require('./playtest-card-lock');
const R = require('./playtest-reading-check');
let passed = 0, failed = 0;
const check = (name, ok, info) => { if (ok) passed++; else { failed++; console.log('FAIL ' + name + (info ? ' ' + JSON.stringify(info) : '')); } };

console.log('card lock');
{
  const base = { a: { hash: 'h1', problems: { Bad: ['x'] } }, b: { hash: 'h2', problems: {} }, c: { hash: 'old', problems: {} } };
  const now = { a: { hash: 'h1', problems: {} }, b: { hash: 'h2', problems: { Good: ['y'] } }, c: { hash: 'new', problems: { Any: ['z'] } }, d: { hash: 'h4', problems: { New: ['q'] } } };
  const r = L.compare(base, now);
  check('a clean card that gains a problem is a regression', r.reg.length === 1 && r.reg[0].card === 'Good' && r.reg[0].deck === 'b', r.reg);
  check('a problem card that is clean now is an improvement', r.imp.length === 1 && r.imp[0].card === 'Bad', r.imp);
  check('a deck whose list changed is not compared', r.changed.length === 1 && r.changed[0] === 'c' && !r.reg.some(x => x.deck === 'c'), r);
  check('a deck not in the baseline is not a regression', !r.reg.some(x => x.deck === 'd'));
  const def = { name: 'T', text: 'Flying', keywords: new Map([['Flying', null]]), abilities: [
    { kind: 'triggered', trigger: { event: 'etb' }, effects: [{ op: 'modal', modes: { choose: 1, options: [[{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }], [{ op: 'branch', sub: [{ op: 'pump' }] }]] } }] },
    { kind: 'activated', text: '{T}: This creature deals 1 damage to any target.', effects: [{ op: 'damage', n: { kind: 'fixed', value: 1 }, target: { who: 'any', n_targets: 1 }, text: 'This creature deals 1 damage to any target.' }] }, { kind: 'static', text: 'This creature has flying.', effects: [{ op: 'grant_keyword', keyword: 'flying', target: { who: 'you', object: { or_self: true } }, duration: 'permanent' }] }, { kind: 'replacement', effects: [] }, { kind: 'static', effects: [] }],
    restrictions: [{ kind: 'enters_tapped', text: 'This creature enters tapped.' }], additional: [{}] };
  const ps = [...L.partsOf(def)].sort().join(',');
  check('a card\'s parts: every effect type at any depth, its triggers, activation, keywords, replacements, restrictions, costs, words-only abilities', ps === 'activated,branch,cost:additional,damage,draw,grant_keyword,keyword:flying,modal,pump,replacement,restriction:enters_tapped,trigger:etb,words:cost:additional,words:modal,words:static', ps);
  // D1: a gap the engine records only in play (filter.condition null on an activation condition or an effect's condition) is a part
  { const act = (text, cond) => ({ name: 'A', types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'activated', text, cost: { mana: '{1}' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.', condition: cond }] }] });
    const ug = d => L.useGaps(d).map(u => u.part + ' ' + u.reason).join(' | ');
    check('D1: an activation condition nothing reads is words:condition', ug(act('{1}: Draw a card. Activate only if three or more artifact cards are above this card.')) === 'words:condition activation condition not read: Activate only if three or more artifact cards are above this card', ug(act('{1}: Draw a card. Activate only if three or more artifact cards are above this card.')));
    check('D1: …and keeps the card from verified', L.partsOf(act('{1}: Draw a card. Activate only if three or more artifact cards are above this card.')).has('words:condition'));
    check('D1: a read activation condition is no gap', ug(act('{1}: Draw a card. Activate only if you have no cards in hand.')) === '');
    check('D1: an effect condition nothing reads is words:condition', ug(act('{1}: Draw a card.', { text: 'When target creature other than this creature dies this turn' })) === 'words:condition condition: When target creature other than this creature dies this turn');
    check('D1: a read effect condition is no gap', ug(act('{1}: Draw a card.', { text: 'If you control an artifact' })) === '' && !L.partsOf(act('{1}: Draw a card.', { text: 'If you control an artifact' })).has('words:condition'));
    // T326: converge's "if its mana value is less than or equal to the number of colors of mana spent to cast this spell" is the
    // spell's own (its payment and its target, never on a probe table): no gap on a sorcery's effect; on an activated ability, a gap
    const CONV = { text: 'if its mana value is less than or equal to the number of colors of mana spent to cast this spell' };
    const sorc = { name: 'S', types: new Set(['sorcery']), isPermanent: false, keywords: new Map(), abilities: [{ kind: 'static', text: 'Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.', effects: [{ op: 'exile', target: { who: 'any', object: { types: ['permanent'], text: 'nonland permanent' }, n_targets: 1 }, condition: CONV, text: 'Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.' }] }] };
    check('D1 (T326): converge\'s colours-spent comparison on a sorcery\'s own effect is no gap (Prismatic Ending)', !L.useGaps(sorc).some(u => u.part === 'words:condition'), L.useGaps(sorc));
    check('D1 (T326): …on an activated ability it is still words:condition', ug(act('{1}: Draw a card.', CONV)).startsWith('words:condition condition: if its mana value'), ug(act('{1}: Draw a card.', CONV))); }
  // D1b: a trigger's own "if" (Game#trigCond) and a static's filter words (filter.subWord) no reader reads are words:condition / words:filter
  { const trg = (cond, event) => { const a = { kind: 'triggered', text: 'Whenever another creature you control enters, ' + (cond ? cond + ', ' : '') + 'draw a card.', trigger: { event: event || 'etb', subject: { types: ['creature'], controller: 'you', other: true }, condition: cond ? { text: cond } : null }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'draw a card' }] }; return { name: 'P', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [a], triggers: [{ a, idx: 0 }], statics: [] }; };
    check('D1b: a trigger condition nothing reads is words:condition', L.partsOf(trg('if one or more creatures you control fight')).has('words:condition'), L.useGaps(trg('if one or more creatures you control fight')));
    check('D1b: "if it targets one or more other permanents you control" is read (Orvar, T326)', !L.partsOf(trg('if it targets one or more other permanents you control')).has('words:condition'), L.useGaps(trg('if it targets one or more other permanents you control')));   // (T228: "if an assassin crewed it this turn" is read since Adrestia: row below)
    check('D1b: "if an assassin crewed it this turn" is read (Adrestia, T228)', !L.partsOf(trg('if an assassin crewed it this turn')).has('words:condition'), L.useGaps(trg('if an assassin crewed it this turn')));   // (P33d read "if it wasn't cast"; "if it shares a card type with the exiled card" read since Cemetery Protector, 39 11 Dec)
    check('D1b: "if it shares a card type with the exiled card" is read (Cemetery Protector)', !L.partsOf(trg('if it shares a card type with the exiled card')).has('words:condition'), L.useGaps(trg('if it shares a card type with the exiled card')));
    check('D1b: a read trigger condition is no gap', !L.partsOf(trg('if you control an artifact')).has('words:condition') && !L.partsOf(trg(null)).has('words:condition'), L.useGaps(trg('if you control an artifact')));
    check('D1b: a Saga chapter is not asked (Game#_lore runs it)', !L.useGaps(trg('chapter I', 'saga_chapter')).length);
    const st = (text, name) => { const a = { kind: 'static', text: 'Creatures you control ' + text + ' get +1/+1.', applies_to: { types: ['creature'], controller: 'you', all: true, text }, effects: [{ op: 'pump', pump: { p: 1, t: 1 }, duration: 'while_condition' }] }; return { name: name || 'W', isPermanent: true, types: new Set(['enchantment']), keywords: new Map(), abilities: [a], triggers: [], statics: [{ a, idx: 0 }] }; };
    check('D1b: a static filter whose words name no subtype is words:filter', L.partsOf(st('that share a creature type with the exiled card')).has('words:filter'), L.useGaps(st('that share a creature type with the exiled card')));   // ('that are Zombies and/or tokens' is read since On Wings of Gold, 38 11 Dec)
    check('D1b: "that are Zombies and/or tokens" is read (On Wings of Gold)', !L.partsOf(st('that are Zombies and/or tokens')).has('words:filter'), L.useGaps(st('that are Zombies and/or tokens')));
    check('D1b: a read static filter is no gap', !L.partsOf(st('Zombies')).has('words:filter') && !L.partsOf(st('with flying')).has('words:filter'), L.useGaps(st('with flying')));
    // T4: a layer effect's own condition filter.condition cannot answer (Clamavus 'for each +1/+1 counter on it' filed as a
    // condition): Game#_chars records it and applies nothing, so words:condition; a read one, and a level band, are not
    const sc = c => { const d = st('Zombies'); d.statics[0].a.effects[0].condition = { text: c }; return d; };
    const scg = c => L.useGaps(sc(c)).filter(u => /static condition/.test(u.reason)).map(u => u.reason).join(' | ');
    check('T4: a static condition nothing reads is words:condition', scg('for each +1/+1 counter on it') === 'static condition not read: for each +1/+1 counter on it' && L.partsOf(sc('for each +1/+1 counter on it')).has('words:condition'), scg('for each +1/+1 counter on it'));
    check('T4: …a read one (as long as you control an artifact) and a level band (LEVEL 2-6) are not', scg('as long as you control an artifact') === '' && scg('LEVEL 2-6') === '', [scg('as long as you control an artifact'), scg('LEVEL 2-6')]); }
  // D9 (DET3): an amount filter.quantity cannot work out at use is words:quantity at load; a counted one is not
  { const ug = d => L.useGaps(d).filter(u => u.part === 'words:quantity').map(u => u.reason).join(' | ');
    const dr = f => ({ name: 'Q', isPermanent: false, types: new Set(['sorcery']), keywords: new Map(), abilities: [{ kind: 'static', text: 'Draw a card ' + f + '.', effects: [{ op: 'draw', n: { kind: 'variable', formula: f }, target: { who: 'you' }, text: 'Draw a card ' + f + '.' }] }] });
    // (T274: "for each graveyard with seven or more cards in it" is counted now (filter.js amount274 bigGy); the unread example is another wording)
    // (t326: "for each mana from a Treasure that was spent to cast this spell" is counted now (read/amount.js treasureSpent, Spoils of the
    // Hunt, proven by scripts/sim-part-t326-test.js); the unread example is another wording)
    check('D9: a draw amount nothing counts is words:quantity', ug(dr('for each mana from a Treasure spent to activate abilities this turn')) === 'draw amount: for each mana from a Treasure spent to activate abilities this turn' && L.partsOf(dr('for each mana from a Treasure spent to activate abilities this turn')).has('words:quantity'), ug(dr('for each mana from a Treasure spent to activate abilities this turn')));
    check('D9: …the dungeons-completed count is read (T279, Ellywick Tumblestrum\'s emblem)', ug(dr('for each differently named dungeon you\'ve completed')) === '' && !L.partsOf(dr('for each differently named dungeon you\'ve completed')).has('words:quantity'), ug(dr('for each differently named dungeon you\'ve completed')));
    check('D9: …the graveyards-with-seven count is read (T274, The Master of Lake-town)', ug(dr('for each graveyard with seven or more cards in it')) === '' && !L.partsOf(dr('for each graveyard with seven or more cards in it')).has('words:quantity'), ug(dr('for each graveyard with seven or more cards in it')));
    check('D9: a counted draw amount is not', ug(dr('for each creature you control')) === '' && ug(dr('equal to the number of cards in your hand')) === '');
    const tk = w => ({ name: 'N', isPermanent: true, types: new Set(['planeswalker']), keywords: new Map(), abilities: [{ kind: 'activated', cost: { other: '+1' }, text: '+1: Create an X/X green Horror creature token, where X is ' + w + '.', effects: [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Horror', types: 'creature', pt: 'X/X', colors: ['G'] }, text: 'Create an X/X green Horror creature token, where X is ' + w + '.' }] }] });
    // (T326: Mask of the Schemer's "the amount of damage it dealt to that player" is the combat-damage event's amount now, read/amount.js
    // carry, proven by scripts/sim-part-t326-test.js; the unread example is another wording)
    check('D9: an X/X token whose X nothing counts is words:quantity (T6: Quartzwood Crasher\'s "those creatures dealt" is read now)', /^token X\/X: X not read: for each mana from a treasure spent to activate abilities this turn$/i.test(ug(tk('for each mana from a Treasure spent to activate abilities this turn'))), ug(tk('for each mana from a Treasure spent to activate abilities this turn')));
    check('T6: Quartzwood Crasher\'s X, the damage those creatures dealt to that player, is the event\'s own amount (read)', ug(tk('the amount of damage those creatures dealt to that player')) === '', ug(tk('the amount of damage those creatures dealt to that player')));
    check("D9: …a named planeswalker's loyalty is counted (T6: Nissa, Ascended Animist)", ug(tk("nissa's loyalty")) === '', ug(tk("nissa's loyalty")));
    check('D9: …a counted X is not', ug(tk('the number of creatures you control')) === '');
    const cr = text => ({ name: 'C', isPermanent: true, types: new Set(['artifact', 'creature']), keywords: new Map(), abilities: [{ kind: 'static', text: 'This spell costs {1} less to cast for each creature in your party.', effects: [{ op: 'cost_reduction', n: { kind: 'count', of: { controller: 'you', sub: ['Cleric', 'Rogue', 'Warrior', 'Wizard'], text } }, text: 'This spell costs {1} less to cast for each creature in your party.' }] }] });
    check('D9: a cost reduction count whose filter words name no subtype is words:quantity', /^filter: party/.test(ug(cr('party — up to one each of the chosen types'))), ug(cr('party — up to one each of the chosen types')));
    check('D9: …the printed party wording is read (trip3: Sea Gate Colossus, read/amount.js)', ug(cr('party — up to one each of Cleric, Rogue, Warrior, and Wizard')) === '', ug(cr('party — up to one each of Cleric, Rogue, Warrior, and Wizard')));
    // P35c: the filter-word check is only for counts of objects: a count the amount reader reads as another family (the players
    // the step before found unable, card types among, counters on it) is no filter (Aclazotz, Emrakul the Promised End, Insight Engine)
    const dc = text => ({ name: 'Q', isPermanent: false, types: new Set(['sorcery']), keywords: new Map(), abilities: [{ kind: 'static', text: 'Draw a card for each.', effects: [{ op: 'draw', n: { kind: 'count', of: { text } }, target: { who: 'you' }, text: 'Draw a card for each.' }] }] });
    check("D9 (P35c): 'each opponent who can't discard a card' / 'card type among cards in your graveyard' are not filter words", ug(dc("each opponent who can't discard a card")) === '' && ug(dc('card type among cards in your graveyard')) === '', ug(dc("each opponent who can't discard a card")) + ' / ' + ug(dc('card type among cards in your graveyard'))); }
  // D1c (DET3): a condition read false on an empty table but null with permanents on it (Sceptre of Eternal Glory)
  { const sc = t => ({ name: 'Sc', isPermanent: true, types: new Set(['artifact']), keywords: new Map(), abilities: [{ kind: 'mana', cost: { tap: true }, text: '{T}: Add three mana of any one color. ' + t, effects: [{ op: 'add_mana', mana: 'any one color', n: { kind: 'fixed', value: 3 }, condition: { text: t } }] }] });
    check('D1c: a mana condition null on a populated table is words:condition', L.partsOf(sc("Activate only if kitsa's power is 3 or greater.")).has('words:condition'), L.useGaps(sc("Activate only if kitsa's power is 3 or greater.")));   // (another card's name: read, null in play)
    check('D1c: Sceptre of Eternal Glory\'s condition, read by P33d, is no gap', !L.partsOf(sc('Activate only if you control three or more lands with the same name.')).has('words:condition'), L.useGaps(sc('Activate only if you control three or more lands with the same name.')));
    check('D1c: …a read one is not', !L.partsOf(sc('Activate only if you control three or more lands.')).has('words:condition')); }
  // D10 (DET3): mana abilities Game#sources drops: net zero (Cascading Cataracts) and a no-{T} one beside a {T} one (Skull of Ramos)
  { const ma = (text, cost, mana, n) => ({ kind: 'mana', text, cost, effects: [{ op: 'add_mana', mana, n: n == null ? undefined : { kind: 'fixed', value: n } }] });
    const src = abs => ({ name: 'M', isPermanent: true, types: new Set(['artifact']), keywords: new Map(), abilities: abs });
    const mg = d => L.useGaps(d).filter(u => u.part === 'words:add_mana').length;
    // (P9c) a net-zero filter is now offered by Game#sources as an alternative (`filter`): not a gap; one that makes less than it costs is
    check('D10: "{5}, {T}: Add five mana in any combination of colors" is offered now (P9c), not words:add_mana', mg(src([ma('{T}: Add {C}.', { tap: true }, 'C'), ma('{5}, {T}: Add five mana in any combination of colors.', { mana: '{5}', tap: true }, null, 5)])) === 0);
    // (T235) Game#sources now plays a lossy filter whose cost is mana with {T}, {Q} or nothing else (rows: sim-part-t235-test.js); with any other cost it still is a gap
    check('D10: "{2}: Add one mana of any color" (makes less than it costs, mana only) is offered now (T235), not words:add_mana', mg(src([ma('{2}: Add one mana of any color.', { mana: '{2}' }, 'any', 1)])) === 0 && mg(src([ma('{2}, {T}: Add one mana of any color.', { mana: '{2}', tap: true }, 'any', 1)])) === 0);
    check('D10: "{2}, Discard a card: Add one mana of any color" (lossy, another cost) is still words:add_mana', L.partsOf(src([ma('{2}, Discard a card: Add one mana of any color.', { mana: '{2}', discard: 1 }, 'any', 1)])).has('words:add_mana'));
    check('D10: a Signet ({1}, {T}: Add {U}{R}) nets one and is not', mg(src([ma('{1}, {T}: Add {U}{R}.', { mana: '{1}', tap: true }, '{U}{R}')])) === 0);
    check('D10 (T157): "Sacrifice this artifact: Add {B}" beside "{T}: Add {B}" is its own source now (Skull of Ramos: tap and sacrifice in one payment, sim-part-t157-test.js), not words:add_mana', mg(src([ma('{T}: Add {B}.', { tap: true }, '{B}'), ma('Sacrifice this artifact: Add {B}.', { tap: false, sacrifice: { or_self: true } }, '{B}')])) === 0);
    check('D10: …a no-{T} sacrifice that makes more than plain mana ("Sacrifice this artifact: Add one mana of any color. Draw a card.") beside a {T} one is still words:add_mana', mg(src([ma('{T}: Add {B}.', { tap: true }, '{B}'), Object.assign(ma('Sacrifice this artifact: Add one mana of any color. Draw a card.', { tap: false, sacrifice: { or_self: true } }, 'any', 1), { effects: [{ op: 'add_mana', mana: 'any', n: { kind: 'fixed', value: 1 } }, { op: 'draw' }] })])) >= 1);
    check('D10: …and a no-{T} one with a mana cost ("{1}: Add {B}") beside a {T} one is still words:add_mana', mg(src([ma('{T}: Add {B}.', { tap: true }, '{B}'), ma('{1}, Sacrifice this artifact: Add {B}{B}.', { mana: '{1}', sacrifice: { or_self: true } }, '{B}{B}')])) >= 1);
    check('D10: …a lone sacrifice ability (Lotus Petal) is not', mg(src([ma('{T}, Sacrifice this artifact: Add one mana of any color.', { tap: true, sacrifice: { or_self: true } }, 'any', 1)])) === 0 && mg(src([ma('Sacrifice this artifact: Add {B}.', { sacrifice: { or_self: true } }, '{B}')])) === 0);
    // D10b (DET4): a rider Game#sources passes over (The Great Henge) and a {T} ability another {T} one always beats (Interplanar Beacon)
    const rider = (op, extra) => src([Object.assign(ma('{T}: Add {G}{G}. You gain 2 life.', { tap: true }, '{G}{G}'), { effects: [{ op: 'add_mana', mana: '{G}{G}' }, Object.assign({ op }, extra || {})] })]);
    // (P9c) Game#sources runs a rider read/add_mana.js reads (rm.riders): The Great Henge's life is played now; one it does not read is still a gap
    check('D10b: "{T}: Add {G}{G}. You gain 2 life." is played now (P9c), not words:add_mana (The Great Henge)', !L.useGaps(rider('gain_life', { n: { kind: 'fixed', value: 2 }, target: { who: 'you' } })).length, L.useGaps(rider('gain_life')));
    check('D10b: …a rider it does not read ("Roll a d20.") is words:add_mana', L.useGaps(rider('roll_die', { n: { kind: 'fixed', value: 1 } })).some(u => u.part === 'words:add_mana' && /passes over \(roll_die\)/.test(u.reason)));
    check('D10b: …a painland\'s damage rider is not', !L.useGaps(rider('damage', { n: { kind: 'fixed', value: 1 }, target: { who: 'you' } })).length);
    check('D10b: "{1}, {T}: Add two mana of different colors" beside "{T}: Add {C}" is offered as an alternative now (P9c: Interplanar Beacon)', !L.useGaps(src([ma('{T}: Add {C}.', { tap: true }, '{C}'), ma('{1}, {T}: Add two mana of different colors.', { mana: '{1}', tap: true }, 'two mana of different colors')])).some(u => /never picks/.test(u.reason)));
    check('D10b: "{T}, Pay 1 life: Add {G}" beside "{T}: Add {C}" is offered as an alternative now (P9c: Hashep Oasis)', !L.useGaps(src([ma('{T}: Add {C}.', { tap: true }, '{C}'), ma('{T}, Pay 1 life: Add {G}.', { tap: true, life: 1 }, '{G}')])).some(u => /never picks/.test(u.reason)));
    check('D10b: …two plain one-mana {T} abilities (merged into one choice) are not', !L.useGaps(src([ma('{T}: Add {C}.', { tap: true }, '{C}'), ma('{T}: Add {G}.', { tap: true }, '{G}')])).length);
    check('D10b: …beside a {T} ability that nets more ("{1}, {T}: Add {U}{R}{G}"), the plain "{T}: Add {C}" is an alternative now (P9c)', !L.useGaps(src([ma('{T}: Add {C}.', { tap: true }, '{C}'), ma('{1}, {T}: Add {U}{R}{G}.', { mana: '{1}', tap: true }, '{U}{R}{G}')])).some(u => /never picks/.test(u.reason))); }
  // D14 (DET4): a trigger whose "if this card is in your graveyard" cards.js did not mark rec.gy (Master of Death) -> words:trigger:<event>
  { const md = gy => { const a = { kind: 'triggered', text: 'At the beginning of your upkeep, if this card is in your graveyard, you may pay 1 life. If you do, return it to your hand.', trigger: { event: 'upkeep', controller_scope: 'you', condition: { text: 'if this card is in your graveyard' } }, effects: [{ op: 'return_from_gy', zone_from: 'graveyard', zone_to: 'hand', target: { who: 'you' } }] }; return { name: 'Md', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [a], triggers: [{ a, idx: 0, gy: gy || undefined }], statics: [] }; };
    check('D14: "if this card is in your graveyard" on an unmarked trigger is words:trigger:upkeep (Master of Death)', L.useGaps(md()).some(u => u.part === 'words:trigger:upkeep' && /graveyard trigger never fires/.test(u.reason)), L.useGaps(md()));
    check('D14: …a trigger cards.js marked rec.gy is not', !L.useGaps(md(true)).some(u => /graveyard trigger/.test(u.reason))); }
  // D15 (DET5): an amount whose reader throws on the records the step before writes (Hellhole Rats) -> words:<op> 'throws'
  { const hr = first => ({ name: 'Hr', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'triggered', text: 'x', trigger: { event: 'etb' }, effects: [first, { op: 'damage', n: { kind: 'variable', formula: "that card's mana value" }, target: { who: 'target_player' } }] }], triggers: [], statics: [] });
    const tg = d => L.useGaps(d).filter(u => /^throws/.test(u.reason));
    // (FIX5 fixed filter.js's reading of ctx.discarded: the catalogue has no amount left that throws; the shape is checked clean)
    check('D15: "deals damage equal to that card\'s mana value" after a discard no longer throws (Hellhole Rats, FIX5)', !tg(hr({ op: 'discard', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player', n_targets: 1 } })).length, L.useGaps(hr({ op: 'discard', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player' } })));
    check('D15: …the same amount after a draw (no ctx.discarded) is not', !tg(hr({ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } })).length); }
  // D1e (DET5): a spell's effects (kind 'static' on a non-permanent) and "unless" conditions effects.js run asks F.condition
  { const sp = cond => ({ name: 'Sp', isPermanent: false, types: new Set(['instant']), keywords: new Map(), abilities: [{ kind: 'static', text: 'x', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, condition: { text: cond } }] }] });
    const cg = d => L.useGaps(d).filter(u => u.part === 'words:condition').map(u => u.reason);
    check('D1e: a spell\'s effect condition nothing reads is words:condition (The Last Agni Kai)', cg(sp('When target creature other than this creature dies this turn')).length === 1, cg(sp('When target creature other than this creature dies this turn')));
    check('D1e: …a read one is not', !cg(sp('If you control an artifact')).length);
    const et = cond => ({ name: 'Cb', isPermanent: true, types: new Set(['land']), keywords: new Map(), abilities: [{ kind: 'triggered', text: 'x', trigger: { event: 'etb' }, effects: [{ op: 'sacrifice_forced', target: { who: 'you', object: { or_self: true } }, condition: { text: cond } }] }], triggers: [], statics: [] });
    check('D1e: an "unless" nothing reads ("unless you exile two cards from your graveyard") is words:condition', cg(et('unless you exile two cards from your graveyard')).length === 1, cg(et('unless you exile two cards from your graveyard')));
    check('D1e: …"unless you tap an untapped permanent you control" is read now (Command Bridge: read/branch.js FLOW 37)', !cg(et('unless you tap an untapped permanent you control')).length, cg(et('unless you tap an untapped permanent you control')));
    check('D1e: …"unless you pay {2}" / "unless that player pays {3}" (effects.js run\'s own unless paths) are not', !cg(et('unless you pay {2}')).length && !cg(et('unless that player pays {3}')).length);
    const echo = Object.assign(et('unless you pay its echo cost'), { keywords: new Map([['echo', null]]) });
    check('D1e: …nor a keyword\'s own cost ("unless you pay its echo cost")', !cg(echo).length); }
  // D16 (DET5): a target the engine takes outside the target's own filter (Animal Sanctuary's subtype list) -> words:target
  { const as = sub => ({ name: 'As', isPermanent: true, types: new Set(['land']), keywords: new Map(), abilities: [{ kind: 'activated', text: '{2}, {T}: Put a +1/+1 counter on target ' + sub + '.', cost: { mana: '{2}', tap: true }, effects: [{ op: 'put_counter', n: { kind: 'fixed', value: 1 }, counter_kind: '+1/+1', target: { who: 'any', object: { sub: [sub] }, n_targets: 1 } }] }], triggers: [], statics: [] });
    const tg = d => L.useGaps(d).filter(u => u.part === 'words:target');
    // (FIX5: effects.js ownTargets filters the person's own permanents too: Animal Sanctuary is no longer flagged)
    check('D16: "+1/+1 counter on target Goat" no longer takes a Bear (Animal Sanctuary, FIX5)', !tg(as('Goat')).length, L.useGaps(as('Goat')));
    const tp = { name: 'Tp', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'activated', text: '{T}, Pay 2 life: Remove a counter from target nonland permanent.', cost: { tap: true, life: 2 }, effects: [{ op: 'remove_counter', n: { kind: 'fixed', value: 1 }, target: { who: 'any', object: { types: ['permanent'], text: 'nonland' }, n_targets: 1 }, text: 'Remove a counter from target nonland permanent.' }] }], triggers: [], statics: [] };
    // (T218: effects.js remove_counter keeps the target's read qualifier: Thrull Parasite no longer takes a Forest)
    check('D16: "remove a counter from target nonland permanent" no longer takes a Forest (Thrull Parasite, T218)', !tg(tp).length, L.useGaps(tp));
    // (T291: filter.js reads the data's "creature or Vehicle" (types creature + subtype Vehicle) as creature OR Vehicle: a Bear is a legal target, no gap)
    const kz = { name: 'Kz', isPermanent: false, types: new Set(['sorcery']), keywords: new Map(), abilities: [{ kind: 'static', text: 'Gain control of target creature or Vehicle until end of turn.', effects: [{ op: 'gain_control', duration: 'eot', target: { who: 'any', object: { types: ['creature'], sub: ['Vehicle'], text: 'creature or Vehicle' }, n_targets: 1 }, text: 'Gain control of target creature or Vehicle until end of turn.' }] }] };
    check('D16: "target creature or Vehicle" takes a Bear legally: not words:target (Kari Zev\'s Expertise, T291)', !tg(kz).length, L.useGaps(kz));
    const gg = { name: 'Gg', isPermanent: false, types: new Set(['instant']), keywords: new Map(), abilities: [{ kind: 'static', text: 'Target creature gets +3/+3 until end of turn.', effects: [{ op: 'pump', n: { kind: 'fixed', value: 3 }, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, duration: 'eot' }] }] };
    check('D16: …"target creature gets +3/+3" is not', !tg(gg).length, L.useGaps(gg)); }
  // D17 (DET5): a sacrifice cost naming two permanents read as one (Jarad, Golgari Lich Lord) -> words:cost
  { const jr = (text, sac) => ({ name: 'Jr', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'activated', text, cost: { sacrifice: sac }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }], triggers: [], statics: [] });
    const cg = d => L.useGaps(d).filter(u => u.part === 'words:cost');
    // (FIX5: read/activated.js reads each piece as its own sac_n: the cost is read whole, or unread: no catalogue card is left)
    check('D17: "Sacrifice a Swamp and a Forest" is read as two (Jarad, FIX5): not words:cost', !cg(jr('Sacrifice a Swamp and a Forest: Draw a card.', { sub: ['Swamp'], text: 'a Swamp and a Forest' })).length, L.useGaps(jr('Sacrifice a Swamp and a Forest: Draw a card.', { sub: ['Swamp'], text: 'a Swamp and a Forest' })));
    check('D17: …"Sacrifice a creature" is not', !cg(jr('Sacrifice a creature: Draw a card.', { types: ['creature'] })).length); }
  // D1c-b (DET4): a "this way" condition no step record answers (Come Back Wrong), or one the step before does not record
  { const sp = (op, cond) => ({ name: 'Cb', isPermanent: false, types: new Set(['sorcery']), keywords: new Map(), abilities: [{ kind: 'static', text: 'x', effects: [{ op, target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, n: { kind: 'fixed', value: 1 } }, { op: 'branch', condition: { text: cond }, sub: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }] }] });
    const wg = d => L.useGaps(d).filter(u => u.part === 'words:condition' && /this way condition/.test(u.reason)).map(u => u.reason);
    check('D1c-b: "If a nonblack card is exiled this way" after an exile is read (t326: read/discard.js cardKind notColour, Specter\'s Shriek)', wg(sp('exile', 'If a nonblack card is exiled this way')).length === 0, wg(sp('exile', 'If a nonblack card is exiled this way')));
    check('D1c-b: …"If a creature card is put into a graveyard this way" after a destroy (P33f: read, Come Back Wrong) is not', wg(sp('destroy', 'If a creature card is put into a graveyard this way')).length === 0, wg(sp('destroy', 'If a creature card is put into a graveyard this way')));
    check('D1c-b: …"If a creature is destroyed this way" (ctx.died) is not', wg(sp('destroy', 'If a creature is destroyed this way')).length === 0, wg(sp('destroy', 'If a creature is destroyed this way')));
    check('D1c-b: …"if a land card is milled this way" after a mill is not; after a destroy (no ctx.milled) it is', wg(sp('mill', 'If a land card is milled this way')).length === 0 && /does not record/.test(wg(sp('destroy', 'If a land card is milled this way')).join()), [wg(sp('mill', 'If a land card is milled this way')), wg(sp('destroy', 'If a land card is milled this way'))]); }
  // D1d (DET4): an "enter tapped" replacement whose scope names other objects: no lock reads it (Phyrexian Censor) -> words:filter
  { const rp = (text, scope) => ({ name: 'Pc', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'replacement', replaces: { event: 'etb', scope }, effects: [{ op: 'restriction', restriction_kind: 'enters_tapped', target: { who: 'each_player', object: Object.assign({ all: true }, scope) } }], text }] });
    const fg = d => L.useGaps(d).filter(u => u.part === 'words:filter' && /replacement scope/.test(u.reason)).length;
    check('D1d: "Creatures played by your opponents enter tapped." is words:filter (Uphill Battle)', fg(rp('Creatures played by your opponents enter tapped.', { types: ['creature'], text: 'played by your opponents' })) === 1 && L.partsOf(rp('Creatures played by your opponents enter tapped.', { types: ['creature'], text: 'played by your opponents' })).has('words:filter'));
    check('D1d: …"Non-Phyrexian creatures enter tapped." (P33f: a lock reads it, Phyrexian Censor) is not', fg(rp('Non-Phyrexian creatures enter tapped.', { types: ['creature'], text: 'non-Phyrexian' })) === 0);
    check('D1d: …"Creatures your opponents control enter tapped." (a lock reads it, Imposing Sovereign) is not', fg(rp('Creatures your opponents control enter tapped.', { types: ['creature'], controller: 'opp' })) === 0);
    check('D1d: …nor the card\'s own "This land enters tapped."', fg(rp('This land enters tapped.', { types: ['land'] })) === 0); }
  // D12 (DET3): an instant's restriction effect read with no form and no unread does nothing in effects.js restriction()
  { const sp = text => ({ name: 'F', isPermanent: false, types: new Set(['instant']), keywords: new Map(), abilities: [{ kind: 'static', text, effects: [{ op: 'restriction', restriction_kind: 'other', target: { who: 'each_player' }, duration: 'eot', text }] }] });
    // P22b: "Damage can't be prevented this turn" is read now (read/prevent_damage.js readUnprev, rd.form 'unprev': prevent.js)
    check('D12: "Damage can\'t be prevented this turn." on an instant is read by the prevention part (Flaring Pain), not words:restriction', !L.partsOf(sp("Damage can't be prevented this turn.")).has('words:restriction'), [...L.partsOf(sp("Damage can't be prevented this turn."))]);
    check('D12: …a spell restriction no reader holds ("Spells can\'t be copied this turn.") is words:restriction', L.partsOf(sp("Spells can't be copied this turn.")).has('words:restriction'));
    const perm = Object.assign(sp("Damage can't be prevented."), { isPermanent: true, types: new Set(['enchantment']) });
    check('D12: …the same words on a permanent are not asked', !L.useGaps(perm).some(u => /with no form/.test(u.reason))); }
  // D5: a legendary instant / sorcery (205.4e, checked by Game#castable since T3) is rule:legendary_spell
  { const sp = (sup, type) => ({ name: 'L', supertypes: new Set(sup), types: new Set([type]), keywords: new Map(), abilities: [] });
    check('D5: a legendary sorcery is rule:legendary_spell', L.partsOf(sp(['legendary'], 'sorcery')).has('rule:legendary_spell'));
    check('D5: …a legendary instant too; a plain sorcery and a legendary creature not', L.partsOf(sp(['legendary'], 'instant')).has('rule:legendary_spell') && !L.partsOf(sp([], 'sorcery')).has('rule:legendary_spell') && !L.partsOf(sp(['legendary'], 'creature')).has('rule:legendary_spell')); }
  // D6: the damage head reader reads "an artifact creature" as both types (Sharding Sphinx), "an artifact or creature" as either
  { const TD = require('../engine2/sim/read/trigger_damage'), sim = require('../engine2/sim');
    const g = new sim.Game({ unique: [], cards: [], defs: [] }, { opponents: 'silent', pilot: sim.makePilot({}), rng: sim.mulberry32(1) });
    const from = head => TD.read({ a: { text: 'Whenever ' + head + ' deals combat damage to a player, draw a card.', trigger: { event: 'deal_combat_damage' } } }, { name: 'S' }).from;
    const o = types => ({ def: { name: 'O', types: new Set(types), subLc: [], isCreature: types.includes('creature'), colors: [] }, zone: 'exile', counters: {} });
    const hit = (head, types) => from(head).test(g, null, { obj: o(types), ctl: g });
    check('D6: "an artifact creature you control" is not a plain creature', !hit('an artifact creature you control', ['creature']) && hit('an artifact creature you control', ['artifact', 'creature']));
    check('D6: "an artifact or creature you control" is either', hit('an artifact or creature you control', ['creature']) && hit('an artifact or creature you control', ['artifact'])); }
  // D2: words with no handler (engine2/sim/read/words_only.js): each shape gives its part words:<part>; the shapes the engine plays do not
  { const WO = require('../engine2/sim/read/words_only');
    const goose = sac => ({ name: 'G', isPermanent: true, types: new Set(['creature']), keywords: new Map(), abilities: [{ kind: 'mana', text: '{T}, Sacrifice a ' + (sac.sub || sac.types)[0] + ': Add one mana of any color.', cost: { tap: true, sacrifice: sac }, effects: [{ op: 'add_mana', mana: 'any', n: { kind: 'fixed', value: 1 }, text: 'Add one mana of any color.' }] }] });
    // T23: one non-creature permanent as the only other cost is played (Game#sources, sacFodder): Gilded Goose, Krark-Clan Ironworks
    check('D2(c): a mana ability that sacrifices one Food is read (Game#sources pays it)', !L.partsOf(goose({ sub: ['Food'], controller: 'you' })).has('words:add_mana') && !WO.cardGaps(goose({ sub: ['Food'] })).length && !WO.cardGaps(goose({ types: ['artifact'] })).length);
    const goose2 = Object.assign(goose({ types: ['artifact'] }), {}); goose2.abilities[0].text = '{T}, Sacrifice two artifacts: Add one mana of any color.';
    check('D2(c): one that sacrifices two artifacts is words:add_mana', L.partsOf(goose2).has('words:add_mana') && WO.cardGaps(goose2).length === 1);
    { const pw = (eff) => ({ name: 'P', types: new Set(['planeswalker']), keywords: new Map(), abilities: [{ kind: 'activated', text: '\u22122: When you next cast an instant or sorcery spell from your hand this turn, it gains rebound.', effects: [eff] }] });
      check('D2(d): a dropped delayed head is words:condition; read as next_gains (Narset Transcendent, T326) it is not', WO.cardGaps(pw({ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'it gains rebound' })).some(x => x.part === 'words:condition') && !WO.cardGaps(pw({ op: 'grant_keyword', keyword: 'rebound', text: 'it gains rebound' })).length, WO.cardGaps(pw({ op: 'grant_keyword', keyword: 'rebound', text: 'it gains rebound' }))); }
    check('D2(c): one that sacrifices a creature (Game#sacOutlets) is not', !WO.cardGaps(goose({ types: ['creature'] })).length && !WO.cardGaps(goose({ sub: ['Elf'] })).length);
    const SW = "Creatures with flying can't attack you or planeswalkers you control.";
    const sw = (perm, text) => ({ name: 'S', isPermanent: perm, types: new Set(['enchantment']), keywords: new Map(), abilities: [{ kind: 'static', text: text || SW, effects: [{ op: 'restriction', restriction_kind: 'cant_attack', target: { who: 'any', object: { types: ['creature'], all: true, text: "with flying; can't attack you or planeswalkers you control" } }, duration: 'while_condition' }] }] });
    // P54h: a subject the no_attack_you lock can't read (T99: "Creatures named Lightning Rager" is read now: the row below)
    const RAGER = "Creatures with the greatest power among creatures on the battlefield can't attack you or planeswalkers you control.";
    check('D2(a): a static "can\'t attack you" no rule applies is words:restriction', L.partsOf(sw(true, RAGER)).has('words:restriction'), WO.cardGaps(sw(true, RAGER)));
    const NAMED = "Creatures named Lightning Rager can't attack you or planeswalkers you control.";
    check('D2(a): T99 "Creatures named X can\'t attack you" is the no_attack_you lock (Rite of the Raging Storm; t99.json plays it on three seats)', !WO.cardGaps(sw(true, NAMED)).length && !L.partsOf(sw(true, NAMED)).has('words:restriction') && require('../engine2/sim/read/restriction').locksIn(NAMED).some(l => l.kind === 'no_attack_you' && l.spec.any[0].named === 'lightning rager'), WO.cardGaps(sw(true, NAMED)));
    check('D2(a): …not once the lock reads it (P54h no_attack_you: Sandwurm Convergence)', !WO.cardGaps(sw(true)).length);
    check('D2(a): …not on a spell (its words run as it resolves)', !WO.cardGaps(sw(false, RAGER)).length);
    { const RMN = require('../engine2/sim/read/add_mana');
      const o = RMN.spend('Spend this mana only to cast outlaw spells or activate abilities of outlaw sources');
      check('D2(b): "outlaw" in a spend restriction is its five subtypes (Discreet Retreat)', !o.unread && o.cast[0].subs.join(',') === 'assassin,mercenary,pirate,rogue,warlock', o);
      check('D2(b): a word that is no subtype leaves the restriction unread, never a subtype nothing has', !!RMN.spend('Spend this mana only to cast blorp spells').unread); }
    check('D2(a): …not with a table rule (attack tax)', !WO.cardGaps(sw(true, "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.")).length); }
  // P29: a cast trigger whose head the reader leaves unread gives the card words:trigger:cast_spell; a read one does not
  { const cs = (text) => [...L.partsOf({ name: 'C', abilities: [{ kind: 'triggered', text, trigger: { event: 'cast_spell' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
    check('a read cast trigger: trigger:cast_spell only', cs('Whenever you cast a noncreature spell, draw a card.') === 'draw,trigger:cast_spell', cs('Whenever you cast a noncreature spell, draw a card.'));
    check('an unread cast trigger head adds words:trigger:cast_spell', cs('Whenever you blorp a spell, draw a card.') === 'draw,trigger:cast_spell,words:trigger:cast_spell', cs('Whenever you blorp a spell, draw a card.'));
    check('"whenever you expend 4" is read (rd.expend): trigger:cast_spell only', cs('Whenever you expend 4, draw a card.') === 'draw,trigger:cast_spell', cs('Whenever you expend 4, draw a card.')); }
  // P31: the same for the step triggers (upkeep, draw step, combat, end step), one reader per event; a keyword's line is not a head
  { const st = (ev, text) => [...L.partsOf({ name: 'C', abilities: [{ kind: 'triggered', text, trigger: { event: ev }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
    check('a read upkeep trigger: trigger:upkeep only', st('upkeep', "At the beginning of each opponent's upkeep, draw a card.") === 'draw,trigger:upkeep', st('upkeep', "At the beginning of each opponent's upkeep, draw a card."));
    check('an unread upkeep trigger head adds words:trigger:upkeep', st('upkeep', 'At the beginning of your next upkeep, draw a card.') === 'draw,trigger:upkeep,words:trigger:upkeep', st('upkeep', 'At the beginning of your next upkeep, draw a card.'));
    check('an unread end step trigger head adds words:trigger:end_step', st('end_step', 'At end of combat, draw a card.') === 'draw,trigger:end_step,words:trigger:end_step', st('end_step', 'At end of combat, draw a card.'));
    check('an unread landfall head adds words:trigger:landfall', st('landfall', "Whenever you play your second land each turn, draw a card.") === 'draw,trigger:landfall,words:trigger:landfall', st('landfall', "Whenever you play your second land each turn, draw a card."));
    // P31c: the tap events (read/trigger_tap.js)
    check('a read becomes-tapped trigger: trigger:becomes_tapped only', st('becomes_tapped', 'Whenever enchanted creature becomes tapped, draw a card.') === 'draw,trigger:becomes_tapped', st('becomes_tapped', 'Whenever enchanted creature becomes tapped, draw a card.'));
    // (T326 batch 11: "Whenever this creature crews a Vehicle" is read now, the 'crews' event; an unread head instead)
    check('an unread becomes-tapped head adds words:trigger:becomes_tapped', st('becomes_tapped', 'Whenever this creature becomes tapped for the second time each turn, draw a card.') === 'draw,trigger:becomes_tapped,words:trigger:becomes_tapped', st('becomes_tapped', 'Whenever this creature becomes tapped for the second time each turn, draw a card.'));
    // (T326: "Whenever you untap one or more permanents during your untap step" is read now (The Millennium Calendar); an unread head instead)
    check('an unread becomes-untapped head adds words:trigger:becomes_untapped', st('becomes_untapped', 'Whenever you untap two or more permanents during your untap step, draw a card.') === 'draw,trigger:becomes_untapped,words:trigger:becomes_untapped', st('becomes_untapped', 'Whenever you untap two or more permanents during your untap step, draw a card.'));
    check('a read tapped-for-mana trigger: trigger:tapped_for_mana only', st('tapped_for_mana', 'Whenever a player taps a land for mana, draw a card.') === 'draw,trigger:tapped_for_mana', st('tapped_for_mana', 'Whenever a player taps a land for mana, draw a card.'));
    check('a read life trigger: trigger:lifegain only', st('lifegain', 'Whenever you gain life for the first time each turn, draw a card.') === 'draw,trigger:lifegain', st('lifegain', 'Whenever you gain life for the first time each turn, draw a card.'));
    check('a read discard trigger: trigger:discard only', st('discard', 'Whenever you discard a card, draw a card.') === 'draw,trigger:discard', st('discard', 'Whenever you discard a card, draw a card.'));   // P31d
    check('a read main phase trigger (filed turn_begins): trigger:turn_begins only', st('turn_begins', 'At the beginning of your first main phase, draw a card.') === 'draw,trigger:turn_begins', st('turn_begins', 'At the beginning of your first main phase, draw a card.'));   // P31e
    check('an unread main phase head adds words:trigger:main_phase', st('main_phase', 'Visit — Draw a card.') === 'draw,trigger:main_phase,words:trigger:main_phase', st('main_phase', 'Visit — Draw a card.'));
    check('a read counter trigger: trigger:counter_placed only', st('counter_placed', 'Whenever one or more +1/+1 counters are put on this creature, draw a card.') === 'draw,trigger:counter_placed');   // P31e
    check('an unread counter head adds words:trigger:counter_placed', st('counter_placed', 'Whenever a time counter is removed from this card while it\'s exiled, draw a card.') === 'draw,trigger:counter_placed,words:trigger:counter_placed');
    check('a read leaves-graveyard trigger: trigger:leaves_graveyard only', st('leaves_graveyard', 'Whenever one or more cards leave your graveyard, draw a card.') === 'draw,trigger:leaves_graveyard');   // P31e
    check('an unread leaves-graveyard head adds words:trigger:leaves_graveyard', st('leaves_graveyard', 'Whenever a Spirit card leaves your graveyard, draw a card.') === 'draw,trigger:leaves_graveyard,words:trigger:leaves_graveyard');
    check('a read monstrous trigger: trigger:becomes_monstrous only', st('becomes_monstrous', 'When this creature becomes monstrous, draw a card.') === 'draw,trigger:becomes_monstrous');   // P31e
    check('a read plotted trigger: trigger:plotted only', st('plotted', 'When this card becomes plotted, draw a card.') === 'draw,trigger:plotted');   // P31e
    check('a read search trigger: trigger:searches_library only', st('searches_library', 'Whenever an opponent searches their library, draw a card.') === 'draw,trigger:searches_library');   // P31e
    check('a read crime trigger: trigger:commits_crime only', st('commits_crime', 'Whenever you commit a crime, draw a card.') === 'draw,trigger:commits_crime');   // P31e
    check('P31f: a read token trigger: trigger:token_created only', st('token_created', 'Whenever one or more tokens you control enter, draw a card.') === 'draw,trigger:token_created');
    check('P31f: an unread token trigger: words:trigger:token_created', st('token_created', 'Whenever a token you control becomes the target of a spell, draw a card.').includes('words:trigger:token_created'));
    check('P31f: an investigate trigger is read (e2: Erdwal Illuminator, the Clue an investigate made)', st('token_created', 'Whenever you investigate for the first time each turn, draw a card.') === 'draw,trigger:token_created');
    check('P31f: an unread exile trigger: words:trigger:exiled', st('exiled', 'Whenever a card is put into exile from an opponent\'s library, draw a card.').includes('words:trigger:exiled'));   // (e2: Market Gnome's craft wording is read now)
    check('P31f: a read activation trigger: trigger:activates_ability only', st('activates_ability', 'Whenever you activate an exhaust ability, draw a card.') === 'draw,trigger:activates_ability');
    check('P31f: an unread activation trigger: words:trigger:activates_ability', st('activates_ability', 'Whenever an opponent faces a dilemma, draw a card.').includes('words:trigger:activates_ability'));
    check('P31g: a read state trigger: trigger:state_trigger only', st('state_trigger', 'When you control no Islands, draw a card.') === 'draw,trigger:state_trigger', st('state_trigger', 'When you control no Islands, draw a card.'));
    check('P31g: an unread state_trigger head: words:trigger:state_trigger', st('state_trigger', 'Whenever this creature phases in, draw a card.').includes('words:trigger:state_trigger'));
    check('P31i: a read state_trigger event head (coin flip won): trigger:state_trigger only', st('state_trigger', 'Whenever you win a coin flip, draw a card.') === 'draw,trigger:state_trigger', st('state_trigger', 'Whenever you win a coin flip, draw a card.'));
    check('P31f: an unread turn_ends head: words:trigger:turn_ends', st('turn_ends', 'When there are no creatures on the battlefield, draw a card.').includes('words:trigger:turn_ends'));
    check('an unread discard head adds words:trigger:discard', st('discard', 'When you discard a card for the third time this turn, draw a card.') === 'draw,trigger:discard,words:trigger:discard', st('discard', 'When you discard a card for the third time this turn, draw a card.'));
    check('T66: a read batched life head (one or more opponents lose life): trigger:lifeloss only', st('lifeloss', 'Whenever one or more opponents lose life, draw a card.') === 'draw,trigger:lifeloss', st('lifeloss', 'Whenever one or more opponents lose life, draw a card.'));
    check('T209: a read "each lose exactly 1 life" head (Ob Nixilis, Captive Kingpin): trigger:lifeloss only', st('lifeloss', 'Whenever one or more opponents each lose exactly 1 life, draw a card.') === 'draw,trigger:lifeloss', st('lifeloss', 'Whenever one or more opponents each lose exactly 1 life, draw a card.'));
    check('an unread life head adds words:trigger:lifeloss', st('lifeloss', 'Whenever an opponent loses life for the second time each turn, draw a card.') === 'draw,trigger:lifeloss,words:trigger:lifeloss', st('lifeloss', 'Whenever an opponent loses life for the second time each turn, draw a card.'));
    check('cumulative upkeep (the keyword line) is not an unread head', st('upkeep', 'Cumulative upkeep {1}') === 'draw,trigger:upkeep', st('upkeep', 'Cumulative upkeep {1}')); }
  // P28: the same for the combat triggers (attack, unblocked: read/trigger_attack.js; block, becomes_blocked: read/trigger_block.js)
  { const st = (ev, text) => [...L.partsOf({ name: 'C', abilities: [{ kind: 'triggered', text, trigger: { event: ev }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
    check('a read attack trigger: trigger:attack only', st('attack', 'Whenever a creature you control attacks alone, draw a card.') === 'draw,trigger:attack', st('attack', 'Whenever a creature you control attacks alone, draw a card.'));
    check('an unread attack trigger head adds words:trigger:attack', st('attack', 'Whenever this creature attacks a player who cast a spell this turn, draw a card.') === 'draw,trigger:attack,words:trigger:attack', st('attack', 'Whenever this creature attacks a player who cast a spell this turn, draw a card.'));
    check('a read block trigger: trigger:block only', st('block', 'Whenever this creature blocks a creature, draw a card.') === 'draw,trigger:block', st('block', 'Whenever this creature blocks a creature, draw a card.'));
    check('an unread becomes-blocked head adds words:trigger:becomes_blocked', st('becomes_blocked', 'Whenever one or more creatures you control explore or become blocked, draw a card.') === 'draw,trigger:becomes_blocked,words:trigger:becomes_blocked', st('becomes_blocked', 'Whenever one or more creatures you control explore or become blocked, draw a card.')); }
  // P30: the same for the damage triggers (deal_combat_damage, deals_damage, dealt_damage: read/trigger_damage.js); renown's line is not a head
  { const st = (ev, text) => [...L.partsOf({ name: 'C', abilities: [{ kind: 'triggered', text, trigger: { event: ev }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
    check('a read combat damage trigger: trigger:deal_combat_damage only', st('deal_combat_damage', 'Whenever one or more creatures you control deal combat damage to a player, draw a card.') === 'draw,trigger:deal_combat_damage', st('deal_combat_damage', 'Whenever one or more creatures you control deal combat damage to a player, draw a card.'));
    check('an unread combat damage head adds words:trigger:deal_combat_damage', st('deal_combat_damage', 'Whenever this creature deals combat damage to a player who controls more creatures than you, draw a card.') === 'draw,trigger:deal_combat_damage,words:trigger:deal_combat_damage', st('deal_combat_damage', 'Whenever this creature deals combat damage to a player who controls more creatures than you, draw a card.'));
    check('T23: "a player who controls more lands than you" is read (Cartographer\'s Hawk)', st('deal_combat_damage', 'Whenever this creature deals combat damage to a player who controls more lands than you, draw a card.') === 'draw,trigger:deal_combat_damage', st('deal_combat_damage', 'Whenever this creature deals combat damage to a player who controls more lands than you, draw a card.'));
    // (Circle of Affliction made "a source of the chosen color" read: an unread head stands in)
    check('an unread deals-damage head adds words:trigger:deals_damage', st('deals_damage', 'Whenever a source with the greatest mana value deals damage to you, draw a card.') === 'draw,trigger:deals_damage,words:trigger:deals_damage', st('deals_damage', 'Whenever a source with the greatest mana value deals damage to you, draw a card.'));
    check('a read dealt-damage trigger: trigger:dealt_damage only', st('dealt_damage', 'Whenever this creature is dealt damage, draw a card.') === 'draw,trigger:dealt_damage', st('dealt_damage', 'Whenever this creature is dealt damage, draw a card.'));
    check('an unread dealt-damage head adds words:trigger:dealt_damage', st('dealt_damage', 'Whenever damage is dealt to the player with the most life, draw a card.') === 'draw,trigger:dealt_damage,words:trigger:dealt_damage', st('dealt_damage', 'Whenever damage is dealt to the player with the most life, draw a card.'));
    check('Renown 1 (the keyword line) is not an unread head', st('deal_combat_damage', 'Renown 1') === 'draw,trigger:deal_combat_damage', st('deal_combat_damage', 'Renown 1')); }
  // P27: the same for the leaving triggers (dies, ltb, put_into_graveyard, sacrifice: read/trigger_leave.js); a keyword's line is not a head
  { const st = (ev, text) => [...L.partsOf({ name: 'C', abilities: [{ kind: 'triggered', text, trigger: { event: ev }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
    check('a read dies trigger: trigger:dies only', st('dies', 'Whenever another nontoken creature you control dies, draw a card.') === 'draw,trigger:dies', st('dies', 'Whenever another nontoken creature you control dies, draw a card.'));
    check('an unread dies trigger head adds words:trigger:dies', st('dies', 'When the creature this card haunts dies, draw a card.') === 'draw,trigger:dies,words:trigger:dies', st('dies', 'When the creature this card haunts dies, draw a card.'));
    check('an unread ltb trigger head adds words:trigger:ltb', st('ltb', 'Whenever a creature card leaves your graveyard, draw a card.') === 'draw,trigger:ltb,words:trigger:ltb', st('ltb', 'Whenever a creature card leaves your graveyard, draw a card.'));
    check('an unread sacrifice trigger head adds words:trigger:sacrifice', st('sacrifice', 'When you sacrifice this creature while casting a spell with ninjutsu, draw a card.') === 'draw,trigger:sacrifice,words:trigger:sacrifice', st('sacrifice', 'When you sacrifice this creature while casting a spell with ninjutsu, draw a card.'));
    check('a read put-into-a-graveyard trigger: trigger:put_into_graveyard only', st('put_into_graveyard', 'When this card is put into a graveyard from anywhere, draw a card.') === 'draw,trigger:put_into_graveyard', st('put_into_graveyard', 'When this card is put into a graveyard from anywhere, draw a card.'));
    check('Afterlife 1 (the keyword line) is not an unread head', st('dies', 'Afterlife 1') === 'draw,trigger:dies', st('dies', 'Afterlife 1')); }
  const all = new Set(ps.split(','));
  check('verified needs every part verified', L.cleanState(def, all, new Set(), true) === 'verified' && L.cleanState(def, new Set([...all].filter(p => p !== 'pump')), new Set(), true) === 'ran');
  check('a card the reading check flags is not verified', L.cleanState(def, all, new Set(['t']), true) === 'ran');
  check('nothing is verified before the reading check has run', L.cleanState(def, all, new Set(), false) === 'ran');
}

console.log('reading check');
{
  const face = (abilities, extra) => Object.assign({ face_name: 'T', keywords: [], abilities, restrictions: [], costs: { additional: [], alternative: [] } }, extra);
  const codes = (abilities, oracle, extra) => R.checkFace(face(abilities, extra), oracle, []).wrong.map(w => w.code).sort().join(',');
  const nf = (abilities, oracle) => R.checkFace(face(abilities), oracle, []).nofield.map(w => w.code).sort().join(',');
  const ab = (text, effects, kind) => ({ kind: kind || 'static', text, effects });
  const T = 'Target opponent draws two cards.';
  check('a faithful reading raises nothing', codes([ab(T, [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'target_opponent' }, text: T }])], T) === '');
  check('amount: "draws two cards" against n 1', codes([ab(T, [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' }, text: T }])], T) === 'amount');
  check('who: "target opponent draws" against you', codes([ab(T, [{ op: 'draw', n: { kind: 'fixed', value: 2 }, target: { who: 'you' }, text: T }])], T) === 'target_lost,who');
  const D = 'Destroy up to two target creatures you control.';
  const good = { op: 'destroy', target: { who: 'any', up_to: true, n_targets: 2, object: { types: ['creature'], controller: 'you' } }, text: D };
  check('targets and controller as printed raise nothing', codes([ab(D, [good])], D) === '');
  check('targets_count: "up to two target" without up_to or the count', codes([ab(D, [Object.assign({}, good, { target: { who: 'any', object: { types: ['creature'], controller: 'you' } } })])], D) === 'targets_count,targets_count');
  check('controller: "you control" against opp', codes([ab(D, [Object.assign({}, good, { target: { who: 'any', up_to: true, n_targets: 2, object: { types: ['creature'], controller: 'opp' } } })])], D) === 'controller');
  check('target_lost: the words target, the data applies to all', codes([ab(D, [Object.assign({}, good, { target: { who: 'any', object: { types: ['creature'], controller: 'you', all: true } } })])], D) === 'target_lost,targets_count,targets_count');
  const P = 'Target creature gets +2/+2 until end of turn.';
  check('pump and duration', codes([ab(P, [{ op: 'pump', pump: { p: 3, t: 3 }, duration: 'permanent', target: { who: 'any', object: { types: ['creature'] } }, text: P }])], P) === 'duration,pump');
  const M = 'Choose up to one —\n• Draw a card.\n• You gain 2 life.';
  const modal = choose => [ab(M, [{ op: 'modal', text: M, modes: { choose, options: [[{ op: 'draw', text: 'Draw a card.' }], [{ op: 'gain_life', n: { kind: 'fixed', value: 2 }, text: 'You gain 2 life.' }]] } }])];
  check('modes: "choose up to one" is choose 1 and has no field for "up to"', codes(modal(1), M) === '' && nf(modal(1), M) === 'modes_up_to');
  check('modes_choose and modes_count', codes(modal(2), M) === 'modes_choose' && codes([ab(M, [{ op: 'modal', text: M, modes: { choose: 1, options: [[{ op: 'draw', text: 'Draw a card.' }]] } }])], M) === 'modes_count');
  check('unread_sentence: a sentence the data never quotes', codes([ab('Draw a card.', [{ op: 'draw', text: 'Draw a card.' }])], 'Draw a card.\nEach opponent loses 3 life at the beginning of your upkeep.') === 'unread_sentence');
  check('a keyword line and reminder text are not sentences to quote', codes([ab('Draw a card.', [{ op: 'draw', text: 'Draw a card.' }])], 'Flying, vigilance (This creature can fly.)\nDraw a card.', { keywords: [{ name: 'Flying' }, { name: 'Vigilance' }] }) === '');
  check('no field: a free-text filter is counted, not held against the card; a "you may" read/optional.js reads has its field (P37)', nf([ab('You may destroy target nonland permanent.', [{ op: 'destroy', target: { who: 'any', object: { types: ['permanent'], text: 'nonland' } }, text: 'You may destroy target nonland permanent.' }])], 'You may destroy target nonland permanent.') === 'filter_text');
  check('words shared by two effects are not held against either', codes([ab('Target opponent loses 1 life and you gain 1 life.', [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent' }, text: 'Target opponent loses 1 life and you gain 1 life.' }, { op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Target opponent loses 1 life and you gain 1 life.' }])], 'Target opponent loses 1 life and you gain 1 life.') === '');
}
{
  console.log('proven by a table test');
  const fs = require('fs'), os = require('os'), path = require('path');
  const L = require('./playtest-card-lock');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts', 't.js'), '// plays Grizzly Bears\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'u.js'), '// plays Craw Wurm\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'f.json'), '{"cards":["Serra Angel"]}');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node scripts/a.js && node scripts/t.js && node scripts/t.js scripts/f.json' } }));
  fs.writeFileSync(path.join(dir, 'p.json'), JSON.stringify({ cards: { 'Grizzly Bears': { test: 'scripts/t.js' }, 'Hill Giant': { test: 'scripts/t.js' }, 'Craw Wurm': { test: 'scripts/u.js' }, 'Air Elemental': { test: 'scripts/none.js' }, 'Serra Angel': { test: 'scripts/t.js', fixture: 'scripts/f.json' } } }));
  const pv = L.provenCards(path.join(dir, 'p.json'), dir);
  check('an entry holds only when its test is in the npm test chain and names the card (in the script or its fixture)', pv.has('Grizzly Bears') && pv.has('Serra Angel') && !pv.has('Hill Giant') && !pv.has('Craw Wurm') && !pv.has('Air Elemental'), [...pv.keys()]);
  const out = L.dropProven({ 'Grizzly Bears': ['the deck check never saw this work: X'], 'Hill Giant': ['the deck check never saw this work: Y'], 'Craw Wurm': ['the deck check never saw this work: Z', 'not built: W'] }, new Map([['Grizzly Bears', 't'], ['Craw Wurm', 't']]));
  check('a proven card loses only its "never saw this work" reasons', !out['Grizzly Bears'] && out['Hill Giant'].length === 1 && out['Craw Wurm'].join() === 'not built: W', out);
  const real = L.provenCards();
  check('every entry in engine2/fixtures/card-lock-proven.json holds', Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'engine2', 'fixtures', 'card-lock-proven.json'), 'utf8')).cards).every(c => real.has(c)));
  fs.rmSync(dir, { recursive: true, force: true });
}
{
  console.log('an unread wording keeps the card out of verified');
  const L = require('./playtest-card-lock');
  const def = { abilities: [{ kind: 'static', text: 'x', effects: [{ op: 'grant_keyword', keyword: 'banding', rd: { unread: 'granted banding' } }] }] };
  const ok = { abilities: [{ kind: 'static', text: 'x', effects: [{ op: 'grant_keyword', keyword: 'flying', rd: { kw: 'flying', form: 'plain' } }] }] };
  check('an effect its reader left unread adds the part words:<effect type>', L.partsOf(def).has('words:grant_keyword') && !L.partsOf(ok).has('words:grant_keyword'), [...L.partsOf(def)]);
  check('so the card is not verified even when the part itself is', L.cleanState(def, new Set(['grant_keyword']), new Set(), true) === 'ran' && L.cleanState(ok, new Set(['grant_keyword']), new Set(), true) === 'verified');
}
{
  console.log('an unread replacement ability keeps the card out of verified (P22)');
  const L = require('./playtest-card-lock');
  const kw = new Map();
  const odd = { name: 'Test Oddity', keywords: kw, abilities: [{ kind: 'replacement', text: 'If a player would flip a coin, that player dances instead.', effects: [] }] };
  const plain = { name: 'Test Shade', keywords: kw, abilities: [{ kind: 'replacement', text: 'If this creature would die, exile it instead.', effects: [] }] };
  check('a replacement ability its reader left unread adds the part words:replacement', L.partsOf(odd).has('words:replacement') && L.partsOf(odd).has('replacement'), [...L.partsOf(odd)]);
  check('a replacement ability that is read does not', !L.partsOf(plain).has('words:replacement') && L.partsOf(plain).has('replacement'), [...L.partsOf(plain)]);
  check('so the unread card is not verified even when "replacement" is, and the read one is', L.cleanState(odd, new Set(['replacement']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['replacement']), new Set(), true) === 'verified');
}
{
  console.log('a printed keyword whose wording read/keyword.js leaves unread keeps the card out of verified (P38)');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Minotaur', keywords: new Map([['flying', null]]), text: '{TK}{TK}{TK} \u2014 Flying', abilities: [] };
  const plain = { name: 'Test Bird', keywords: new Map([['flying', null]]), text: 'Flying', abilities: [] };
  check('an unread printed keyword adds the part words:keyword:<name>', L.partsOf(odd).has('words:keyword:flying') && L.partsOf(odd).has('keyword:flying'), [...L.partsOf(odd)]);
  check('a plainly printed keyword does not', !L.partsOf(plain).has('words:keyword:flying') && L.partsOf(plain).has('keyword:flying'), [...L.partsOf(plain)]);
  check('so the unread card is not verified even when keyword:flying is, and the plain one is', L.cleanState(odd, new Set(['keyword:flying']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:flying']), new Set(), true) === 'verified');
}
{
  console.log('P55e: exalted / shroud / storm / exert wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, text, abilities) => L.partsOf({ name: 'Test P55e', keywords: new Map([[k, null]]), text, abilities: abilities || [] });
  check('a plain "Exalted" line is keyword:exalted only', !ps('exalted', 'Exalted').has('words:keyword:exalted') && ps('exalted', 'Exalted').has('keyword:exalted'));
  check('"{TK}{TK} — Exalted, exalted" is words:keyword:exalted', ps('exalted', '{TK}{TK} \u2014 Exalted, exalted').has('words:keyword:exalted'));
  check('"Trample; haste; shroud" is keyword:shroud only', !ps('shroud', 'Trample; haste; shroud').has('words:keyword:shroud'));
  check('a plain "Storm" line is keyword:storm only', !ps('storm', 'Storm (When you cast this spell, copy it for each spell cast before it this turn.)').has('words:keyword:storm'));
  check('"Whenever you exert a creature, ..." is words:keyword:exert', ps('exert', 'You may exert this creature as it attacks.\nWhenever you exert a creature, draw a card.').has('words:keyword:exert'));
  check('"{T}, Exert this creature: ..." with its ability in the data is keyword:exert only', !ps('exert', '{T}, Exert this creature: Draw a card.', [{ kind: 'activated', cost: { tap: true, other: 'Exert this creature' }, text: '{T}, Exert this creature: Draw a card.', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 } }] }]).has('words:keyword:exert'));
  check('…and without it (the ability missing from the data) words:keyword:exert', ps('exert', '{T}, Exert this creature: Draw a card.').has('words:keyword:exert'));
}
{
  console.log('K4: heal / firebending / saddle / discover / exhaust / gift wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, text, abilities, param) => L.partsOf({ name: 'Test K4', keywords: new Map([[k, param === undefined ? null : param]]), text, abilities: abilities || [] });
  check('"Firebending 2" is keyword:firebending only', !ps('firebending', 'Firebending 2', [], '2').has('words:keyword:firebending') && ps('firebending', 'Firebending 2', [], '2').has('keyword:firebending'));
  check('"Firebending X, where X is <no amount>" is words:keyword:firebending', ps('firebending', 'Firebending X, where X is the number of times the moon rose.', [], 'X').has('words:keyword:firebending'));
  check('"Saddle 2" is keyword:saddle only', !ps('saddle', 'Saddle 2', [], '2').has('words:keyword:saddle'));
  check('"...target creature that saddled it this turn" is keyword:saddle only (e2: filter.js reads the words)', !ps('saddle', 'Whenever this creature attacks while saddled, put a +1/+1 counter on target creature that saddled it this turn.\nSaddle 3', [], '3').has('words:keyword:saddle'));
  check('"Saddle X" is words:keyword:saddle', ps('saddle', 'Saddle X', [], 'X').has('words:keyword:saddle'));
  check('"Gift a card" is keyword:gift only', !ps('gift', 'Gift a card\nDraw two cards.', [], 'a card').has('words:keyword:gift'));
  check('"Gift a unicorn" is words:keyword:gift', ps('gift', 'Gift a unicorn\nDraw two cards.', [], 'a unicorn').has('words:keyword:gift'));
  check('heal only in a regeneration line with no regeneration read is words:keyword:heal', ps('heal', 'If damage would be dealt to this creature, all other damage already dealt to it is healed.').has('words:keyword:heal'));
  check('"you may discover X" (a choice the discover code does not ask) is words:keyword:discover', ps('discover', 'When this creature dies, you may discover X, where X is its toughness.', [{ kind: 'triggered', trigger: { event: 'dies' }, text: 'When this creature dies, you may discover X, where X is its toughness.', effects: [{ op: 'play_from_zone', text: 'you may discover X, where X is its toughness', n: { kind: 'variable', formula: 'its toughness' } }] }]).has('words:keyword:discover'));
  check('an "Exhaust — " line with no exhaust ability in the data is words:keyword:exhaust', ps('exhaust', 'Exhaust \u2014 {3}: Draw a card.').has('words:keyword:exhaust'));
  check('"Each power-up ability ... an additional time" is words:keyword:power-up', ps('power-up', 'Each power-up ability of permanents you control can be activated an additional time.').has('words:keyword:power-up'));
  check('a "Power-up — " line read by read/activated.js is keyword:power-up only', !ps('power-up', 'Power-up \u2014 {3}{G}: Put two +1/+1 counters on this creature.', [{ kind: 'activated', cost: { mana: '{3}{G}' }, text: 'Power-up \u2014 {3}{G}: Put two +1/+1 counters on this creature.', effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 2 } }] }]).has('words:keyword:power-up'));
  check('"Warp {1}{W}" is keyword:warp only', !ps('warp', 'Warp {1}{W}', [], '{1}{W}').has('words:keyword:warp') && ps('warp', 'Warp {1}{W}', [], '{1}{W}').has('keyword:warp'));
  { const eb = (t, effs) => ps('earthbend', t, [{ kind: 'triggered', trigger: { event: 'etb' }, text: t, effects: effs }], '2');
    check('"Earthbend 2. That land becomes an Island ..." is words:keyword:earthbend', eb('When this creature enters, earthbend 2. That land becomes an Island in addition to its other types.', [{ op: 'put_counter', text: 'earthbend 2' }, { op: 'change_type', text: '' }]).has('words:keyword:earthbend'));
    check('an earthbend with no effect holding it is words:keyword:earthbend', eb('When this creature enters, earthbend 2.', []).has('words:keyword:earthbend')); }
  check('"Target creature becomes prepared." is words:keyword:prepared', ps('prepared', '{3}, {T}: Target creature becomes prepared.').has('words:keyword:prepared'));
  check('"cast this card from your graveyard using its warp ability" is words:keyword:warp', ps('warp', 'You may cast this card from your graveyard using its warp ability.\nWarp {2}{B}', [], '{2}{B}').has('words:keyword:warp'));
}
{
  console.log('K8: ability words (infusion, celebration, renew, flurry, …) whose lines read/ability_word.js leaves unread give words:keyword:<word>');
  const L = require('./playtest-card-lock');
  const ps = (w, text, extra) => L.partsOf(Object.assign({ name: 'Test K8', keywords: new Map([[w, null]]), text, abilities: [] }, extra || {}));
  check('"Infusion — … as long as you gained life this turn." is keyword:infusion only', !ps('infusion', 'Infusion — This creature gets +2/+0 as long as you gained life this turn.').has('words:keyword:infusion') && ps('infusion', 'Infusion — This creature gets +2/+0 as long as you gained life this turn.').has('keyword:infusion'));
  check('"Celebration — … as long as two or more nonland permanents entered …" is read (read/branch.js)', !ps('celebration', 'Celebration — This creature gets +0/+2 as long as two or more nonland permanents entered the battlefield under your control this turn.').has('words:keyword:celebration'));
  check('"Renew — {B}, Exile this card from your graveyard: …" with no graveyard ability in the data is words:keyword:renew', ps('renew', 'Renew — {B}, Exile this card from your graveyard: Put a +1/+1 counter on target creature. Activate only as a sorcery.').has('words:keyword:renew'));
  check('"Flurry — … copy that spell if it targets a permanent or player" (a condition no reader reads) is words:keyword:flurry', ps('flurry', 'Flurry — Whenever you cast your second spell each turn, copy that spell if it targets a permanent or player.').has('words:keyword:flurry'));
  check('a word with no line under it ("Kinship" alone) is words:keyword:kinship', ps('kinship', 'Flying').has('words:keyword:kinship'));
  { const pk = (k, text, v) => L.partsOf({ name: 'Test K8', keywords: new Map([[k, v == null ? null : v]]), text, abilities: [] });
    check('"Rampage 2" / "Hideaway 3, hideaway 3" / "For Mirrodin!" / "Enlist" are their keyword parts only', ['rampage|Rampage 2|2', 'hideaway|Hideaway 3, hideaway 3|3', 'for mirrodin!|For Mirrodin!|', 'enlist|Enlist|', 'afterlife|Afterlife 2|2', 'annihilator|Annihilator 1|1'].every(x => { const [k, t, v] = x.split('|'); const p = pk(k, t, v || null); return p.has('keyword:' + k) && !p.has('words:keyword:' + k); }));
    check('a granted "has afterlife 1" (Indebted Spirit) and "Rampage X" are words:keyword:<name>', pk('afterlife', 'Enchanted creature gets +1/+1 and has afterlife 1.').has('words:keyword:afterlife') && pk('rampage', 'Rampage X', 'X').has('words:keyword:rampage')); }
    // K8b: addendum "instead X, then Y" with only X in the data's branch (Precognitive Perception) is words:keyword:addendum
    { const line = 'Addendum — If you cast this spell during your main phase, instead scry 3, then draw three cards.', br = n => ({ op: 'branch', text: line, condition: { text: 'If you cast this spell during your main phase' }, sub: [{ op: 'scry' }, { op: 'draw' }].slice(0, n) });
      check('addendum "instead scry 3, then draw three cards" with one step in the data is words:keyword:addendum; with both, it is not', L.partsOf({ name: 'Test K8b', keywords: new Map([['addendum', null]]), text: 'Draw three cards.\n' + line, abilities: [{ kind: 'static', effects: [br(1)] }] }).has('words:keyword:addendum') && !L.partsOf({ name: 'Test K8b2', keywords: new Map([['addendum', null]]), text: 'Draw three cards.\n' + line, abilities: [{ kind: 'static', effects: [br(2)] }] }).has('words:keyword:addendum')); }
    // K8b: harmonize must agree with def.harmonize; spree with no modal effect in the data is unread
    check('"Harmonize {4}{R}" with def.harmonize {4}{R} is keyword:harmonize only; with none it is words:keyword:harmonize; "Spree" with no modal effect is words:keyword:spree', (() => { const h = x => L.partsOf(Object.assign({ name: 'Test K8b h', keywords: new Map([['harmonize', null]]), text: 'Harmonize {4}{R}', abilities: [] }, x)); return !h({ harmonize: '{4}{R}' }).has('words:keyword:harmonize') && h({}).has('words:keyword:harmonize') && L.partsOf({ name: 'Test K8b s', keywords: new Map([['spree', null]]), text: 'Spree\n+ {1} — Draw a card.', abilities: [] }).has('words:keyword:spree'); })());
    check('"Reinforce 2—{1}{G}" with no hand ability in the data is words:keyword:reinforce', L.partsOf({ name: 'Test K8b r', keywords: new Map([['reinforce', '2—{1}{G}']]), text: 'Reinforce 2—{1}{G}', abilities: [] }).has('words:keyword:reinforce'));
    // K8b: waterbend: an additional cost to cast that waterbends is words:keyword:waterbend
    check('"As an additional cost to cast this spell, waterbend {5}." is words:keyword:waterbend', L.partsOf({ name: 'Test K8b', keywords: new Map([['waterbend', null]]), text: 'As an additional cost to cast this spell, waterbend {5}.', abilities: [] }).has('words:keyword:waterbend'));
    // K8b: conspire, reconfigure (a read 'Reconfigure {2}' is the keyword part only, and the data's own record is the keyword's;
    // 'Reconfigure—Pay {2} or {E}{E}{E}' is words:keyword:reconfigure)
    check('"Conspire", "Reconfigure {2}" and (c5c34c) the energy reconfigure are their keyword parts only; another reconfigure cost is words:keyword:reconfigure', [['conspire', 'Conspire', true], ['reconfigure', 'Reconfigure {2}', true], ['reconfigure', 'Reconfigure\u2014Pay {2} or {E}{E}{E}.', true], ['reconfigure', 'Reconfigure\u2014Discard a card.', false]].every(([k, t, ok]) => { const p = L.partsOf({ name: 'Test K8b', keywords: new Map([[k, null]]), text: t, abilities: [] }); return p.has('keyword:' + k) && p.has('words:keyword:' + k) === !ok; }));
    // K8b: ingest, spectacle, escalate, casualty
    check('"Ingest" / "Spectacle {R}" (with its data cost) / "Escalate {1}" (def.opt) / "Casualty 2" (def.casualty) are their keyword parts only', [['ingest', 'Ingest', {}], ['spectacle', 'Spectacle {R}', { alternative: [{ name: 'spectacle', cost: '{R}' }] }], ['escalate', 'Escalate {1}', { opt: { escalate: { text: '{1}' } } }], ['casualty', 'Casualty 2', { casualty: { n: 2 } }]].every(([k, t, x]) => { const p = L.partsOf(Object.assign({ name: 'Test K8b', keywords: new Map([[k, null]]), text: t, abilities: [] }, x)); return p.has('keyword:' + k) && !p.has('words:keyword:' + k); }));
    check('"Spectacle {R}" whose data cost differs, "Escalate {1}" with no cost read, "Casualty 2" the data reads as 3 are words:keyword:<name>', [['spectacle', 'Spectacle {R}', { alternative: [{ name: 'spectacle', cost: '{2}{R}' }] }], ['escalate', 'Escalate {1}', {}], ['casualty', 'Casualty 2', { casualty: { n: 3 } }]].every(([k, t, x]) => L.partsOf(Object.assign({ name: 'Test K8b', keywords: new Map([[k, null]]), text: t, abilities: [] }, x)).has('words:keyword:' + k)));
}
{
  console.log('K1: bushido / flanking / persist / undying / modular / evolve / bloodthirst wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, p, text) => L.partsOf({ name: 'Test K1', keywords: new Map([[k, p]]), text, abilities: [] });
  check('"Bushido 2" is keyword:bushido only', !ps('bushido', '2', 'Bushido 2 (Whenever this creature blocks or becomes blocked, it gets +2/+2 until end of turn.)').has('words:keyword:bushido') && ps('bushido', '2', 'Bushido 2').has('keyword:bushido'));
  check('"{TK}{TK} — Bushido 2" is words:keyword:bushido', ps('bushido', '2', '{TK}{TK} \u2014 Bushido 2').has('words:keyword:bushido'));
  check('"Protection from black; flanking" is keyword:flanking only', !ps('flanking', null, 'Protection from black; flanking').has('words:keyword:flanking'));
  check('"{TK}{TK}{TK} — Persist" is words:keyword:persist', ps('persist', null, '{TK}{TK}{TK} \u2014 Persist').has('words:keyword:persist'));
  check('"Undying Vengeance — Whenever ..." (an ability word) is not words:keyword:undying', !ps('undying', null, 'Undying Vengeance \u2014 Whenever you play a land, this enchantment deals 1 damage to each opponent.').has('words:keyword:undying'));
  check('"Modular—Sunburst" and "Modular 3" are keyword:modular only', !ps('modular', null, 'Modular\u2014Sunburst').has('words:keyword:modular') && !ps('modular', '3', 'Modular 3').has('words:keyword:modular'));
  check('"Modular X" is words:keyword:modular', ps('modular', 'X', 'Modular X').has('words:keyword:modular'));
  check('"Bloodthirst X" and "Evolve" are read', !ps('bloodthirst', 'X', 'Bloodthirst X').has('words:keyword:bloodthirst') && !ps('evolve', null, 'Evolve').has('words:keyword:evolve'));
}
{
  console.log('K7: cipher / freerunning / blight wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, p, text, abilities) => L.partsOf({ name: 'Test K7', keywords: new Map([[k, p]]), text, abilities: abilities || [], basePower: 2 });
  check('a blight effect line with no blight effect in the data is words:keyword:blight; an additional-cost line is not (cost:additional reads it)', ps('blight', null, 'When this creature enters, blight 1.').has('words:keyword:blight') && !ps('blight', null, 'As an additional cost to cast this spell, blight 1 or pay {3}.').has('words:keyword:blight'));
  { const sp = (types) => L.partsOf({ name: 'Test K7 cipher', keywords: new Map([['cipher', null]]), types: new Set(types), text: 'Target opponent loses 3 life.\nCipher', abilities: [] });
    check('"Cipher" on a sorcery is keyword:cipher only; on a creature words:keyword:cipher', !sp(['sorcery']).has('words:keyword:cipher') && sp(['creature']).has('words:keyword:cipher')); }
  // (trip3: "Freerunning—Return a blue creature you control to its owner's hand" (Escape Detection) is read now: cards.js parseOptCost)
  check('"Freerunning {1}{B}" and "Freerunning—Return a blue creature ..." are keyword:freerunning only; "Freerunning—Exile a card named Fred ..." is words:keyword:freerunning', !ps('freerunning', '{1}{B}', 'Freerunning {1}{B}').has('words:keyword:freerunning') && !ps('freerunning', null, "Freerunning\u2014Return a blue creature you control to its owner's hand.").has('words:keyword:freerunning') && ps('freerunning', null, 'Freerunning\u2014Exile a card named Fred from your hand.').has('words:keyword:freerunning'));
}
{
  console.log('K6: miracle / assist / retrace / replicate / boast / umbra armor / dredge / bloodrush / battle cry / eternalize / fuse wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, text, abilities, p) => L.partsOf({ name: 'Test K6', keywords: new Map([[k, p == null ? null : p]]), text, abilities: abilities || [] });
  check('"{TK}{TK}{TK} — Battle cry" is words:keyword:battle cry', ps('battle cry', '{TK}{TK}{TK} \u2014 Battle cry').has('words:keyword:battle cry'));
  check('a plain "Battle cry" line is keyword:battle cry only', !ps('battle cry', 'Battle cry (Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.)').has('words:keyword:battle cry'));
  check('"Dredge X" is words:keyword:dredge', ps('dredge', 'Dredge X', [], 'X').has('words:keyword:dredge'));
  check('"Dredge 3" is keyword:dredge only', !ps('dredge', 'Dredge 3', [], '3').has('words:keyword:dredge'));
  check('"Miracle {1}{R}" is keyword:miracle only', !ps('miracle', 'Miracle {1}{R}', [], '{1}{R}').has('words:keyword:miracle'));
  check('a miracle cost with a rider is words:keyword:miracle', ps('miracle', 'Miracle {1}{R}. This spell costs {1} less for each Dragon.', [], '{1}{R}').has('words:keyword:miracle'));
  check('"Boast — {1}: …" with no ability in the data is words:keyword:boast', ps('boast', 'Boast \u2014 {1}: Draw a card.').has('words:keyword:boast'));
  check('"Bloodrush — …" with no hand ability in the data is words:keyword:bloodrush', ps('bloodrush', 'Bloodrush \u2014 {R}, Discard this card: Target attacking creature gets +3/+3 until end of turn.').has('words:keyword:bloodrush'));
}
{
  console.log('K6b: max speed / start your engines! wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, text) => L.partsOf({ name: 'Test K6b', keywords: new Map([[k, null]]), text, abilities: [] });
  check('a plain "Start your engines!" line is keyword:start your engines! only', !ps('start your engines!', 'Start your engines!').has('words:keyword:start your engines!'));
  check('"Max speed — {T}: Add {R}{R}." with no ability in the data is words:keyword:max speed', ps('max speed', 'Start your engines!\nMax speed \u2014 {T}: Add {R}{R}.').has('words:keyword:max speed'));
  { const pc = (k, text, alt) => L.partsOf({ name: 'Test K6b', keywords: new Map([[k, null]]), text, abilities: [], alternative: alt ? [alt] : [] });
    check('"Mutate {2}{W}" is keyword:mutate only; "Mutate {2}{W}. …more words" is words:keyword:mutate', !pc('mutate', 'Mutate {2}{W}').has('words:keyword:mutate') && pc('mutate', 'Mutate {2}{W}. It costs {1} less.').has('words:keyword:mutate'));
    check('"Sneak {B}" is keyword:sneak only', !pc('sneak', 'Sneak {B}').has('words:keyword:sneak'));
    check('"Mayhem {1}{R}" is keyword:mayhem only; a bare "Mayhem" is words:keyword:mayhem', !pc('mayhem', 'Mayhem {1}{R}').has('words:keyword:mayhem') && pc('mayhem', 'Mayhem').has('words:keyword:mayhem')); }
}
{
  console.log('K5: split second / vanishing / soulbond / ascend / bargain wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, text, v) => L.partsOf({ name: 'Test K5', keywords: new Map([[k, v == null ? null : v]]), text, abilities: [] });
  check('a plain "Split second" line is keyword:split second only', !ps('split second', 'Split second (As long as this spell is on the stack, ...)').has('words:keyword:split second') && ps('split second', 'Split second').has('keyword:split second'));
  check('"Vanishing 3" and a bare "Vanishing" are read', !ps('vanishing', 'Vanishing 3 (This creature enters with three time counters on it.)', '3').has('words:keyword:vanishing') && !ps('vanishing', 'Vanishing (At the beginning of your upkeep, ...)').has('words:keyword:vanishing'));
  check('"Vanishing X, where X is ..." is words:keyword:vanishing', ps('vanishing', 'Vanishing X, where X is the number of Islands you control.').has('words:keyword:vanishing'));
  check('"Flying, soulbond" is keyword:soulbond only', !ps('soulbond', 'Flying, soulbond (You may pair ...)').has('words:keyword:soulbond'));
  check('a sentence naming soulbond with no printed keyword line is words:keyword:soulbond', ps('soulbond', 'Creatures you control have soulbond.').has('words:keyword:soulbond'));
  check('a plain "Ascend" line is keyword:ascend only; a sentence about it is words:keyword:ascend', !ps('ascend', 'Ascend (If you control ten or more permanents, ...)').has('words:keyword:ascend') && ps('ascend', 'Each permanent you control has ascend.').has('words:keyword:ascend'));
  { const ex = text => L.partsOf({ name: 'Test K5', keywords: new Map(), text, abilities: [{ kind: 'triggered', trigger: { event: 'exploits', subject: { or_self: true }, controller_scope: 'you' }, text, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 } }] }] });
    check('"When this creature exploits a creature, ..." is trigger:exploits only', ex('When this creature exploits a creature, draw a card.').has('trigger:exploits') && !ex('When this creature exploits a creature, draw a card.').has('words:trigger:exploits'));
    { const mi = text => L.partsOf({ name: 'Test K5m', keywords: new Map(), text, abilities: [{ kind: 'triggered', trigger: { event: 'mill', controller_scope: 'any' }, text, effects: [{ op: 'gain_life', n: { kind: 'fixed', value: 1 } }] }] });
      check('"Whenever a player mills a nonland card" and (T229) "a Lhurgoyf permanent card ... other than the battlefield" are trigger:mill only; trip3: "one or more cards ... from anywhere" is too (once a batch); "... from anywhere during an opponent\'s turn" is words:trigger:mill', !mi('Whenever a player mills a nonland card, you gain 1 life.').has('words:trigger:mill') && !mi('Whenever a Lhurgoyf permanent card is put into your graveyard from anywhere other than the battlefield, you gain 1 life.').has('words:trigger:mill') && !mi('Whenever one or more cards are put into your graveyard from anywhere, you gain 1 life.').has('words:trigger:mill') && mi('Whenever one or more cards are put into your graveyard from anywhere during an opponent\'s turn, you gain 1 life.').has('words:trigger:mill'));
      check('T219: "Whenever a black card is put into an opponent\'s graveyard from anywhere" is trigger:mill only (read: colour)', !mi('Whenever a black card is put into an opponent\'s graveyard from anywhere, you gain 1 life.').has('words:trigger:mill') && mi('Whenever a black card is put into an opponent\'s graveyard from anywhere, you gain 1 life.').has('trigger:mill')); }
    check('a head read/trigger_exploits.js does not read is words:trigger:exploits', ex('Whenever an opponent exploits a creature, draw a card.').has('words:trigger:exploits')); }
  check('K5 group 2: "Skulk", "Unleash", "Afflict 3", "Graft 2", "Scavenge {4}{B}", "Transmute {1}{U}{B}" are read', ['skulk', 'unleash'].every(k => !ps(k, k[0].toUpperCase() + k.slice(1) + ' (reminder)').has('words:keyword:' + k)) && !ps('afflict', 'Afflict 3 (reminder)', '3').has('words:keyword:afflict') && !ps('graft', 'Graft 2 (reminder)', '2').has('words:keyword:graft') && !ps('scavenge', 'Scavenge {4}{B} (reminder)', '{4}{B}').has('words:keyword:scavenge') && !ps('transmute', 'Transmute {1}{U}{B} ({1}{U}{B}, Discard this card: Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. Transmute only as a sorcery.)', '{1}{U}{B}').has('words:keyword:transmute'));
  check('K5 group 2: afflict behind a sticker cost and a transmute with no reminder read are words:keyword:<name>', ps('afflict', '{TK}{TK} \u2014 Afflict 2', '2').has('words:keyword:afflict') && ps('transmute', 'Transmute {1}{U}{B}', '{1}{U}{B}').has('words:keyword:transmute'));
  check('K5 group 3: "Tribute 3" and "Jump-start" are read; a sentence naming tribute is words:keyword:tribute', !ps('tribute', 'Tribute 3 (reminder)', '3').has('words:keyword:tribute') && !ps('jump-start', 'Jump-start (reminder)').has('words:keyword:jump-start') && ps('tribute', 'Creatures you control have tribute 2.', '2').has('words:keyword:tribute'));
  check('K5 group 3: "Jump — <a line with no static>" is words:keyword:jump; "Seek out —" with no draw trigger is words:keyword:seek out', ps('jump', 'Jump \u2014 During your turn, this creature has flying.').has('words:keyword:jump') && ps('seek out', 'Seek out \u2014 Whenever you draw your second card each turn, you gain 4 life.').has('words:keyword:seek out'));
  { const br = (cond, sub) => L.partsOf({ name: 'Test K5b', keywords: new Map(), text: '', abilities: [{ kind: 'triggered', trigger: { event: 'upkeep', controller_scope: 'any' }, text: 'x', effects: [{ op: 'sacrifice_forced', target: { who: 'any', object: { types: ['creature'] } } }, { op: 'branch', condition: { text: cond }, sub: [sub || { op: 'gain_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }] }] }] });
    check('K5 branch: "If the player can\'t" / "If the player does" are read (did, that player)', !br("If the player can't").has('words:condition') && !br('If the player does').has('words:condition'));
    check('K5 branch: "unless you pay {E}{E}" holding one effect is that effect with the condition (no words:branch)', !br('unless you pay {E}{E} (two energy counters)', { op: 'sacrifice_forced', target: { who: 'you', object: { or_self: true } } }).has('words:branch'));
    check('K5 branch: an unread condition still gives words:condition', br('If the moon is full').has('words:condition')); }
  check('a plain "Bargain" line is keyword:bargain only; a sentence about it is words:keyword:bargain', !ps('bargain', 'Bargain (You may sacrifice ...)\nThis spell costs {2} less to cast if it\'s bargained.').has('words:keyword:bargain') && ps('bargain', 'Spells you cast have bargain.').has('words:keyword:bargain'));
}
{
  console.log('K3: extort / myriad / mentor / living weapon / devour / support / adapt / bolster wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const ps = (k, p, text, abilities) => L.partsOf({ name: 'Test K3', keywords: new Map([[k, p]]), text, abilities: abilities || [] });
  check('a plain "Extort" line is keyword:extort only', !ps('extort', null, 'Extort').has('words:keyword:extort') && ps('extort', null, 'Extort').has('keyword:extort'));
  check('"Myriad, myriad" is keyword:myriad only', !ps('myriad', null, 'Myriad, myriad').has('words:keyword:myriad'));
  check('"{TK}{TK} — Mentor" is words:keyword:mentor', ps('mentor', null, '{TK}{TK} \u2014 Mentor').has('words:keyword:mentor'));
  check('a plain "Living weapon" line is keyword:living weapon only', !ps('living weapon', null, 'Living weapon').has('words:keyword:living weapon'));
  check('"Devour land 3" is keyword:devour only', !ps('devour', 'land 3', 'Devour land 3').has('words:keyword:devour'));
  check('"Devour Elf 2" (a quality the reader does not know) is words:keyword:devour', ps('devour', 'Elf 2', 'Devour Elf 2').has('words:keyword:devour'));
  { const def = (k, text, abilities) => { const d = { name: 'Test K3b', keywords: new Map([[k, null]]), text, abilities, types: new Set(['creature']) }; require('../engine2/sim/read/keyword').actions(d); return d; };
    const pc = (n, extra) => Object.assign({ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: n }, target: { who: 'you' } }, extra || {});
    // (trip3: support X is read now, up to X targets with X as paid: effects.js; a line with no counters in the data stays unread)
    check('"Support X." is keyword:support only; with no counters in the data, words:keyword:support', !L.partsOf(def('support', 'Support X.', [{ kind: 'static', text: 'Support X.', effects: [pc(1, { target: { who: 'any', up_to: true } })] }])).has('words:keyword:support') && L.partsOf(def('support', 'Support X.', [{ kind: 'static', text: 'Support X.', effects: [] }])).has('words:keyword:support'));
    check('"{T}: Adapt 2." with no condition in the data: the reader adds it, keyword:adapt only', !L.partsOf(def('adapt', '{T}: Adapt 2.', [{ kind: 'activated', text: '{T}: Adapt 2.', effects: [pc(2)] }])).has('words:keyword:adapt'));
    check('"{T}: Adapt 2." with no counter effect at all is words:keyword:adapt', L.partsOf(def('adapt', '{T}: Adapt 2.', [{ kind: 'activated', text: '{T}: Adapt 2.', effects: [] }])).has('words:keyword:adapt'));
    check('"{TK}{TK} — Whenever this creature attacks, bolster 1." is words:keyword:bolster', L.partsOf(def('bolster', '{TK}{TK} \u2014 Whenever this creature attacks, bolster 1.', [{ kind: 'triggered', trigger: { event: 'attack' }, text: '{TK}{TK} \u2014 Whenever this creature attacks, bolster 1.', effects: [pc(1)] }])).has('words:keyword:bolster')); }
  check("the data's own 'Living weapon' trigger is not a trigger:etb part", !ps('living weapon', null, 'Living weapon', [{ kind: 'triggered', trigger: { event: 'etb' }, text: 'Living weapon', effects: [] }]).has('trigger:etb'));
}
{
  console.log('P39: a numbered keyword (soulshift N) with a wording read/keyword.js leaves unread gives words:keyword:soulshift');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Kodama', keywords: new Map([['soulshift', 'X']]), text: 'Soulshift X, where X is the number of Spirits you control.', abilities: [] };
  const plain = { name: 'Test Kami', keywords: new Map([['soulshift', '3']]), text: 'Soulshift 3 (When this creature dies, you may return target Spirit card with mana value 3 or less from your graveyard to your hand.)', abilities: [] };
  check('soulshift X is words:keyword:soulshift', L.partsOf(odd).has('words:keyword:soulshift'), [...L.partsOf(odd)]);
  check('soulshift 3 is plain keyword:soulshift', !L.partsOf(plain).has('words:keyword:soulshift') && L.partsOf(plain).has('keyword:soulshift'), [...L.partsOf(plain)]);
  check('so only the plain one is verified', L.cleanState(odd, new Set(['keyword:soulshift']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:soulshift']), new Set(), true) === 'verified');
}
{
  console.log('P50: cycling / kicker / flashback / buyback / madness / unearth / foretell wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const cases = [
    ['cycling', { name: 'Test Returner', keywords: new Map([['cycling', 'Return a land you control to its owner\'s hand']]), text: 'Draw a card.\nCycling—Return a land you control to its owner\'s hand.', abilities: [] }, { name: 'Test Triome', keywords: new Map([['cycling', '{3}']]), text: 'Cycling {3} ({3}, Discard this card: Draw a card.)', abilities: [] }],
    // T326: "Cycling—Sacrifice a land" (Edge of Autumn) is read now (played in sim-part-keyword-p50 and sim-part-t326)
    ['cycling', { name: 'Test Tapper', keywords: new Map([['cycling', 'Tap an untapped creature you control']]), text: 'Draw a card.\nCycling—Tap an untapped creature you control.', abilities: [] }, { name: 'Test Edge', keywords: new Map([['cycling', 'Sacrifice a land']]), text: 'Draw a card.\nCycling—Sacrifice a land.', abilities: [] }],
    ['islandcycling', { name: 'Test Odd Islander', keywords: new Map([['islandcycling', '{X}']]), text: 'Islandcycling—Exile a card from your graveyard.', abilities: [] }, { name: 'Test Islander', keywords: new Map([['islandcycling', '{2}']]), text: 'Islandcycling {2}', abilities: [] }],
    // T326: two kicker costs ("Kicker {1}{U} and/or {B}") and a kicker of parts cards.js reads are read now (below); one it does not read is still not
    ['kicker', { name: 'Test Odd Kicker', keywords: new Map([['kicker', null]]), text: 'Draw a card.\nKicker—Reveal a Dragon card from your hand.', abilities: [] }, { name: 'Test Rite', keywords: new Map([['kicker', '{5}']]), text: 'Kicker {5}\nDraw a card.', abilities: [] }],
    ['flashback', { name: 'Test Odd Screech', keywords: new Map([['flashback', null]]), text: 'Draw a card.\nFlashback—Tap X untapped white creatures you control.', abilities: [] }, { name: 'Test Looting', keywords: new Map([['flashback', '{2}{R}']]), text: 'Draw a card.\nFlashback {2}{R}', abilities: [] }],
    ['foretell', { name: 'Test Starnheim', keywords: new Map([['foretell', '{1}{W}']]), text: 'Draw a card.\nForetell {1}{W}. It costs {1} less for each Angel you control.', abilities: [] }, /* (e2: Foretell {X}{X}{W} is read now, Starnheim Unleashed) */ { name: 'Test Bolt', keywords: new Map([['foretell', '{R}']]), text: 'Draw a card.\nForetell {R}', abilities: [] }],
    ['madness', { name: 'Test Mad', keywords: new Map([['madness', null]]), text: 'Draw a card.\nMadness—Sacrifice X creatures.', abilities: [] }, { name: 'Test Temper', keywords: new Map([['madness', '{R}']]), text: 'Draw a card.\nMadness {R}', abilities: [] }],
    ['unearth', { name: 'Test Odd Unearth', keywords: new Map([['unearth', '{X}']]), text: 'Unearth {X}', abilities: [] }, { name: 'Test Gatekeeper', keywords: new Map([['unearth', '{R}']]), text: 'Unearth {R}', abilities: [] }],
    ['buyback', { name: 'Test Odd Buyback', keywords: new Map([['buyback', null]]), text: 'Draw a card.\nBuyback—Exile two cards from your hand.', abilities: [] }, { name: 'Test Whispers', keywords: new Map([['buyback', '{5}']]), text: 'Buyback {5}\nDraw a card.', abilities: [] }],
  ];
  // T213: "Flashback—Tap three untapped white creatures you control." (Battle Screech) is read now (cards.js parseOptCost tap N;
  // played at three seats in sim-part-t213-test.js): a read card, verified with its part
  { const scr = { name: 'Test Screech', keywords: new Map([['flashback', null]]), text: 'Draw a card.\nFlashback—Tap three untapped white creatures you control.', abilities: [] };
    check('flashback: "Tap three untapped white creatures you control" is read, keyword:flashback only', !L.partsOf(scr).has('words:keyword:flashback') && L.partsOf(scr).has('keyword:flashback'), [...L.partsOf(scr)]);
    check('flashback: so that card is verified', L.cleanState(scr, new Set(['keyword:flashback']), new Set(), true) === 'verified'); }
  // T326: "Kicker {1}{U} and/or {B}" (702.33b) is read (read/keyword.js costs; Game#castable and engine2/live pay each; played in
  // sim-part-t326-test.js — Stormscape Battlemage, Archangel of Wrath, Illuminate — and live-play-test.js, the person's two asks)
  // T326: a kicker of parts cards.js parseOptCost reads ("Kicker—Pay 3 life", "Kicker—Sacrifice a creature") is read: Game#castable
  // kickParts, #cast pays them (scripts/sim-part-t326-test.js plays Vayne's Treachery, Blood Tribute, Primal Growth)
  { const pk = { name: 'Test Life Kicker', keywords: new Map([['kicker', null]]), text: 'Draw a card.\nKicker—Pay 3 life.', abilities: [] };
    check('kicker: "Kicker—Pay 3 life" is read, keyword:kicker only', !L.partsOf(pk).has('words:keyword:kicker') && L.partsOf(pk).has('keyword:kicker'), [...L.partsOf(pk)]); }
  { const bm = { name: 'Test Battlemage', keywords: new Map([['kicker', '{1}{U} and/or {B}']]), text: 'Kicker {1}{U} and/or {B}', abilities: [] };
    check('kicker: "Kicker {1}{U} and/or {B}" is read, keyword:kicker only', !L.partsOf(bm).has('words:keyword:kicker') && L.partsOf(bm).has('keyword:kicker'), [...L.partsOf(bm)]);
    check('kicker: so that card is verified', L.cleanState(bm, new Set(['keyword:kicker']), new Set(), true) === 'verified'); }
  for (const [k, odd, plain] of cases) {
    check(`${k}: the unread wording is words:keyword:${k}, the plain one is not`, L.partsOf(odd).has('words:keyword:' + k) && !L.partsOf(plain).has('words:keyword:' + k) && L.partsOf(plain).has('keyword:' + k), [[...L.partsOf(odd)], [...L.partsOf(plain)]]);
    check(`${k}: so only the plain card is verified`, L.cleanState(odd, new Set(['keyword:' + k]), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:' + k]), new Set(), true) === 'verified');
  }
}
{
  console.log('P51: crew / echo / cumulative upkeep wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const cases = [
    // (t326: "Echo\u2014Discard a card." is read now: read/keyword.js echo discard, cards.js upkeep; played in sim-part-t326-test.js, Rakdos Headliner)
    ['echo', { name: 'Test Imp', keywords: new Map([['echo', 'Pay 3 life']]), text: 'Flying\nEcho\u2014Pay 3 life.', abilities: [] }, { name: 'Test Guide', keywords: new Map([['echo', '{3}{W}{W}']]), text: 'Echo {3}{W}{W}', abilities: [] }],
    ['cumulative upkeep', { name: 'Test Grunt', keywords: new Map([['cumulative upkeep', "Return a land you control to its owner's hand"]]), text: "Cumulative upkeep\u2014Return a land you control to its owner's hand.", abilities: [] }, { name: 'Test Remora', keywords: new Map([['cumulative upkeep', '{1}']]), text: 'Cumulative upkeep {1}', abilities: [] }],
    ['crew', { name: 'Test Barge', keywords: new Map([['crew', '3']]), text: 'Crew 3 for each opponent.', abilities: [] }, { name: 'Test Copter', keywords: new Map([['crew', '1']]), text: 'Flying\nCrew 1', abilities: [] }],
    // (c5: "Bestow\u2014{R}, Collect evidence 6." is read now: read/keyword.js bestow evidence, game.js castable/cast; played in sim-part-c5-test.js, Detective's Phoenix)
    // (e2: "Emerge from artifact {cost}" is read now: read/keyword.js emerge from, live/legal.js emergeFrom; played in sim-part-e2-test.js, Crabomination)
  ];
  // T192: "Sacrifice a creature" (the old odd case) is read now (act 'sac'; played in sim-part-t192-test.js): a plain keyword
  // T194: "Flip a coin" (the odd case before) is read now (act 'coin'; played in sim-part-t194-test.js), as are "Draw a card",
  // "Add {R}", "Exile the top card of your library" and "{W} or {U}": plain keywords; a payment still unread stays the odd case
  for (const [nm, p, tx] of [['Test Minotaur', 'Flip a coin', 'Cumulative upkeep\u2014Flip a coin.'], ['Test Vortex', 'Draw a card', 'Cumulative upkeep\u2014Draw a card.'], ['Test Braid', 'Add {R}', 'Cumulative upkeep\u2014Add {R}.'], ['Test Lash', 'Exile the top card of your library', 'Cumulative upkeep\u2014Exile the top card of your library.'], ['Test Owl', '{W} or {U}', 'Cumulative upkeep {W} or {U}']])
    cases.push(['cumulative upkeep', { name: 'Test Grunt2', keywords: new Map([['cumulative upkeep', "Return a land you control to its owner's hand"]]), text: "Cumulative upkeep\u2014Return a land you control to its owner's hand.", abilities: [] }, { name: nm, keywords: new Map([['cumulative upkeep', p]]), text: tx, abilities: [] }]);
  cases.push(['cumulative upkeep', { name: 'Test Grunt3', keywords: new Map([['cumulative upkeep', "Return a land you control to its owner's hand"]]), text: "Cumulative upkeep\u2014Return a land you control to its owner's hand.", abilities: [] }, { name: 'Test Gorger', keywords: new Map([['cumulative upkeep', 'Sacrifice a creature']]), text: 'Cumulative upkeep\u2014Sacrifice a creature.', abilities: [] }]);
  for (const [k, odd, plain] of cases) {
    check(`${odd.text.split('\n').pop()} is words:keyword:${k}`, L.partsOf(odd).has('words:keyword:' + k), [...L.partsOf(odd)]);
    check(`${plain.text.split('\n').pop()} is plain keyword:${k}`, !L.partsOf(plain).has('words:keyword:' + k) && L.partsOf(plain).has('keyword:' + k), [...L.partsOf(plain)]);
  }
}
{
  console.log('P51b: convoke / improvise / delve / affinity wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const cases = [
    ['affinity', { name: 'Test Widget Golem', keywords: new Map([['affinity', 'for widgets']]), text: 'Affinity for widgets', abilities: [] }, { name: 'Test Frogmite', keywords: new Map([['affinity', 'for artifacts']]), text: 'Affinity for artifacts', abilities: [] }],
    ['convoke', { name: 'Test Odd Convoke', keywords: new Map([['convoke', null]]), text: 'This spell has convoke as long as you control a Knight.', abilities: [] }, { name: 'Test Chord', keywords: new Map([['convoke', null]]), text: 'Convoke\nSearch your library.', abilities: [] }],
    ['delve', { name: 'Test Odd Delve', keywords: new Map([['delve', null]]), text: 'This spell has delve if you control a Wizard.', abilities: [] }, { name: 'Test Cruise', keywords: new Map([['delve', null]]), text: 'Delve\nDraw three cards.', abilities: [] }],
    ['improvise', { name: 'Test Odd Improvise', keywords: new Map([['improvise', null]]), text: 'This spell has improvise during your turn.', abilities: [] }, { name: 'Test Whir', keywords: new Map([['improvise', null]]), text: 'Improvise\nDraw a card.', abilities: [] }],
  ];
  for (const [k, odd, plain] of cases) {
    check(`${odd.text.split('\n')[0]} is words:keyword:${k}`, L.partsOf(odd).has('words:keyword:' + k), [...L.partsOf(odd)]);
    check(`${plain.text.split('\n')[0]} is plain keyword:${k}`, !L.partsOf(plain).has('words:keyword:' + k) && L.partsOf(plain).has('keyword:' + k), [...L.partsOf(plain)]);
  }
}
{
  console.log('P55: an explore wording read/explore.js leaves unread gives words:keyword:explore; a Map maker and a trigger head do not');
  const L = require('./playtest-card-lock');
  const ex = (t, abilities) => L.partsOf({ name: 'Test Scout', keywords: new Map([['explore', null]]), text: t, abilities: abilities || [] });
  check('an explores line no ability reads is words:keyword:explore', ex('At the beginning of combat on your turn, each Merfolk creature you control explores.').has('words:keyword:explore'));
  check('a Map token maker is keyword:explore only', !ex('When this creature enters, create a Map token. (It\'s an artifact with "{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery.")').has('words:keyword:explore'));
  const tx = t => L.partsOf({ name: 'Test Mite', keywords: new Map([['toxic', '2']]), text: t, abilities: [] });
  check('a printed "Trample, toxic 2" is keyword:toxic only; "Toxic X" is words:keyword:toxic', !tx('Trample, toxic 2').has('words:keyword:toxic') && tx('Toxic X, where X is your devotion to black').has('words:keyword:toxic'));
  const nj = t => L.partsOf({ name: 'Test Ninja', keywords: new Map([['ninjutsu', null]]), text: t, abilities: [] });
  check('"Ninjutsu {1}{U}" is keyword:ninjutsu only; a ninjutsu line with a non-mana cost is words:keyword:ninjutsu', !nj('Ninjutsu {1}{U} (reminder)').has('words:keyword:ninjutsu') && nj('Ninjutsu\u2014Sacrifice a creature.').has('words:keyword:ninjutsu'));
  const rb = t => L.partsOf({ name: 'Test Rebound', keywords: new Map([['rebound', null]]), text: t, abilities: [] });
  check('P55b: a printed "Rebound" is keyword:rebound only; rebound the card never prints as a keyword line is words:keyword:rebound', !rb('Draw a card.\nRebound (reminder)').has('words:keyword:rebound') && rb('Draw a card.\nRebound (reminder)').has('keyword:rebound') && rb('Spells you cast have rebound.').has('words:keyword:rebound'));
  check('"whenever a creature you control explores" is the trigger\'s, not the keyword\'s', !ex('Whenever a creature you control explores, put a +1/+1 counter on this creature.').has('words:keyword:explore'));
}
{
  console.log('P39b: level up / sunburst wordings read/keyword.js leaves unread give words:keyword:level up / words:keyword:sunburst');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Hexdrinker', keywords: new Map([['level up', '{1}']]), text: 'Level up {1}\nLEVEL 3-7\n4/4\nProtection from instants\nLEVEL 8+\n6/6\nProtection from everything', abilities: [] };
  const plain = { name: 'Test Student', keywords: new Map([['level up', '{W}']]), text: 'Level up {W}\nLEVEL 2-6\n3/3\nFirst strike\nLEVEL 7+\n4/4\nDouble strike', abilities: [] };
  check('protection in a striation is words:keyword:level up', L.partsOf(odd).has('words:keyword:level up'), [...L.partsOf(odd)]);
  check('plain striations are keyword:level up only', !L.partsOf(plain).has('words:keyword:level up') && L.partsOf(plain).has('keyword:level up'), [...L.partsOf(plain)]);
  check('so only the plain leveler is verified', L.cleanState(odd, new Set(['keyword:level up']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:level up']), new Set(), true) === 'verified');
  const sOdd = { name: 'Test Lux', keywords: new Map([['sunburst', null]]), text: 'Whenever you cast an artifact creature spell, it gains sunburst.', abilities: [] };
  const sPlain = { name: 'Test Myr', keywords: new Map([['sunburst', null]]), text: 'Sunburst (This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.)', abilities: [] };
  check('a sunburst only named in a sentence is words:keyword:sunburst; a printed one is not', L.partsOf(sOdd).has('words:keyword:sunburst') && !L.partsOf(sPlain).has('words:keyword:sunburst'), [[...L.partsOf(sOdd)], [...L.partsOf(sPlain)]]);
}
{
  console.log('P52: protection / landwalk wordings read/keyword.js leaves unread give words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const pOdd = { name: 'Test Dihada', keywords: new Map([['protection', 'from permanents with the chosen name']]), text: 'Protection from permanents with the chosen name', abilities: [] };   // (T326 day B: Geyadrone's corruption-counter quality is read now: table.js protHits)
  const pPlain = { name: 'Test Knight', keywords: new Map([['protection', 'from white']]), text: 'First strike, protection from white', abilities: [] };
  check('an unknown protection quality is words:keyword:protection; "protection from white" is not', L.partsOf(pOdd).has('words:keyword:protection') && !L.partsOf(pPlain).has('words:keyword:protection') && L.partsOf(pPlain).has('keyword:protection'), [[...L.partsOf(pOdd)], [...L.partsOf(pPlain)]]);
  check('so only the plain one is verified', L.cleanState(pOdd, new Set(['keyword:protection']), new Set(), true) === 'ran' && L.cleanState(pPlain, new Set(['keyword:protection', 'keyword:first strike']), new Set(), true) === 'verified');
  const wOdd = { name: 'Test Walker', keywords: new Map([['landwalk', null]]), text: 'Planeswalk', abilities: [] };
  const wPlain = { name: 'Test Wraith', keywords: new Map([['landwalk', 'Swamp'], ['swampwalk', null]]), text: 'Swampwalk', abilities: [] };
  check('a landwalk the reader does not know is words:keyword:landwalk; swampwalk is not', L.partsOf(wOdd).has('words:keyword:landwalk') && !L.partsOf(wPlain).has('words:keyword:landwalk'), [[...L.partsOf(wOdd)], [...L.partsOf(wPlain)]]);
  const rOdd = { name: 'Test Nim', keywords: new Map([['regenerate', null]]), text: '{B}: Regenerate this creature.', abilities: [], activated: [{ a: { kind: 'activated', text: '{B}: Regenerate this creature.', effects: [{ op: 'grant_ability', text: '{B}: Regenerate this creature.' }] } }] };
  check('a regeneration ability with no regenerate effect read is words:keyword:regenerate', L.partsOf(rOdd).has('words:keyword:regenerate'), [...L.partsOf(rOdd)]);
}
{
  console.log('P53: an ability word whose lines read/ability_word.js leaves unread gives words:keyword:<word>; saga chapters and the catch-all event have head readers');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Mongoose', keywords: new Map([['threshold', null]]), text: 'Threshold \u2014 This creature gets +2/+2 as long as the moon is full.', abilities: [] };
  const plain = { name: 'Test Nimble', keywords: new Map([['threshold', null]]), text: 'Threshold \u2014 This creature gets +2/+2 as long as there are seven or more cards in your graveyard.', abilities: [] };
  check('an unread threshold line is words:keyword:threshold', L.partsOf(odd).has('words:keyword:threshold') && L.partsOf(odd).has('keyword:threshold'), [...L.partsOf(odd)]);
  check('a read threshold line is keyword:threshold only', !L.partsOf(plain).has('words:keyword:threshold') && L.partsOf(plain).has('keyword:threshold'), [...L.partsOf(plain)]);
  check('so only the read one is verified', L.cleanState(odd, new Set(['keyword:threshold']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:threshold']), new Set(), true) === 'verified');
  const st = (ev, text, cond) => [...L.partsOf({ name: 'Test Saga', abilities: [{ kind: 'triggered', text, trigger: { event: ev, condition: cond ? { text: cond } : null }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
  check('a read saga chapter: trigger:saga_chapter only', st('saga_chapter', 'I, II \u2014 Draw a card.', 'I, II') === 'draw,trigger:saga_chapter', st('saga_chapter', 'I, II \u2014 Draw a card.', 'I, II'));
  check('a chapter with no number adds words:trigger:saga_chapter', st('saga_chapter', 'Whenever a chapter ability of a Saga you control triggers, draw a card.', 'a chapter ability of a Saga you control triggers') === 'draw,trigger:saga_chapter,words:trigger:saga_chapter');
  check('"whenever you roll a die" is read', st('gains_ability_word_bonus', 'Whenever you roll a die, draw a card.') === 'draw,trigger:gains_ability_word_bonus');
  // P53b: corrupted (a condition), enrage / constellation (trigger words): unread lines give words:keyword:<word>
  const cor = t => L.partsOf({ name: 'Test Apostle', keywords: new Map([['corrupted', null]]), text: t, abilities: [] });
  check('a read corrupted line is keyword:corrupted only', !cor('Corrupted \u2014 This creature has double strike as long as an opponent has three or more poison counters.').has('words:keyword:corrupted'));
  check('an unread corrupted line is words:keyword:corrupted', cor('Corrupted \u2014 This creature has double strike as long as they remain exiled.').has('words:keyword:corrupted'));
  // P53c: void / descend (conditions), converge (the colours-spent amount), strive (its cost and a target op that counts it)
  const vo = t => L.partsOf({ name: 'Test Acolyte', keywords: new Map([['void', null]]), text: t, abilities: [] });
  check('a read void line is keyword:void only', !vo('Void \u2014 At the beginning of your end step, if a nonland permanent left the battlefield this turn or a spell was warped this turn, draw a card.').has('words:keyword:void'));
  // (T326: Wail of the Forgotten's own line, "… in your graveyard as you cast this spell, choose one or more instead.", is read now)
  check('an unread descend line is words:keyword:descend', L.partsOf({ name: 'Test Wail', keywords: new Map([['descend', null]]), text: 'Descend 8 \u2014 Choose one. If eight or more permanent cards left your graveyard this turn, choose one or more instead.', abilities: [] }).has('words:keyword:descend'));
  check('a read descend line is keyword:descend only', !L.partsOf({ name: 'Test Wail', keywords: new Map([['descend', null]]), text: 'Descend 8 \u2014 Choose one. If there are eight or more permanent cards in your graveyard as you cast this spell, choose one or more instead.', abilities: [] }).has('words:keyword:descend'));
  check('a converge line with another count is words:keyword:converge', L.partsOf({ name: 'Test Archaic', keywords: new Map([['converge', null]]), text: 'Converge \u2014 When this creature enters, exile target nonland permanent an opponent controls with power less than or equal to the number of colors of mana spent to cast this creature.', abilities: [] }).has('words:keyword:converge'));
  // c5c34c (Sundering Archaic, played in sim-part-c5-test.js): the mana-value cap of the exile target is filter.js's converge eat
  check('a converge mana-value cap on a target is keyword:converge only', !L.partsOf({ name: 'Test Archaic', keywords: new Map([['converge', null]]), text: 'Converge \u2014 When this creature enters, exile target nonland permanent an opponent controls with mana value less than or equal to the number of colors of mana spent to cast this creature.', abilities: [] }).has('words:keyword:converge'));
  check('a strive line with no target op is words:keyword:strive', L.partsOf({ name: 'Test Strive', keywords: new Map([['strive', '{1}{G}']]), text: 'Strive \u2014 This spell costs {1}{G} more to cast for each target beyond the first.', abilities: [] }).has('words:keyword:strive'));
  check('an enrage line with no trigger is words:keyword:enrage', L.partsOf({ name: 'Test Raptor', keywords: new Map([['enrage', null]]), text: 'Enrage \u2014 Whenever this creature is dealt damage, draw a card.', abilities: [] }).has('words:keyword:enrage'));
  // P53d: channel (an ability from the hand), imprint, formidable, undergrowth
  check('a channel line with no ability from the hand is words:keyword:channel', L.partsOf({ name: 'Test Ronin', keywords: new Map([['channel', null]]), text: 'Channel \u2014 {1}{R}, Discard this card: Draw a card.', abilities: [] }).has('words:keyword:channel'));
  check('an imprint line as a replacement is words:keyword:imprint', L.partsOf({ name: 'Test Taxi', keywords: new Map([['imprint', null]]), text: 'Imprint \u2014 As this Vehicle enters, exile a creature card from a graveyard.', abilities: [] }).has('words:keyword:imprint'));
  check('a read formidable line is keyword:formidable only', !L.partsOf({ name: 'Test Herd', keywords: new Map([['formidable', null]]), text: 'Formidable \u2014 Whenever this creature attacks, if creatures you control have total power 8 or greater, draw a card.', abilities: [] }).has('words:keyword:formidable'));
  check('an undergrowth line that counts another card is words:keyword:undergrowth', L.partsOf({ name: 'Test Foragers', keywords: new Map([['undergrowth', null]]), text: 'Undergrowth \u2014 You gain 1 life for each land card in your graveyard.', abilities: [] }).has('words:keyword:undergrowth'));
  check('"whenever you commit a crime" adds words:trigger:gains_ability_word_bonus', st('gains_ability_word_bonus', 'Whenever you commit a crime, draw a card.') === 'draw,trigger:gains_ability_word_bonus,words:trigger:gains_ability_word_bonus');
}
{
  console.log('P47: transform / morph / disguise / manifest wordings read/keyword.js leaves unread give words:keyword:<name>; transforms / turned_face_up heads read/trigger_face.js leaves unread give words:trigger:<event>');
  const L = require('./playtest-card-lock');
  const morph = (line) => ({ name: 'Test Morph', keywords: new Map([['morph', null]]), text: line, abilities: [] });
  check('Morph {2}{U} is keyword:morph only', !L.partsOf(morph('Morph {2}{U}')).has('words:keyword:morph') && L.partsOf(morph('Morph {2}{U}')).has('keyword:morph'), [...L.partsOf(morph('Morph {2}{U}'))]);
  // T326 (Temur Charger, Dragon's Eye Savants): a coloured card revealed from the hand is a cost part (cards.js parseOptCost 'reveal';
  // sim-part-t326 rows turn them face up); a card of a creature type revealed is not
  check('Morph\u2014Reveal a blue card is keyword:morph only', !L.partsOf(morph('Morph\u2014Reveal a blue card in your hand.')).has('words:keyword:morph'), [...L.partsOf(morph('Morph\u2014Reveal a blue card in your hand.'))]);
  check('Morph\u2014Reveal a Dragon card is words:keyword:morph', L.partsOf(morph('Morph\u2014Reveal a Dragon card in your hand.')).has('words:keyword:morph'));
  // trip3 (Bane of the Living): X in a morph cost is chosen as it is turned face up (Game#faceUpX; the trigger reads it as evt.faceUpX)
  check('Morph {X}{B}{B} is keyword:morph only', !L.partsOf(morph('Morph {X}{B}{B}')).has('words:keyword:morph'), [...L.partsOf(morph('Morph {X}{B}{B}'))]);
  const dis = { name: 'Test Disguise', keywords: new Map([['disguise', null]]), text: 'Disguise {5}{R}. This cost is reduced by {1} for each instant and sorcery card in your graveyard.', abilities: [] };
  check('a reduced disguise cost is words:keyword:disguise', L.partsOf(dis).has('words:keyword:disguise'));
  const md = (text, effects) => ({ name: 'Test Dread', keywords: new Map([['manifest dread', null]]), text, abilities: [{ kind: 'triggered', text, trigger: { event: 'etb' }, effects }] });
  const pfz = { op: 'play_from_zone', keyword: 'Manifest dread', text: 'Manifest dread.', zone_from: 'library', zone_to: 'battlefield', target: { who: 'you' }, rd: { form: 'manifest', dread: true } };
  check('a manifest dread ability with a manifest effect is keyword:manifest dread only', !L.partsOf(md('When this creature enters, manifest dread.', [pfz])).has('words:keyword:manifest dread'));
  check('one with no manifest effect is words:keyword:manifest dread', L.partsOf(md('When this creature enters, manifest dread twice.', [{ op: 'draw', text: 'x', rd: { form: 'x' } }])).has('words:keyword:manifest dread'));
  const st = (ev, text) => [...L.partsOf({ name: 'Test Face', abilities: [{ kind: 'triggered', text, trigger: { event: ev }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] })].sort().join(',');
  check('"when this creature is turned face up" (filed as transforms) is read', st('transforms', 'When this creature is turned face up, draw a card.') === 'draw,trigger:transforms');
  check('"whenever a permanent you control is turned face up" is read', st('turned_face_up', 'Whenever a permanent you control is turned face up, draw a card.') === 'draw,trigger:turned_face_up');
  check('"when equipped creature transforms" is read', st('transforms', 'When equipped creature transforms, draw a card.') === 'draw,trigger:transforms');
  // (T326: "a permanent you control transforms or a permanent you control enters transformed" is read, read/trigger_face.js entersTf,
  // played in scripts/sim-part-t326-test.js Corruption of Towashi; "this creature enters transformed" alone is still not)
  check('"transforms or enters transformed" (the same subject twice) is read', st('transforms', 'Whenever a permanent you control transforms or a permanent you control enters transformed, draw a card.') === 'draw,trigger:transforms');
  check('"this creature enters transformed" adds words:trigger:transforms', st('transforms', 'Whenever this creature enters transformed, draw a card.') === 'draw,trigger:transforms,words:trigger:transforms');
  // (c5: "another <sub> you control enters and whenever … is turned face up" is read: read/trigger_face.js hears both, played in
  // scripts/sim-part-c5-test.js Projektor Inspector; another first head is still not)
  check('"enters and whenever … is turned face up" is read', st('turned_face_up', 'Whenever another Detective you control enters and whenever a Detective you control is turned face up, draw a card.') === 'draw,trigger:turned_face_up');
  check('two heads joined by "and whenever" (an attack first) add words:trigger:turned_face_up', st('turned_face_up', 'Whenever a creature you control attacks and whenever a Detective you control is turned face up, draw a card.') === 'draw,trigger:turned_face_up,words:trigger:turned_face_up');
}
{
  console.log('P49: a predefined-token keyword (treasure, food, investigate, amass, incubate) with a sentence read/keyword.js leaves unread gives words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Dragon', keywords: new Map([['treasure', null]]), text: 'Treasures you control have "{T}, Sacrifice this artifact: Add three mana of any one color."', abilities: [] };
  const gold = { name: 'Test Goldspan', keywords: new Map([['treasure', null]]), text: 'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."', abilities: [] };
  check('T23: Goldspan Dragon\'s two-mana Treasure grant is read', !L.partsOf(gold).has('words:keyword:treasure') && L.partsOf(gold).has('keyword:treasure'), [...L.partsOf(gold)]);
  const plain = { name: 'Test Dispute', keywords: new Map([['treasure', null]]), text: 'Draw two cards and create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")', abilities: [] };
  const am = { name: 'Test Goblin', keywords: new Map([['amass', null]]), text: 'Armies you control have trample.', abilities: [] };
  check('a Treasure-granting sentence is words:keyword:treasure', L.partsOf(odd).has('words:keyword:treasure') && L.partsOf(odd).has('keyword:treasure'), [...L.partsOf(odd)]);
  check('create a Treasure token is plain keyword:treasure', !L.partsOf(plain).has('words:keyword:treasure') && L.partsOf(plain).has('keyword:treasure'), [...L.partsOf(plain)]);
  check('"Armies you control have trample" is words:keyword:amass', L.partsOf(am).has('words:keyword:amass'), [...L.partsOf(am)]);
  check('so only the plain one is verified', L.cleanState(odd, new Set(['keyword:treasure']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:treasure']), new Set(), true) === 'verified');
  // T41: a Food grant / a tap-Foods cost is the keyword's only where the card data holds that grant_ability / that cost
  const fg = { name: 'Test Pizza', keywords: new Map([['food', null]]), text: 'Foods you control have "{T}: Add {G}."', abilities: [{ kind: 'static', effects: [{ op: 'grant_ability', text: '{T}: Add {G}.' }] }] };
  const fn = { name: 'Test Pizza2', keywords: new Map([['food', null]]), text: 'Foods you control have "{T}: Add {G}."', abilities: [] };
  const ft = { name: 'Test Cabbage', keywords: new Map([['food', null]]), text: 'Tap two untapped Foods you control: Add one mana of any color.', abilities: [{ kind: 'mana', cost: { other: 'Tap two untapped Foods you control' }, effects: [{ op: 'add_mana' }] }] };
  check('T41: a Food grant the data holds as grant_ability is the keyword\'s', !L.partsOf(fg).has('words:keyword:food'), [...L.partsOf(fg)]);
  check('T41: the same sentence with no grant_ability stays words:keyword:food', L.partsOf(fn).has('words:keyword:food'), [...L.partsOf(fn)]);
  check('T41: "Tap two untapped Foods you control:" held as the cost is the keyword\'s', !L.partsOf(ft).has('words:keyword:food'), [...L.partsOf(ft)]);
}
{
  console.log('P40: a keyword whose words read/keyword.js leaves unread (plot with no plot cost, backup granting a static) gives words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const odd = { name: 'Test Interrupter', keywords: new Map([['plot', null]]), text: 'When this creature enters, exile target spell. It becomes plotted.', abilities: [] };
  const plain = { name: 'Test Robber', keywords: new Map([['plot', '{1}{R}']]), text: 'Plot {1}{R} (You may pay {1}{R} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plotting is a special action.)', abilities: [] };
  const bk = { name: 'Test Negotiator', keywords: new Map([['backup', '1']]), text: 'Backup 1\nPlayers can\'t gain life.', abilities: [], triggers: [], activated: [] };
  check('plot with no cost line is words:keyword:plot', L.partsOf(odd).has('words:keyword:plot'), [...L.partsOf(odd)]);
  check('Plot {1}{R} is plain keyword:plot', !L.partsOf(plain).has('words:keyword:plot') && L.partsOf(plain).has('keyword:plot'), [...L.partsOf(plain)]);
  check('backup granting a static ability is words:keyword:backup', L.partsOf(bk).has('words:keyword:backup'), [...L.partsOf(bk)]);
  check('so only the plain one is verified', L.cleanState(odd, new Set(['keyword:plot']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['keyword:plot']), new Set(), true) === 'verified');
  // P40b: the data's keyword 'role token' is the part keyword:role; a Role sentence read/keyword.js leaves unread gives words:keyword:role
  const rOdd = { name: 'Test Antics', keywords: new Map([['role token', null]]), text: 'For each creature your opponents control, create a Cursed Role token attached to that creature.', abilities: [] };
  const rPlain = { name: 'Test Troll', keywords: new Map([['role token', null]]), text: 'When this creature enters, create a Monster Role token attached to it. (Enchanted creature gets +1/+1 and has trample.)', abilities: [] };
  check('one Role for each creature your opponents control is read now (e2, Asinine Antics): plain keyword:role', !L.partsOf(rOdd).has('words:keyword:role') && L.partsOf(rOdd).has('keyword:role'), [...L.partsOf(rOdd)]);
  check('a Role attached to it is plain keyword:role (not keyword:role token)', !L.partsOf(rPlain).has('words:keyword:role') && L.partsOf(rPlain).has('keyword:role') && !L.partsOf(rPlain).has('keyword:role token'), [...L.partsOf(rPlain)]);
  // craft: the materials read, or words:keyword:craft; the data's own spelled-out craft ability counts under keyword:craft only
  const cOdd = { name: 'Test Altar', keywords: new Map([['craft', null]]), text: 'Craft with a creature that has flying {3}', abilities: [] };
  const own = { kind: 'activated', text: 'Craft with artifact {2}{U}', cost: { mana: '{2}{U}', other: 'Exile this artifact, Exile another artifact you control or an artifact card from your graveyard' }, effects: [{ op: 'transform_flip', rd: { unread: 'x' } }] };
  const cPlain = { name: 'Test Needle', keywords: new Map([['craft', null]]), text: 'Craft with artifact {2}{U}', abilities: [own] };
  check('craft with unread materials is words:keyword:craft', L.partsOf(cOdd).has('words:keyword:craft'), [...L.partsOf(cOdd)]);
  check('Craft with artifact is plain keyword:craft and its data copy adds nothing', !L.partsOf(cPlain).has('words:keyword:craft') && L.partsOf(cPlain).has('keyword:craft') && !L.partsOf(cPlain).has('words:transform_flip') && !L.partsOf(cPlain).has('activated'), [...L.partsOf(cPlain)]);
}
{
  console.log('a card-level restriction whose words read/restriction.js leaves unread keeps the card out of verified (P44)');
  const L = require('./playtest-card-lock');
  const kw = new Map();
  const odd = { name: 'Test Crab', keywords: kw, text: "This creature enters tapped if it's a full moon.", abilities: [], restrictions: [{ kind: 'enters_tapped', text: "This creature enters tapped if it's a full moon." }] };
  const plain = { name: 'Test Vale', keywords: kw, text: 'This land enters tapped.', abilities: [], restrictions: [{ kind: 'enters_tapped', text: 'This land enters tapped.' }] };
  check('an unread card restriction adds the part words:restriction:<kind>', L.partsOf(odd).has('words:restriction:enters_tapped') && L.partsOf(odd).has('restriction:enters_tapped'), [...L.partsOf(odd)]);
  check('a read one does not', !L.partsOf(plain).has('words:restriction:enters_tapped') && L.partsOf(plain).has('restriction:enters_tapped'), [...L.partsOf(plain)]);
  check('so the unread card is not verified even when restriction:enters_tapped is, and the read one is', L.cleanState(odd, new Set(['restriction:enters_tapped']), new Set(), true) === 'ran' && L.cleanState(plain, new Set(['restriction:enters_tapped']), new Set(), true) === 'verified');
}
{
  console.log('an additional or alternative cost line read/cost.js leaves unread keeps the card out of verified (P32)');
  const L = require('./playtest-card-lock');
  const kw = new Map();
  // (c5: "discard your hand" is read now (Kaervek's Spite, read/cost.js hand; rows in scripts/sim-part-c5-test.js): an unread wording instead)
  const oddA = { name: 'Test Lark', keywords: kw, text: 'As an additional cost to cast this spell, discard two cards with the same name.', abilities: [], additional: [{ kind: 'discard', n: 2, text: 'As an additional cost to cast this spell, discard two cards with the same name.' }] };
  // T135: "discard a card at random" is read now (Game#cast: the game's rng picks; scripts/sim-part-t135-test.js plays it)
  const randA = { name: 'Test Losses', keywords: kw, text: 'As an additional cost to cast this spell, discard a card at random.', abilities: [], additional: [{ kind: 'discard', n: 1, text: 'As an additional cost to cast this spell, discard a card at random.' }] };
  const plainA = { name: 'Test Rites', keywords: kw, text: 'As an additional cost to cast this spell, sacrifice a creature.', abilities: [], additional: [{ kind: 'sacrifice', n: 1, what: { types: ['creature'], controller: 'you' }, text: 'As an additional cost to cast this spell, sacrifice a creature.' }] };
  const oddB = { name: 'Test Mayhem', keywords: kw, text: 'Mayhem {1}{R}', abilities: [], alternative: [{ name: 'mayhem', cost: '{1}{R}', text: 'Mayhem {1}{R}' }] };   // (surge is run since POOLA: mayhem is not)
  const plainB = { name: 'Test Will', keywords: kw, text: '', abilities: [], alternative: [{ name: 'substitute_cost', pay: [{ kind: 'pay_life', n: 1 }, { kind: 'exile_from_hand', n: 1, what: { colors: ['U'], other: true, zone: 'hand', controller: 'you' } }], text: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost." }] };
  check('an unread additional cost line adds the part words:cost:additional', L.partsOf(oddA).has('words:cost:additional') && L.partsOf(oddA).has('cost:additional'), [...L.partsOf(oddA)]);
  check('a read one does not', !L.partsOf(plainA).has('words:cost:additional') && L.partsOf(plainA).has('cost:additional'), [...L.partsOf(plainA)]);
  check('"discard a card at random" is read (T135) and verified with cost:additional', !L.partsOf(randA).has('words:cost:additional') && L.cleanState(randA, new Set(['cost:additional']), new Set(), true) === 'verified', [...L.partsOf(randA)]);
  check('an unread alternative cost line adds the part words:cost:alternative', L.partsOf(oddB).has('words:cost:alternative'), [...L.partsOf(oddB)]);
  check('a read one does not (Force of Will)', !L.partsOf(plainB).has('words:cost:alternative') && L.partsOf(plainB).has('cost:alternative'), [...L.partsOf(plainB)]);
  const vp = new Set(['cost:additional', 'cost:alternative']);
  check('so the unread cards are not verified even when the cost parts are, and the read ones are', L.cleanState(oddA, vp, new Set(), true) === 'ran' && L.cleanState(oddB, vp, new Set(), true) === 'ran' && L.cleanState(plainA, vp, new Set(), true) === 'verified' && L.cleanState(plainB, vp, new Set(), true) === 'verified');
}
{
  console.log('P46: a keyword action (mill / scry / surveil) whose words the part readers leave unread gives words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const mk = (name, kw, text, op, own) => { const a = { kind: 'static', text, effects: [{ op, text: own, n: { kind: 'fixed', value: 2 }, target: { who: 'you' } }] }; return { name, keywords: new Map([[kw, null]]), text, abilities: [a], statics: [{ a }] }; };
  const odd = mk('Test Morality', 'mill', 'Exchange your graveyard and library. Then mill a card.', 'mill', 'exchange your graveyard and library');
  const plain = mk('Test Note', 'mill', 'Mill two cards, then draw a card.', 'mill', 'mill two cards');
  const sOdd = mk('Test Owl', 'scry', 'Look at the top four cards of target player\'s library, then exchange them with your hand.', 'scry', 'look at the top four cards of target player\'s library, then exchange them with your hand');
  const sPlain = mk('Test Opt', 'scry', 'Scry 2.', 'scry', 'scry 2');
  const vOdd = mk('Test Lantern', 'surveil', 'Each opponent may look at an additional two cards each time you surveil.', 'surveil', 'each opponent may look at an additional two cards each time you surveil');
  const vPlain = mk('Test Consider', 'surveil', 'Surveil 2.', 'surveil', 'surveil 2');
  for (const [o, p, k] of [[odd, plain, 'mill'], [sOdd, sPlain, 'scry'], [vOdd, vPlain, 'surveil']]) {
    check(`${k}: an unread wording is words:keyword:${k}`, L.partsOf(o).has('words:keyword:' + k) && L.partsOf(o).has('keyword:' + k), [...L.partsOf(o)]);
    check(`${k}: a read one is plain keyword:${k}`, !L.partsOf(p).has('words:keyword:' + k) && L.partsOf(p).has('keyword:' + k), [...L.partsOf(p)]);
    check(`${k}: so only the read one is verified`, L.cleanState(o, new Set(['keyword:' + k, k]), new Set(), true) === 'ran' && L.cleanState(p, new Set(['keyword:' + k, k]), new Set(), true) === 'verified', [L.cleanState(o, new Set(['keyword:' + k, k]), new Set(), true), L.cleanState(p, new Set(['keyword:' + k, k]), new Set(), true), [...L.partsOf(p)]]);
  }
}
// The lock reads only the house decks the card pass seats (lib/playtest/decks.js housePoolFirst), not the whole pool: they
// must be the very snapshots the whole pool's first ones by name are, whatever the files' order, with an unreadable deck
// skipped and decks of the same name in file order. (Card rows from the sim fixtures; no database.)
async function poolTests() {
  console.log('the lock\'s sparring decks');
  const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
  const D = require('../lib/playtest/decks');
  const CP = require('../lib/playtest/card-pass');
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'engine2', 'sim', 'fixtures', 'talrand-spellslinger.json'), 'utf8'));
  const cmd = fx.cards.find(c => c.commander);
  const rows = new Map(fx.cards.filter(c => c.row).map(c => [c.row.name, Object.assign({}, c.row, { ir_json: c.ir ? JSON.stringify(c.ir) : null, status: 'valid' })]));
  let asked = 0, broken = false;
  const db = { async query(sql, p) { if (broken) throw new Error('no database'); if (/LIKE \?/.test(sql)) return [[]]; asked++; return [[].concat(p[0]).map(n => rows.get(n)).filter(Boolean)]; } };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-lockpool-'));
  const house = path.join(tmp, 'house'); fs.mkdirSync(house);
  const list = (name, extra) => ({ name, commander: cmd.name, cards: [{ name: cmd.name, qty: 1 }, { name: 'Island', qty: extra ? 98 : 99 }].concat(extra ? [{ name: extra, qty: 1 }] : []) });
  const put = (f, d) => fs.writeFileSync(path.join(house, f + '.json'), JSON.stringify(d));
  put('a', list('Zed')); put('b', list('Alpha')); put('c', list('Mid')); put('d', list('Beta', 'No Such Card At All')); put('e', list('Mid')); put('weak-f', list('Aaa')); put('g', list('Yak'));
  try {
    D._setPaths({ houseDir: house });
    const byName = (a, b) => String(a.name || a.commander).localeCompare(String(b.name || b.commander));
    const whole = (await D.housePoolSnapshots(db, { all: true })).slice().sort(byName);   // as cardPassRecords sorts it
    check('the whole pool: every readable house deck, the unreadable one left out', whole.length === 6 && whole.every(s => s.origin === 'house') && !whole.some(s => s.slug === 'd'), whole.map(s => s.slug));
    check('the card pass seats three', CP.SPARRING_SEATS === 3, CP.SPARRING_SEATS);
    asked = 0;
    const first = await D.housePoolFirst(db, CP.SPARRING_SEATS);
    check('the first three by name: the weak list, then file b, then the first of the two decks named Mid', !!first && first.map(s => s.slug).join(',') === 'weak-f,b,c', first && first.map(s => s.slug));
    let same = !!first; try { assert.deepStrictEqual(first, whole.slice(0, CP.SPARRING_SEATS)); } catch (_) { same = false; }
    check('…the same snapshots the whole pool gives, weak mark and all', same && first[0].weak === true && !('weak' in first[1]));
    check('…as new objects each call (a deck\'s process shares nothing)', first[0] !== whole[0] && first[0].cards !== whole[0].cards);
    check('…reading only the decks up to the third readable one (four of seven)', asked === 4, asked);
    for (const n of [1, 2, 4, 6]) { const got = await D.housePoolFirst(db, n); let ok = !!got; try { assert.deepStrictEqual(got, whole.slice(0, n)); } catch (_) { ok = false; } check(`the first ${n}: the whole pool's first ${n}`, ok, got && got.map(s => s.slug)); }
    // the lock seats a PINNED list (decks.js lockSparring): the same snapshots by slug, and a pinned deck that cannot be seated throws
    let pinned = null; try { pinned = await D.lockSparring(db, ['weak-f', 'b', 'c']); } catch (_) { /* checked below */ }
    let pinSame = !!pinned; try { assert.deepStrictEqual(pinned, first); } catch (_) { pinSame = false; }
    check('pinned sparring: the very snapshots the first three by name are, weak mark and all', pinSame, pinned && pinned.map(s => s.slug));
    const throws = async slugs => { try { await D.lockSparring(db, slugs); return false; } catch (_) { return true; } };
    check('pinned sparring: a pinned deck the static pass cannot read throws (no fallback)', await throws(['b', 'd']));
    check('pinned sparring: a pinned deck file that is missing throws', await throws(['b', 'no-such-deck']));
    check('pinned sparring: the lock\'s list is the three fixed decks', D.LOCK_SPARRING.join(',') === 'edhrec-animpakal-gnomes,chulane-blink,edgar-vampires', D.LOCK_SPARRING);
    check('more seats than readable decks: not told this way (the caller reads the whole pool)', await D.housePoolFirst(db, 7) === null);
    broken = true;
    check('a database that fails: not told this way either', await D.housePoolFirst(db, 3) === null);
    broken = false;
    fs.writeFileSync(path.join(house, 'h.json'), '{ not json');
    check('a house deck file that cannot be read: not told this way (the whole pool decides, as before)', await D.housePoolFirst(db, 3) === null);
  } finally {
    D._setPaths({ houseDir: path.join(__dirname, '..', 'engine2', 'fixtures', 'decks') });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // the order the lock starts its decks in: the account's first, then the house decks with the most cards; ties keep their order
  const size = s => ({ a: 60, b: 80, c: 80, d: 70 })[s];
  const order = L.longestFirst(['a', 'b', 'owner:1:x', 'c', 'owner:1:y', 'd'], size);
  check('longest first, no deck timed yet: the account\'s decks, then by size, ties in their order', order.join(',') === 'owner:1:x,owner:1:y,b,c,d,a', order);
  const timed = L.longestFirst(['a', 'b', 'owner:1:x', 'c', 'owner:1:y', 'd'], size, { a: 900000, b: 15000, 'owner:1:x': 30000, c: 15000, zz: 5 });
  check('…with the last run\'s times: decks never timed first, then the longest', timed.join(',') === 'owner:1:y,d,a,owner:1:x,b,c', timed);
  check('…every deck still there, once, whatever the times say', L.longestFirst(['b', 'a', 'c'], () => 0, { a: -1, b: 'x', c: null }).join(',') === 'b,a,c');
}
// The decks the lock leaves out (LOCK_SKIP: too slow to check) must not be anyone's sparring opponent either (Will, 11 Dec).
// The card pass seats the first SPARRING_SEATS house decks by name; each skipped deck must sort well after them
// (a margin of 5, so a few unreadable decks ahead of it cannot move it into the seats).
{
  const fs = require('fs'), path = require('path');
  const HD = path.join(__dirname, '..', 'engine2', 'fixtures', 'decks');
  const key = d => String(d.name || (d.commander && (d.commander.name || d.commander)) || '');
  const names = fs.readdirSync(HD).filter(f => f.endsWith('.json')).map(f => ({ slug: f.replace(/\.json$/, ''), k: key(JSON.parse(fs.readFileSync(path.join(HD, f), 'utf8'))) }));
  names.sort((a, b) => a.k.localeCompare(b.k));
  const seats = require('../lib/playtest/card-pass').SPARRING_SEATS;
  for (const s of L.LOCK_SKIP) { const i = names.findIndex(n => n.slug === s); check(`left out of the lock, never a sparring opponent: ${s}`, i >= seats + 5, { rank: i, seats }); }
}
{
  console.log('P55c: the data keyword double (701.10) is read when every ability naming doubling holds a doubling another part reads; else words:keyword:double');
  const L = require('./playtest-card-lock');
  const ab = (text, effects) => ({ kind: 'activated', text, cost: '{3}', effects });
  const oddA = ab('{3}, {T}: Double the amount of each type of unspent mana you have.', [{ op: 'add_mana', text: 'Double the amount of each type of unspent mana you have.' }]);
  const plainA = ab('{2}: Double target creature\'s power until end of turn.', [{ op: 'pump', text: '', rd: { key: 'k', double: { power: true, toughness: false, scope: 'one', k: 1 } } }]);
  const odd = { name: 'Test Cube', keywords: new Map([['double', null]]), text: oddA.text, abilities: [oddA], activated: [{ a: oddA }] };
  const plain = { name: 'Test Fury', keywords: new Map([['double', null]]), text: plainA.text, abilities: [plainA], activated: [{ a: plainA }] };
  check('mana doubling (no reader) is words:keyword:double', L.partsOf(odd).has('words:keyword:double') && L.partsOf(odd).has('keyword:double'), [...L.partsOf(odd)]);
  check('a pump that doubles power is plain keyword:double', !L.partsOf(plain).has('words:keyword:double') && L.partsOf(plain).has('keyword:double'), [...L.partsOf(plain)]);
}
{
  console.log('K2: entwine / splice / overload / escape / disturb / dash / encore / embalm / blitz: an unread cost line gives words:keyword:<name>');
  const L = require('./playtest-card-lock');
  const mk = (name, k, line) => ({ name, keywords: new Map([[k, null]]), text: line, abilities: [], statics: [] });
  // (T326: a plain overload cost with X, Street Spasm's "Overload {X}{X}{R}{R}", is read now: the unread case adds a non-mana part)
  const CASES = [['escape', 'Escape—{2}{B}, Exile any number of other cards from your graveyard with total mana value 10 or greater.' /* (Nethergoyf's types wording is read now: e2) */, 'Escape—{3}{B}{B}, Exile four other cards from your graveyard.'],
    ['overload', 'Overload {X}{X}{R}{R}, Discard a card.', 'Overload {6}{U}'], ['blitz', 'Blitz—{2}{R}, Exile a creature card from your graveyard.', 'Blitz—{2}{B}{B}, Pay 2 life.'],
    ['entwine', 'Entwine {X}', 'Entwine—Sacrifice two lands.'], ['splice', 'Splice onto Arcane—Discard two cards and pay {X}.', 'Splice onto Arcane {1}{R}'],
    ['dash', 'Dash {X}{R}', 'Dash {1}{R}'], ['disturb', 'Disturb {X}', 'Disturb {1}{W}'], ['encore', 'Encore—{X}, Exile a creature card.', 'Encore {5}{R}'], ['embalm', 'Embalm—{1}, Exile a creature card from your graveyard.', 'Embalm {W}']];
  for (const [k, oddLine, plainLine] of CASES) {
    const o = mk('Test Odd ' + k, k, oddLine), p = mk('Test Plain ' + k, k, plainLine);
    check(`${k}: an unread wording is words:keyword:${k}`, L.partsOf(o).has('words:keyword:' + k) && L.partsOf(o).has('keyword:' + k), [...L.partsOf(o)]);
    check(`${k}: a read one is plain keyword:${k}`, !L.partsOf(p).has('words:keyword:' + k) && L.partsOf(p).has('keyword:' + k), [...L.partsOf(p)]);
  }
}
// T39: a transforming card's back face and a prepare card's spell are played (Game#transform, Game#castPrepared): their
// parts are the card's (an unread "as this transforms" replacement on the back face kept Sephiroth's emblem silent)
{
  const face = abilities => ({ name: 'Back', keywords: new Map(), abilities, restrictions: [], additional: [], alternative: [] });
  const front = { name: 'Front', keywords: new Map(), restrictions: [], additional: [], alternative: [], abilities: [{ kind: 'triggered', trigger: { event: 'etb' }, effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' }] }] };
  const odd = { kind: 'replacement', replaces: { event: 'transforms' }, text: 'As this creature transforms into Back, it becomes a copy of a creature card exiled with it.', effects: [{ op: 'clone' }] };
  check('T39: a back face\'s parts are the card\'s (words:replacement from an unread back-face replacement)', L.partsOf(Object.assign({}, front, { backDef: face([odd]) })).has('words:replacement') && !L.partsOf(front).has('words:replacement'), [...L.partsOf(Object.assign({}, front, { backDef: face([odd]) }))]);
  check('T39: a prepared spell\'s parts are the card\'s', L.partsOf(Object.assign({}, front, { prepDef: face([{ kind: 'static', effects: [{ op: 'search_library', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Search your library for a card, put that card into your hand, then shuffle.' }] }]) })).has('search_library'));
  // read/trigger_leave.js: a qualifier its last-known check does not test is unread, never ignored
  const TL = require('../engine2/sim/read/trigger_leave');
  const dies = t => TL.read({ a: { kind: 'triggered', trigger: { event: 'dies' }, text: t, effects: [] } }, { name: 'X' });
  check('T39: "with power or toughness 1 or less" dies is read (Arnyn)', !dies('Whenever a creature you control with power or toughness 1 or less dies, you gain 1 life.').unread, dies('Whenever a creature you control with power or toughness 1 or less dies, you gain 1 life.'));
  check('T39: "with power equal to its toughness" dies is read and tested', (r => !r.unread && JSON.stringify(r).includes('pEqT'))(dies('Whenever a creature you control with power equal to its toughness dies, you gain 1 life.')));
}
// T90: a gap the card pass recorded while trying a card under its token's name (card-pass `played`) is found for the card
{
  const played = new Map([['Goblin Maker', new Set(['Goblin token: token ability: Creatures you control attack each combat if able.'])]]);
  check('T90: a play gap kept under the card is found by its name', !!L.playGapOf(played, 'Goblin Maker', { name: 'Goblin Maker' }));
  check('T90: a double-faced card\'s play gap is found by its front face', !!L.playGapOf(new Map([['Front', new Set(['x'])]]), 'Front // Back', { name: 'Front // Back' }));
  { const d = require('../engine2/sim/cards').tokenDef({ name: 'Blood', types: 'Artifact — Blood', abilities_text: '{1}, {T}, Discard a card, Sacrifice this token: Draw a card.' });
    check('T90: a Blood token whose data spells out its text is the predefined Blood (no token-ability gap)', !d.unmodelledText && d.abilities.length === 1 && d.abilities[0].cost.discard === 1, d.unmodelledText); }
  check('T90: no play gap, no flag', !L.playGapOf(played, 'Other', { name: 'Other' }) && !L.playGapOf(null, 'Goblin Maker', null));
}
poolTests().catch(e => { failed++; console.log('FAIL the lock\'s sparring decks: ' + ((e && e.stack) || e)); }).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
