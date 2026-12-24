#!/usr/bin/env node
'use strict';
// T145: top-ranked cards one part away (any part but the ones other branches own), by phrase shape, at three seats (me, op,
// op2: each seat casts, the next two are its opponents) plus a person row. Rows: scripts/fixtures/parts/t145-cards.json.
//   web-slinging reminder filed as an alternative cost (read/keyword.js k6AltKeyword): Scarlet Spider, Spider-UK
//   morph / disguise reminder filed as an alternative cost: Kheru Spellsnatcher, Experiment Twelve, Greenbelt Radical
//   "for each opponent, tap up to one target … that player controls" (read/tap.js eachOpp): Hammers of Moradin,
//     Juvenile Mist Dragon, Omega, Heartless Evolution ("Put X stun counters on each of those permanents": read/put_counter.js)
//   "enchanted permanent, as long as it is a creature / blue" (filter.js): Rune of Might, Clawing Torment, Careful Cultivation
//   "untap … and remove it from combat" (read/untap.js removeCombat): Shakedown Heavy, Thaumatic Compass, Disharmony
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t145-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains'].includes(n))
  .map(n => (['Grizzly Bears', 'Hill Giant', 'Ornithopter'].includes(n) ? n + ' x3' : n)).concat(['Forest x6']);
const NX = { me: 'op', op: 'op2', op2: 'me' };
const SEATS = ['me', 'op', 'op2'];
const table = human => mk({ me: ALL, op: ALL, op2: ALL }, { ai: !human, cards });
const each = (title, fn) => { console.log(title); for (const a of SEATS) { const H = table(false); try { fn(H, a, NX[a], NX[NX[a]]); } catch (e) { check(a + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } check(a + ': no gap', !H.skips().length, H.skips()); } };
const named = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n);

each('web-slinging (702.188a): cast for its cost, returning a tapped creature', (H, a) => {
  for (const [n, pool, extra] of [['Scarlet Spider, Ben Reilly', ['R', 'G'], 4], ['Spider-UK', ['W', 'C', 'C'], null]]) {
    const B = H.put(a + ':Hill Giant'); B.tapped = true; H.put(a + ':' + n, 'hand');
    const ob = H.cast(a + ':' + n, { mode: 'web-slinging', pool });
    check(`${a}: ${n} cast for web-slinging, ${a}'s tapped Hill Giant back in hand`, !!ob && ob.zone === 'battlefield' && B.zone === 'hand', [!!ob, ob && ob.zone, B.zone]);
    if (extra != null) check(`${a}: ${n} enters with X = 4 +1/+1 counters (the returned Hill Giant's mana value)`, ob && (ob.counters || {})['+1/+1'] === extra, ob && ob.counters);
    H.G(a).move(B, 'graveyard');
  }
  const C = table(false); C.put(a + ':Scarlet Spider, Ben Reilly', 'hand'); const o = C.cast(a + ':Scarlet Spider, Ben Reilly');
  check(`${a}: Scarlet Spider cast from hand normally enters with no counters`, o && o.zone === 'battlefield' && !((o.counters || {})['+1/+1']), o && o.counters);
  const N = table(false); N.put(a + ':Spider-UK', 'hand');
  check(`${a}: no tapped creature: Spider-UK can't be cast for web-slinging`, !N.cast(a + ':Spider-UK', { mode: 'web-slinging', pool: ['W', 'C', 'C'] }));
});

each('morph / disguise reminder: face down for {3} as a 2/2 (ward {2} for disguise)', (H, a) => {
  for (const [n, ward] of [['Kheru Spellsnatcher', false], ['Experiment Twelve', true], ['Greenbelt Radical', true]]) {
    H.put(a + ':' + n, 'hand'); const before = H.G(a).bf.filter(x => x.faceDown).length;
    const ob = H.cast(a + ':' + n, { mode: 'facedown', pool: ['C', 'C', 'C'] }); const g = H.G(a); const fd = g.bf.filter(x => x.faceDown);
    const o = fd[fd.length - 1]; const ch = o && g.chars(o);
    check(`${a}: ${n} face down for {3}: a 2/2${ward ? ' with ward' : ' with no ward'}`, !!ob && fd.length === before + 1 && ch.power === 2 && ch.toughness === 2 && ch.keywords.has('ward') === ward, ch && [ch.power, ch.toughness, [...ch.keywords]]);
  }
});

