#!/usr/bin/env node
'use strict';
// engine2/sim (C2): the owner's decks, card by card. Each card that was blocked or only "unproven" in the strict deck check
// is played here sentence by sentence through the kernel at a small table, asserting what its Oracle text says (no DB;
// `npm test`). Rows + CardIRs: scripts/fixtures/playtest-cards-c2.json (then playtest-cards.json for the rest).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/playtest-cards-c2.json').cards.concat(require('./fixtures/playtest-cards.json').cards);

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => { const m = / x(\d+)$/.exec(n); return Object.assign({}, row(m ? n.slice(0, m.index) : n), { qty: m ? +m[1] : 1 }); }).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists, o) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (o && o.pilot) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone, mo) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield', mo); ob.sick = false; g.flush(); return ob; };
  return { t, g: t.games, put };
}
const lands = (g, put, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
const named = (g, n) => g.bf.filter(o => o.def.name === n || o.def.name.split(' // ')[0] === n);
const tokens = (g, n) => g.bf.filter(o => o.isToken && o.def.name === n);
const logOf = g => g.log.map(l => l.text || String(l));
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}
const castFrom = (g, put, name, mode) => { const o = put(g, name, 'hand'); const info = g.castable(o, mode || 'hand'); if (info) { g.cast(o, info); g.flush(); } return { o, info }; };
const activate = (t, g, o, k) => { const rec = o.def.activated[k || 0]; const info = g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.flush(); t.run(); } return info; };

console.log('module: C2 (owner decks)');

// ───────────────────────────── Thranduil, Elven King ─────────────────────────────
console.log('Disciple of Freyalise — "When this creature enters, you may sacrifice another creature. If you do, you gain X life and draw X cards, where X is that creature\'s power."');
{
  const { t, g, put } = pod([['Disciple of Freyalise', 'Hill Giant', 'Forest x6'], ['Plains']]);
  const me = g[0]; lands(me, put, 'Forest', 6);
  const hg = put(me, 'Hill Giant'); me.addCounter(hg, '+1/+1', 1);
  me.pilot.chooseMay = () => true;
  me.pilot.chooseSacrifice = (gg, c, n) => c.filter(o => o === hg).slice(0, n);
  const l0 = me.you.life, h0 = me.you.hand.length;
  const { o } = castFrom(me, put, 'Disciple of Freyalise');
  check('the Disciple is on the battlefield', o.zone === 'battlefield', o.zone);
  check('Hill Giant (another creature) is sacrificed', hg.zone === 'graveyard', hg.zone);
  check('X = 4 (its power as it last existed, a counter included; the Disciple is 3/3): gain 4 life', me.you.life - l0 === 4, me.you.life - l0);
  check('… and draw 4 cards', me.you.hand.length - (h0) === 4, me.you.hand.length - h0);
}
{
  const { t, g, put } = pod([['Disciple of Freyalise', 'Hill Giant', 'Forest x6'], ['Plains']]);
  const me = g[0]; lands(me, put, 'Forest', 6); const hg = put(me, 'Hill Giant');
  me.pilot.chooseMay = () => false;
  const l0 = me.you.life, h0 = me.you.hand.length;
  castFrom(me, put, 'Disciple of Freyalise');
  check('declined: nothing sacrificed, no life, no cards', hg.zone === 'battlefield' && me.you.life === l0 && me.you.hand.length === h0, { hg: hg.zone, l: me.you.life - l0, h: me.you.hand.length - h0 });
}
console.log('Garden of Freyalise — "As this land enters, you may pay 3 life. If you don\'t, it enters tapped. {T}: Add {G}."');
for (const pay of [true, false]) {
  const { t, g, put } = pod([['Disciple of Freyalise'], ['Plains']]);
  const me = g[0]; const o = put(me, 'Disciple of Freyalise', 'hand');
  me.pilot.choosePayToUntap = () => pay;
  const l0 = me.you.life; me.playLand(o, { back: true });
  check(`played as the land (${pay ? 'paying' : 'not paying'} 3 life): ${pay ? 'untapped, life -3' : 'tapped, life unchanged'}`, o.zone === 'battlefield' && o.def.name === 'Garden of Freyalise' && o.tapped === !pay && me.you.life === l0 - (pay ? 3 : 0), { z: o.zone, n: o.def.name, tapped: o.tapped, life: me.you.life - l0 });
  check('{T}: Add {G}', o.def.manaAbilities.length === 1 && /\{G\}/.test(o.def.manaAbilities[0].a.effects[0].mana || ''), o.def.manaAbilities.map(r => r.a.text));
}

