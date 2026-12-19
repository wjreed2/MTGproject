#!/usr/bin/env node
'use strict';
// Part test T237 (14 Dec, play faults earlier agents left): rows played on the three-seat table of scripts/sim-seat-harness.js.
// Real cards; card rows + IR in scripts/fixtures/parts/t237-cards.json.
//   different players  "… target creatures / artifacts controlled by different players" (Protector of the Wastes, Lagrella,
//                      Chaos Mutation): filter.js passes each object; effects.js diffCtl keeps one target per controller
//                      (the first pick stands). Before, the filter skipped every object and nothing was exiled.
//   their library      "deals combat damage to a player, … the top card(s) of their library" (Kotis, Dream-Thief's Bandana):
//                      the damaged player only (read/reveal.js evtPlayerHead, read/exile.js 'that'); the reading check no
//                      longer flags it as an invented target (playtest-reading-check.js eventPlayer theirOf)
//   chosen creature    "The chosen creature gains indestructible" (Dauntless Bodyguard): read since T326 day C (17 Dec) as the
//                      choice it made as it entered (read/grant_keyword.js chosenPerm, Game#_entered own_creature; played in
//                      scripts/sim-part-t326-test.js); before that the grant was unread (a detector: it once gave it to nothing)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t237-cards.json')).cards;
const RC = require('./playtest-reading-check');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const ALL = cards.map(c => c.name).concat(['Hill Giant x3', 'Walking Corpse x3']);
const table = ai => mk({ me: ALL, op: ALL, op2: ALL }, { ai, cards });
const exiled = (H, seats) => seats.flatMap(s => H.G(s).you.exile.filter(c => c.zone === 'exile').map(c => s + ':' + c.def.name));

console.log('controlled by different players');
row('Protector of the Wastes', () => {
  const H = table(true);
  for (const s of ['op', 'op2']) { H.put(s + ':Sol Ring'); H.put(s + ':Darksteel Relic'); }
  H.cast('me:Protector of the Wastes');
  const ex = exiled(H, ['op', 'op2']), per = ['op', 'op2'].map(s => ex.filter(x => x.startsWith(s + ':')).length);
  check('Protector: something exiled', ex.length >= 1, H.log(/exile|chosen/i, 8));
  check('Protector: at most one of each player\'s', per.every(n => n <= 1), ex);
  check('Protector: no gaps', H.skips().length === 0, H.skips());
});
row('Lagrella, the Magpie', () => {
  const H = table(true);
  for (const s of ['op', 'op2']) { H.put(s + ':Hill Giant'); H.put(s + ':Walking Corpse'); }
  H.cast('me:Lagrella, the Magpie');
  const ex = exiled(H, ['op', 'op2']);
  check('Lagrella: exiles an opponent\'s creature', ex.length >= 1, H.log(/exile/i, 8));
  check('Lagrella: at most one of each player\'s', ['op', 'op2'].every(s => ex.filter(x => x.startsWith(s + ':')).length <= 1), ex);
  check('Lagrella: the filter is read (no "filter:" gap)', !H.skips().some(x => /filter: controlled by different players/.test(x)), H.skips());
});
row('Chaos Mutation', () => {
  const H = table(true);
  for (const s of ['op', 'op2']) { H.put(s + ':Hill Giant'); H.put(s + ':Walking Corpse'); }
  H.cast('me:Chaos Mutation');
  const ex = exiled(H, ['op', 'op2']).filter(x => /Hill Giant|Walking Corpse/.test(x));
  check('Chaos Mutation: exiles', ex.length >= 1, H.log(/exile|reveal/i, 8));
  // (its own targets: the creatures its reveal puts onto the battlefield can exile more on their own, Lagrella, the Magpie in this deck)
  const own = (H.log(/^\[1\]\s+targeting /, 30)[0] || '').replace(/^\[1\]\s+targeting /, '').split(', ');
  check('Chaos Mutation: at most one of each player\'s', ['op', 'op2'].every(s => own.filter(x => x.startsWith(s + "'s ")).length <= 1) && own.filter(Boolean).length >= 1, [own, ex]);
  check('Chaos Mutation: no different-players gap', !H.skips().some(x => /different players/.test(x)), H.skips());
});