each('"for each opponent, tap up to one target creature that player controls" (Hammers of Moradin, attacking)', (H, a, d, e) => {
  for (const s of [d, e]) { H.put(s + ':Hill Giant'); H.put(s + ':Grizzly Bears'); }
  const mine = H.put(a + ':Ornithopter');
  H.put(a + ':Hammers of Moradin'); H.turn(a, { attack: [[a + ':Hammers of Moradin', d]] });
  for (const s of [d, e]) { const t = H.G(s).bf.filter(o => H.G(s).isCreature(o) && o.tapped).length; check(`${a}: exactly one of ${s}'s creatures tapped`, t === 1, H.bf(s)); }
  check(`${a}: ${a}'s own Ornithopter untouched`, !mine.tapped);
});

each('Juvenile Mist Dragon: one creature of each opponent tapped, and it does not untap in its next untap step', (H, a, d, e) => {
  for (const s of [d, e]) H.put(s + ':Hill Giant');
  H.cast(a + ':Juvenile Mist Dragon'); const gi = [d, e].map(s => named(H, s, 'Hill Giant')[0]);
  check(`${a}: ${d}'s and ${e}'s Hill Giant tapped`, gi.every(o => o.tapped), gi.map(o => o.tapped));
  H.turn(d, {}); check(`${a}: ${d}'s Hill Giant still tapped after ${d}'s untap step`, gi[0].tapped);
  H.turn(d, {}); check(`${a}: and untaps the turn after`, !gi[0].tapped);
});

each('Omega, Heartless Evolution: tap one nonland permanent per opponent, X stun counters on each of those, gain X (X = nonbasic lands)', (H, a, d, e) => {
  H.put(a + ':Command Tower'); H.put(a + ':Exotic Orchard'); const L0 = H.G(a).you.life;
  for (const s of [d, e]) H.put(s + ':Hill Giant'); const mine = H.put(a + ':Grizzly Bears');
  H.cast(a + ':Omega, Heartless Evolution');
  for (const s of [d, e]) { const o = named(H, s, 'Hill Giant')[0]; check(`${a}: ${s}'s Hill Giant tapped with 2 stun counters`, o.tapped && (o.counters || {}).stun === 2, [o.tapped, o.counters]); }
  check(`${a}: ${a}'s own Grizzly Bears untouched, ${a} gained 2`, !mine.tapped && !(mine.counters || {}).stun && H.G(a).you.life - L0 === 2, [mine.tapped, H.G(a).you.life - L0]);
});