console.log('Glissa Sunslayer — "First strike, deathtouch. Whenever Glissa Sunslayer deals combat damage to a player, choose one — …"');
for (const mode of [0, 1, 2]) {
  const { t, g, put } = pod([['Glissa Sunslayer', 'Forest'], ['Pacifism', 'Hill Giant', 'Ajani, Caller of the Pride', 'Plains']]);
  const me = g[0], op = g[1];
  const gl = put(me, 'Glissa Sunslayer');
  const hg = put(op, 'Hill Giant'); const pac = put(op, 'Pacifism', 'battlefield', { attachTo: hg }); const aj = put(op, 'Ajani, Caller of the Pride');
  aj.counters = { loyalty: 4 }; op.addCounter(hg, '+1/+1', 2);
  if (mode === 0) { const ch = me.chars(gl); check('first strike and deathtouch', ch.keywords.has('first strike') && ch.keywords.has('deathtouch'), [...ch.keywords]); }
  me.pilot.chooseModes = () => [mode];
  const h0 = me.you.hand.length, l0 = me.you.life, o0 = op.you.life;
  attackWith(t, me, [[gl, op]]);
  check(`mode ${mode + 1}: Glissa dealt combat damage to the player`, op.you.life < o0, op.you.life - o0);
  if (mode === 0) check('• You draw a card and lose 1 life.', me.you.hand.length - h0 === 1 && me.you.life - l0 === -1, { h: me.you.hand.length - h0, l: me.you.life - l0 });
  if (mode === 1) check('• Destroy target enchantment. (Pacifism)', pac.zone === 'graveyard', pac.zone);
  if (mode === 2) check('• Remove up to three counters from target permanent: Ajani\'s 4 loyalty → 1 (any kind, an opponent\'s permanent)', (aj.counters.loyalty || 0) === 1 && aj.zone === 'battlefield', aj.counters);
}
{
  const { t, g, put } = pod([['Glissa Sunslayer', 'Forest'], ['Hill Giant', 'Plains']]);
  const me = g[0], op = g[1]; const gl = put(me, 'Glissa Sunslayer'); const hg = put(op, 'Hill Giant'); op.addCounter(hg, '+1/+1', 2);
  me.pilot.chooseModes = () => [2];
  attackWith(t, me, [[gl, op]]);
  check('• … up to three: the target with two +1/+1 counters loses both (only two there)', !(hg.counters && hg.counters['+1/+1']), hg.counters);
}

console.log('Lathril, Blade of the Elves — "Menace. Whenever Lathril deals combat damage to a player, create that many 1/1 green Elf Warrior creature tokens. {T}, Tap ten untapped Elves you control: Each opponent loses 10 life and you gain 10 life."');
{
  const { t, g, put } = pod([['Lathril, Blade of the Elves', 'Llanowar Elves x10', 'Forest'], ['Plains'], ['Plains']]);
  const me = g[0]; const la = put(me, 'Lathril, Blade of the Elves');
  check('menace', me.chars(la).keywords.has('menace'));
  const els = []; for (let i = 0; i < 9; i++) els.push(put(me, 'Llanowar Elves'));
  check('nine other Elves: not activatable (ten needed, Lathril itself is tapped by {T})', !me.activatable(la, la.def.activated[0]));
  els.push(put(me, 'Llanowar Elves'));
  const l0 = me.you.life, o1 = g[1].you.life, o2 = g[2].you.life;
  const info = activate(t, me, la, 0);
  check('ten other untapped Elves: activated, Lathril and all ten tapped', !!info && la.tapped && els.every(o => o.tapped), { info: !!info, la: la.tapped, n: els.filter(o => o.tapped).length });
  check('each opponent loses 10 life, you gain 10', g[1].you.life === o1 - 10 && g[2].you.life === o2 - 10 && me.you.life === l0 + 10, [g[1].you.life - o1, g[2].you.life - o2, me.you.life - l0]);
}
{
  const { t, g, put } = pod([['Lathril, Blade of the Elves', 'Forest'], ['Plains']]);
  const me = g[0], op = g[1]; const la = put(me, 'Lathril, Blade of the Elves');
  const o0 = op.you.life; attackWith(t, me, [[la, op]]);
  const tk = me.bf.filter(o => o.isToken && /elf/i.test(o.def.subtypes.join(' ')) && /warrior/i.test(o.def.subtypes.join(' ')));
  check('combat damage 2 to a player: two 1/1 green Elf Warrior tokens', op.you.life === o0 - 2 && tk.length === 2 && tk.every(o => me.chars(o).power === 1 && me.chars(o).toughness === 1 && (o.def.colors || []).includes('G')), { d: op.you.life - o0, n: tk.length, names: tk.map(o => o.def.name + ' ' + o.def.colors) });
}