console.log('their library = the damaged player');
const sizes = H => ['op', 'op2'].map(s => H.G(s).you.library.length);
row('Kotis, the Fangkeeper', () => {
  const H = table(false);
  H.put('me:Kotis, the Fangkeeper'); const [a0, b0] = sizes(H);
  H.turn('me', { attack: [['me:Kotis, the Fangkeeper', 'op2']] });
  const [a1, b1] = sizes(H);
  check('Kotis: op2 dealt 2', H.G('op2').you.life === 38, H.life());
  check('Kotis: two of op2\'s library exiled', b0 - b1 === 2, [b0, b1, H.log(/exile/i, 4)]);
  check('Kotis: op\'s library untouched', a0 === a1, [a0, a1]);
  check('Kotis: no gaps', H.skips().length === 0, H.skips());
});
row('Dream-Thief\'s Bandana', () => {
  const H = table(false);
  H.put('me:Hill Giant'); H.put('me:Dream-Thief\'s Bandana');
  H.ref('me:Dream-Thief\'s Bandana').o.attachedTo = H.ref('me:Hill Giant').o;
  const [a0, b0] = sizes(H);
  H.turn('me', { attack: [['me:Hill Giant', 'op2']] });
  const [a1, b1] = sizes(H);
  check('Bandana: one card of op2\'s library exiled', b0 - b1 === 1, [b0, b1, H.log(/look|exile/i, 4)]);
  check('Bandana: op\'s library untouched', a0 === a1, [a0, a1]);
  check('Bandana: face down', H.G('op2').you.exile.some(c => c.faceDown || c.exiledFaceDown || c.fd) || H.log(/face down/, 4).length > 0, H.log(/exile/i, 4));
  check('Bandana: no gaps', H.skips().length === 0, H.skips());
});
row('reading check', () => {
  const KO = 'Whenever Kotis deals combat damage to a player, exile the top X cards of their library, where X is the amount of damage dealt.';
  const BD = "Whenever equipped creature deals combat damage to a player, look at the top card of their library, then exile it face down.";
  for (const [nm, t, effs] of [['Kotis', KO, [{ op: 'exile', target: { who: 'target_opponent' }, text: 'exile the top X cards of their library, where X is the amount of damage dealt' }]],
    ['Bandana', BD, [{ op: 'look_at', target: { who: 'target_player' }, text: 'look at the top card of their library' }, { op: 'exile', target: { who: 'target_player' }, text: 'then exile it face down' }]]]) {
    const codes = RC.checkFace({ name: nm, text: t, abilities: [{ kind: 'triggered', trigger: { event: 'deal_combat_damage' }, text: t, effects: effs }] }, t).wrong.map(x => x.code);
    check(nm + ': not target_invented', !codes.includes('target_invented'), codes);
    // a head naming several players stays flagged
    const t2 = t.replace(/deals combat damage to a player/, 'deals combat damage to one or more players');
    const c2 = RC.checkFace({ name: nm, text: t2, abilities: [{ kind: 'triggered', trigger: { event: 'deal_combat_damage' }, text: t2, effects: effs }] }, t2).wrong.map(x => x.code);
    check(nm + ': "one or more players" still target_invented', c2.includes('target_invented'), c2);
  }
});

console.log('the chosen creature');
row('Dauntless Bodyguard', () => {
  const H = table(true);
  const d = H.def('Dauntless Bodyguard');
  const g = d.activated[0], e = (g.a || g).effects.find(x => x.op === 'grant_keyword');
  check('Bodyguard: the grant is the choice made as it entered (chosenPerm), not a guess', !!(e && e.rd && !e.rd.unread && e.rd.chosenPerm === true), e && e.rd);
});

console.log(`\nt237: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