each('"as long as enchanted permanent is a creature / blue" (Rune of Might, Clawing Torment, Careful Cultivation, Helm of the Ghastlord)', (H, a, d) => {
  const aura = (n, host, s) => { const T = table(false); T.put(s + ':' + host); T.cast(a + ':' + n, { aim: s + ':' + host }); const o = T.ref(s + ':' + host).o; const g = o.home || T.G(s); const ch = g.chars(o); return { T, o, pt: ch.power + '/' + ch.toughness, kw: [...ch.keywords], cre: g.isCreature(o), skips: T.skips() }; };
  let r = aura('Rune of Might', 'Hill Giant', a); check(`${a}: Rune of Might on Hill Giant: 4/4 trample`, r.pt === '4/4' && r.kw.includes('trample'), r.pt + ' ' + r.kw);
  r = aura('Rune of Might', 'Bonesplitter', a); check(`${a}: Rune of Might on Bonesplitter (not a creature): no trample, not a creature`, !r.kw.includes('trample') && !r.cre, r.kw);
  r = aura('Clawing Torment', 'Hill Giant', d); check(`${a}: Clawing Torment on ${d}'s Hill Giant: 2/2, can't block`, r.pt === '2/2' && r.kw.includes('cant_block'), r.pt + ' ' + r.kw);
  r = aura('Careful Cultivation', 'Hill Giant', a); check(`${a}: Careful Cultivation on Hill Giant: 4/6 reach, taps for GG`, r.pt === '4/6' && r.kw.includes('reach') && r.T.src(a).some(x => x.startsWith('Hill Giant:["G","G"]')), [r.pt, r.kw, r.T.src(a)]);
  r = aura('Careful Cultivation', 'Bonesplitter', a); check(`${a}: Careful Cultivation on Bonesplitter: no {T}: Add {G}{G} (not a creature)`, !r.T.src(a).some(x => x.startsWith('Bonesplitter')), r.T.src(a));
  r = aura('Helm of the Ghastlord', 'Merfolk Looter', a); check(`${a}: Helm of the Ghastlord on a blue 1/1: 2/2`, r.pt === '2/2', r.pt);
  r = aura('Helm of the Ghastlord', 'Vampire Nighthawk', a); check(`${a}: Helm of the Ghastlord on a black 2/3: 3/4`, r.pt === '3/4', r.pt);
});

each('Shakedown Heavy: the defending player lets you draw: untapped and removed from combat; declines: it deals damage', (H, a, d) => {
  H.put(a + ':Shakedown Heavy'); H.G(d).pilot.letOppDraw = () => true; const L = H.G(d).you.life, h0 = H.z(a, 'hand').length;
  H.turn(a, { attack: [[a + ':Shakedown Heavy', d]] }); const o = named(H, a, 'Shakedown Heavy')[0];
  check(`${a}: ${a} drew (draw step + 1), Shakedown untapped, ${d} took no damage`, H.z(a, 'hand').length - h0 === 2 && !o.tapped && H.G(d).you.life === L, [H.z(a, 'hand').length - h0, o.tapped, H.G(d).you.life]);
  const N = table(false); N.put(a + ':Shakedown Heavy'); N.G(d).pilot.letOppDraw = () => false; const L2 = N.G(d).you.life;
  N.turn(a, { attack: [[a + ':Shakedown Heavy', d]] }); check(`${a}: declined: ${d} took 6`, L2 - N.G(d).you.life === 6, L2 - N.G(d).you.life);
});

each('Spires of Orazca / Disharmony: untap target attacking creature an opponent controls and remove it from combat', (H, a, d, e) => {
  const c = H.put(a + ':Thaumatic Compass // Spires of Orazca'); const g = H.G(a); g.transform(c);
  const rec = c.def.activated.find(r => /untap target attacking/i.test(r.a.text));
  H.put(e + ':Grizzly Bears'); const bears = named(H, e, 'Grizzly Bears')[0];
  check(`${a}: no attacking creature: Spires can't be activated`, !g.activatable(c, rec));
  H.put(d + ':Hill Giant'); const o = named(H, d, 'Hill Giant')[0]; o.tapped = true; o.attacking = true;
  H.aim(g, o); const info = g.activatable(c, rec); if (info) g.activate(c, rec, info);
  check(`${a}: ${d}'s attacking Hill Giant untapped and out of combat, ${e}'s Grizzly Bears untouched`, !!info && !o.tapped && !o.attacking && !bears.tapped, [!!info, o.tapped, o.attacking]);
  const T = table(false); T.put(d + ':Hill Giant'); const h = named(T, d, 'Hill Giant')[0]; h.tapped = true; h.attacking = true;
  const D = T.G(d); T.t.active = D; D.phase = 'combat'; D.combat = { declared: true, blocked: false, attackers: [h] };
  const r = T.cast(a + ':Disharmony', { aim: d + ':Hill Giant', keepTurn: true });
  const own = SEATS.filter(s => named(T, s, 'Hill Giant').length);
  check(`${a}: Disharmony during ${d}'s combat: ${a} controls the untapped Hill Giant, out of combat`, !!r && own.join() === a && !named(T, a, 'Hill Giant')[0].tapped && !named(T, a, 'Hill Giant')[0].attacking, [!!r, own]);
  check(`${a}: no gap (Disharmony)`, !T.skips().length, T.skips());
});