console.log('Shadowheart, Dark Justiciar — "{1}{B}, {T}, Sacrifice another creature: Draw X cards, where X is that creature\'s power."');
{
  const { t, g, put } = pod([['Shadowheart, Dark Justiciar', 'Hill Giant', 'Swamp x2'], ['Plains']]);
  const me = g[0]; lands(me, put, 'Swamp', 2); const sh = put(me, 'Shadowheart, Dark Justiciar'); const hg = put(me, 'Hill Giant');
  me.addCounter(hg, '+1/+1', 1);
  const h0 = me.you.hand.length; const info = activate(t, me, sh, 0);
  check('activated: Shadowheart tapped, Hill Giant sacrificed', !!info && sh.tapped && hg.zone === 'graveyard', { info: !!info, t: sh.tapped, z: hg.zone });
  check('X = its power as it last existed (3 + a counter = 4): draw 4', me.you.hand.length - h0 === 4, me.you.hand.length - h0);
  check('"Choose a Background" is deck building only: no engine gap', ![...(me.skips.get('Shadowheart, Dark Justiciar') || [])].length, [...(me.skips.get('Shadowheart, Dark Justiciar') || [])]);
}

console.log('Thranduil, Sindarin Liege // Silvan Rally — "Other Elves you control get +1/+1. Landfall — … create a 1/1 green Elf creature token." // "Mill four cards, then put up to two land cards from among them into your hand."');
{
  const { t, g, put } = pod([['Thranduil, Sindarin Liege', 'Llanowar Elves', 'Hill Giant', 'Forest'], ['Llanowar Elves', 'Plains']]);
  const me = g[0], op = g[1]; const th = put(me, 'Thranduil, Sindarin Liege'); const el = put(me, 'Llanowar Elves'); const hg = put(me, 'Hill Giant'); const oe = put(op, 'Llanowar Elves');
  check('other Elves you control get +1/+1 (Llanowar 2/2; Thranduil itself, Hill Giant and the opponent\'s Elf unchanged)', me.chars(el).power === 2 && me.chars(el).toughness === 2 && me.chars(th).power === th.def.basePower && me.chars(hg).power === 3 && op.chars(oe).power === 1, [me.chars(el).power, me.chars(th).power, me.chars(hg).power, op.chars(oe).power]);
  put(me, 'Forest'); me.flush(); t.run && t.run();
  const tk = me.bf.filter(o => o.isToken);
  check('a land enters: one 1/1 green Elf token (2/2 with the lord)', tk.length === 1 && /elf/i.test(tk[0].def.subtypes.join(' ')) && (tk[0].def.colors || []).includes('G') && me.chars(tk[0]).power === 2, tk.map(o => o.def.name));
  put(op, 'Plains'); op.flush();
  check('an opponent\'s land: nothing', me.bf.filter(o => o.isToken).length === 1);
}
{
  const { t, g, put } = pod([['Thranduil, Sindarin Liege', 'Hill Giant x3', 'Forest x3'], ['Plains']]);
  const me = g[0]; lands(me, put, 'Forest', 3);
  const lib = me.you.library;
  // top four: Hill Giant, Forest, Hill Giant, Forest (two lands among them), then the rest
  const pick = n => { const i = lib.findIndex(o => o.def.name === n); return lib.splice(i, 1)[0]; };
  const top = [pick('Hill Giant'), pick('Forest'), pick('Hill Giant'), pick('Forest')]; lib.unshift(...top);
  const tr = put(me, 'Thranduil, Sindarin Liege', 'hand');
  const info = me.castable(tr, 'back');
  check('Silvan Rally castable (adventure)', !!info);
  if (info) { me.cast(tr, info); me.flush(); }
  check('mill four: the two Hill Giants are in the graveyard', top.filter(o => o.def.name === 'Hill Giant').every(o => o.zone === 'graveyard'), top.map(o => o.zone));
  check('up to two land cards from among them into your hand: both Forests', top.filter(o => o.def.name === 'Forest').every(o => o.zone === 'hand'), top.map(o => o.zone));
  check('no target chosen (from among them)', !logOf(me).some(l => /Silvan Rally[\s\S]*targeting/.test(l)) && !logOf(me).some(l => /^\[1\]\s+targeting/.test(l)), logOf(me).slice(-5));
  check('the card goes on an adventure (exile, castable as the creature)', tr.zone === 'exile' && tr.onAdventure, tr.zone);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