each('group ability cuts: Power Artifact (enchanted artifact, never below one mana), Agatha (X = its power), Mutagen Man (artifact tokens)', (H, a) => {
  const can = (T, o, rec, pool) => { const g = T.G(a); g.you.pool.length = 0; g.you.pool.push(...pool); const r = !!g.activatable(o, rec); g.you.pool.length = 0; return r; };
  const bm = H.put(a + ':Basalt Monolith'); bm.tapped = true; const rec = bm.def.activated[0];
  check(`${a}: Basalt Monolith's {3} untap needs three mana alone`, !can(H, bm, rec, ['C', 'C']) && can(H, bm, rec, ['C', 'C', 'C']));
  H.cast(a + ':Power Artifact', { aim: a + ':Basalt Monolith' });
  check(`${a}: with Power Artifact on it: {1} (not {0}: the floor of one mana)`, can(H, bm, rec, ['C']) && !can(H, bm, rec, []));
  const T = table(false); const sg = T.put(a + ':Selesnya Guildmage'); const sr = sg.def.activated[0];
  check(`${a}: Selesnya Guildmage's {3}{G} alone`, !can(T, sg, sr, ['C', 'C', 'G']) && can(T, sg, sr, ['C', 'C', 'C', 'G']));
  T.put(a + ':Agatha of the Vile Cauldron');
  check(`${a}: with Agatha (power 1) out: {2}{G}`, can(T, sg, sr, ['C', 'C', 'G']) && !can(T, sg, sr, ['C', 'G']));
  const M = table(false); M.put(a + ':Hill Giant'); M.cast(a + ':Mutagen Man, Living Ooze', { x: 2 }); const g = M.G(a); const toks = g.bf.filter(o => o.isToken);
  g.phase = 'main1'; M.t.active = g; const tr = toks[0] && toks[0].def.activated[0];
  check(`${a}: Mutagen Man made 2 Mutagen tokens; a token's {1} ability costs {0}`, toks.length === 2 && can(M, toks[0], tr, []), toks.length);
  M.aim(g, M.ref(a + ':Hill Giant').o); g.activate(toks[0], tr, g.activatable(toks[0], tr));
  check(`${a}: the Mutagen token put a +1/+1 counter on Hill Giant`, M.ctr(a + ':Hill Giant') === 1, M.ctr(a + ':Hill Giant'));
  check(`${a}: no gap (Agatha, Mutagen Man)`, !T.skips().length && !M.skips().length, T.skips().concat(M.skips()));
});

// The person: Hammers of Moradin's per-opponent target; the person picks op's Hill Giant (op2: the default offered)
{ console.log('the person (me): Hammers of Moradin');
  const H = table(true);
  for (const s of ['op', 'op2']) { H.put(s + ':Hill Giant'); H.put(s + ':Grizzly Bears'); }
  H.put('me:Hammers of Moradin'); const tg = named(H, 'op', 'Hill Giant')[0]; H.aimObj = tg;
  H.turn('me', { attack: [['me:Hammers of Moradin', 'op']] });
  check('the person tapped op\'s Hill Giant (the chosen one)', tg.tapped, H.bf('op'));
  check('at most one of op2\'s creatures tapped', H.G('op2').bf.filter(o => o.tapped).length <= 1, H.bf('op2'));
  check('no gap', !H.skips().length, H.skips());
}

if (require.main === module) {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
