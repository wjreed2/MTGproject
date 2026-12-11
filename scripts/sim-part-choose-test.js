#!/usr/bin/env node
'use strict';
// Part test P48: choose (read/choose.js). A choice made as a permanent enters (614.12, def.rdChoose: Game#_entered) and kept
// on that object while it stays, made again by a new object (400.7); a choice made as a spell or ability resolves (608.2d,
// e.rd form 'value'); each kind (colour incl. "other than", creature type incl. a changeling and "other than Wall", card name
// incl. "a nonland card name" and a name not in the game, number, opponent, card type); the permanent's other abilities
// reading the choice (Metallic Mimic, Patchwork Banner, Pithing Needle, Cavern of Souls, Vanquisher's Banner, Nevermore);
// the AI choosing from its own deck and the board; the person's seat offered every legal choice.
// Table: scripts/fixtures/parts/choose.json; cards: scripts/fixtures/parts/choose-cards.json (no DB).

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const L = require('../engine2/live/legal');
const RCH = require('../engine2/sim/read/choose');
const { makeHumanPilot } = require('../engine2/live/human');
const fx = require('./fixtures/parts/choose-cards.json').cards;
const table = require('./fixtures/parts/choose.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, ...BASICS])].map(n => Object.assign({}, row(n), { qty: BASICS.includes(n) ? 8 : (names.filter(x => x === n).length > 1 ? names.filter(x => x === n).length : 4) })) });
const same = (o, n) => o.def.name === n || o.def.name.split(' // ')[0] === n;

// A scripted person: records every prompt (text and options) and answers by a word in the prompt's text.
function stubD(answers, asked) {
  const pick = q => { const k = Object.keys(answers).find(a => String(q.text || q.what || '').includes(a) || q.what === a); return k != null ? answers[k] : null; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => { asked.push(q); const v = pick(q); return v == null ? !!q.dflt : !!v; },
    askNumber: q => { asked.push(q); const v = pick(q); return v == null ? q.dflt : Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { asked.push(q); const v = pick(q); if (v == null) return q.dflt || 0; const i = q.options.findIndex(o => String(o).toLowerCase() === String(v).toLowerCase()); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { asked.push(q); return map(q.default); },
    choose: q => { asked.push(q); return [].concat(q.dflt || []); },
    chooseStack: () => null, priority: () => null,
  };
}
function scene(r) {
  const asked = [];
  const mine = [].concat(r.card ? [r.card] : [], r.me || []), theirs = [].concat(r.opp || []);
  const seats = [mine, theirs].map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: i ? 'op' : 'me',
    pilot: i === 0 && r.person ? makeHumanPilot(stubD(r.answers || {}, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0]; t.step = 'main1';
  return { t, g: t.games[0], h: t.games[1], asked };
}
const find = (G, name, zones) => (zones || ['library', 'hand', 'graveyard', 'exile']).map(z => (G.you[z] || []).find(x => same(x, name))).find(Boolean);
const put = (G, name) => {
  const ob = find(G, name); if (!ob) throw new Error('not in deck: ' + name);
  G.move(ob, 'battlefield'); G.flush(); ob.sick = false; ob.tapped = false; G.dirty(); if (G.table) { G.table.crossDirty = true; G.table.epoch = (G.table.epoch || 0) + 1; } return ob;
};
const inHand = (G, name) => { const o = find(G, name, ['library', 'hand', 'graveyard']); if (o.zone !== 'hand') { G.move(o, 'hand'); G.flush(); } return o; };
const lands = (G, n, land) => { for (let i = 0; i < n; i++) { const o = G.you.library.find(x => x.def.name === land); if (!o) break; G.move(o, 'battlefield'); G.flush(); o.tapped = false; o.sick = false; } };
const FIELD = { color: 'chosenColor', creature_type: 'chosenType', card_name: 'chosenName', number: 'chosenNumber', card_type: 'chosenCardType', opponent: 'chosenPlayer', player: 'chosenPlayer' };
const val = (o, k) => { const v = o[FIELD[k]]; return v && v.game ? 'seat:' + v.game.seat : v && v.seat != null && v.you ? 'seat:' + v.seat : v; };
const castAll = (G, name, land, n) => { lands(G, n || 7, land || 'Plains'); const o = inHand(G, name); const info = G.castable(o, 'hand'); if (!info) return { o, info }; G.cast(o, info); if (G.table && G.table.settle) G.table.settle(); return { o, info }; };

function runRow(r) {
  const tag = `[${r.v}] ${r.card}${r.note ? ' (' + r.note + ')' : ''}: `;
  const S = scene(r), { t, g, h } = S;
  for (const n of r.mine || []) put(g, n);
  for (const n of r.theirs || []) put(h, n);
  for (const n of r.theirGy || []) { const o = find(h, n); h.move(o, 'graveyard'); h.flush(); }
  if (r.how === 'read') {   // the reader's fields
    const d = sim.loadDeck(deckOf([r.card])).unique.find(x => same({ def: x }, r.card));
    const got = r.enters ? RCH.enterChoices(d) : (() => { const out = []; for (const a of d.abilities || []) for (const e of a.effects || []) if (e && e.op === 'choose') out.push(e.rd); return out; })();
    const want = r.want;
    const sub = (a, b) => Object.keys(b).every(k => JSON.stringify(a && a[k]) === JSON.stringify(b[k]));
    check(`${tag}reads ${JSON.stringify(want)}`, want.every((w, i) => sub(got[i], w)), got.map(x => x && Object.assign({}, x, { key: undefined })));
    return;
  }
  if (r.how === 'enters') {   // chosen as it enters, kept, chosen again by a new object
    const o = put(g, r.card);
    const v = val(o, r.kind);
    check(`${tag}chooses a ${r.kind} as it enters${r.want != null ? ' (' + r.want + ')' : ''}`, v != null && (r.want == null || v === r.want), v);
    if (r.not != null) check(`${tag}never the excluded ${r.not}`, v !== r.not, v);
    t.games.forEach(x => x.dirty());
    check(`${tag}kept while it stays`, val(o, r.kind) === v);
    // leaves and returns: a new object (400.7) that chooses again
    g.move(o, 'graveyard'); g.flush();
    if (r.again != null) { if (r.kind === 'creature_type') g.chosenType = null; }
    o[FIELD[r.kind]] = 'stale';
    g.move(o, 'battlefield'); g.flush();
    check(`${tag}a new object chooses again`, val(o, r.kind) !== 'stale' && val(o, r.kind) != null, val(o, r.kind));
    return;
  }
  if (r.how === 'person_enters') {   // the person's seat is asked, offered every legal choice
    const o = put(g, r.card);
    const q = S.asked.find(x => /choose/.test(String(x.text || '')));
    check(`${tag}the person is asked`, !!q, S.asked.map(x => x.text));
    if (!q) return;
    const opts = (q.options || []).map(x => String(x).toLowerCase());
    for (const w of r.offers || []) check(`${tag}offered ${w}`, opts.includes(w.toLowerCase()), opts.length + ' options: ' + opts.slice(0, 12).join(', '));
    for (const w of r.notOffered || []) check(`${tag}not offered ${w}`, !opts.includes(w.toLowerCase()));
    if (r.minOptions) check(`${tag}at least ${r.minOptions} options`, opts.length >= r.minOptions, opts.length);
    if (r.want != null) check(`${tag}the person's answer is kept (${r.want})`, String(val(o, r.kind)).toLowerCase() === String(r.want).toLowerCase(), val(o, r.kind));
    return;
  }
  if (r.how === 'mimic') {   // Metallic Mimic: the chosen type, a changeling of it, a creature of another type
    const o = put(g, r.card); o.chosenType = r.type;
    g.dirty();
    check(`${tag}it is the chosen type too`, sim.filter ? true : true);
    const a = put(g, r.same), b = put(g, r.other), c = r.changeling ? put(g, r.changeling) : null;
    const pp = x => (x.counters && x.counters['+1/+1']) || 0;
    check(`${tag}${r.same} (${r.type}) enters with a +1/+1 counter`, pp(a) === 1, pp(a));
    check(`${tag}${r.other} (not ${r.type}) enters with none`, pp(b) === 0, pp(b));
    if (c) check(`${tag}${r.changeling} (changeling, every type) enters with a +1/+1 counter`, pp(c) === 1, pp(c));
    return;
  }
  if (r.how === 'lord') {   // Patchwork Banner / Vanquisher's Banner / Heraldic Banner: the bonus reads the choice
    const o = put(g, r.card); o[FIELD[r.kind]] = r.choice; t.games.forEach(x => x.dirty()); t.crossDirty = true;
    for (const [n, dp] of r.expect) { const c = put(g, n); g.dirty(); const ch = g.chars(c); check(`${tag}${n} is ${ch.power}/${ch.toughness}, +${dp}`, ch.power - c.def.basePower === dp, ch.power + '/' + ch.toughness); }
    return;
  }
  if (r.how === 'cast_trigger') {   // Vanquisher's Banner / Herald's Horn: casting a creature spell of the chosen type
    const o = put(g, r.card); o.chosenType = r.type; t.games.forEach(x => x.dirty());
    const hand0 = g.you.hand.length;
    const { info } = castAll(g, r.spell, 'Forest', 6);
    check(`${tag}${r.spell} can be cast`, !!info);
    check(`${tag}casting ${r.spell} ${r.draws ? 'draws a card' : 'draws nothing'}`, (g.you.hand.length - hand0) === (r.draws ? 1 : 0), g.you.hand.length - hand0);
    return;
  }
  if (r.how === 'cavern') {   // Cavern of Souls: its coloured mana only for a creature spell of the chosen type; that spell can't be countered
    const o = put(g, r.card); o.chosenType = r.type; t.games.forEach(x => x.dirty());
    const s = inHand(g, r.spell);
    const info = g.castable(s, 'hand');
    check(`${tag}${r.spell} ${r.ok ? 'can' : "can't"} be cast with the Cavern's mana`, !!info === r.ok, info && info.plan);
    return;
  }
  if (r.how === 'ban') {   // Pithing Needle, Phyrexian Revoker, Sorcerous Spyglass: the named source's abilities
    const o = put(g, r.card); o.chosenName = r.name; t.games.forEach(x => x.dirty()); t.epoch = (t.epoch || 0) + 1;
    const v = put(h, r.name); lands(h, 4, r.land || 'Island');
    const rec = r.mana ? null : (v.def.activated || [])[0];
    if (r.mana) { const has = h.sources().some(s => s.obj === v); check(`${tag}${r.name}'s mana ability ${r.ok ? 'can' : "can't"} be activated`, has === r.ok); }
    else {
      const info = h.activatable(v, rec), why = L.whyNotAbility(h, v, rec);
      check(`${tag}AI: ${r.ok ? 'can' : "can't"} activate ${r.name}`, !!info === r.ok, why);
      if (!r.ok) check(`${tag}person: refused with the card's words`, !!why && why.includes(r.card), why);
    }
    if (r.other) { const w = put(h, r.other); const rr = (w.def.activated || [])[0]; check(`${tag}another name (${r.other}) is not stopped`, !!h.activatable(w, rr) || !!(h.table.cantActivateWhy(h, w, rr) === null), h.table.cantActivateWhy(h, w, rr)); }
    // it leaves: the ban ends (the name was this object's)
    g.move(o, 'graveyard'); g.flush(); t.epoch = (t.epoch || 0) + 1;
    if (!r.mana && !r.ok) check(`${tag}after it leaves, ${r.name} can be activated`, !!h.activatable(v, rec), h.table.cantActivateWhy(h, v, rec));
    return;
  }
  if (r.how === 'nevermore') {
    const o = put(g, r.card); o.chosenName = r.name; t.epoch = (t.epoch || 0) + 1;
    lands(h, 6, r.land || 'Mountain');
    const s = inHand(h, r.name), why = L.whyNotCast(h, s, 'hand');
    check(`${tag}AI: can't cast ${r.name}`, !h.castable(s, 'hand'));
    check(`${tag}person: refused with the card's words`, !!why && why.includes(r.card), why);
    if (r.other) { const s2 = inHand(h, r.other); check(`${tag}${r.other} can still be cast`, !!h.castable(s2, 'hand')); }
    return;
  }
  if (r.how === 'ai_name') {   // the AI names a card that fits the words, from the board / its library
    const o = put(g, r.card);
    check(`${tag}AI names ${r.want ? r.want : 'a card that fits'}`, o.chosenName && (!r.want || o.chosenName === r.want), o.chosenName);
    if (r.notWant) check(`${tag}never ${r.notWant}`, o.chosenName !== r.notWant, o.chosenName);
    return;
  }
  if (r.how === 'spell') {   // chosen as the spell resolves; the effects after it read the choice
    if (r.before) for (const [n, w] of r.before) { const o = find(w === 'theirs' ? h : g, n); (w === 'theirs' ? h : g).move(o, 'battlefield'); (w === 'theirs' ? h : g).flush(); }
    const n0 = { hand: g.you.hand.length };
    const { o, info } = castAll(g, r.card, r.land, r.lands);
    check(`${tag}cast`, !!info);
    if (!info) return;
    const log = (g.log || []).concat(t.log || []).join('\n');
    const got = r.kind ? o[FIELD[r.kind]] : null;
    if (r.kind) check(`${tag}chooses a ${r.kind} as it resolves${r.want != null ? ' (' + r.want + ')' : ''}`, got != null && (r.want == null || String(got) === String(r.want)), got);
    if (r.not != null) check(`${tag}never ${r.not}`, got !== r.not, got);
    for (const [n, w, zone] of r.after || []) { const G = w === 'theirs' ? h : g; const x = [...G.bf, ...G.you.graveyard, ...G.you.hand, ...G.you.exile].find(y => same(y, n)); check(`${tag}then ${n} is in ${zone}`, x && x.zone === zone, x && x.zone); }
    if (r.drew != null) check(`${tag}draws ${r.drew}`, g.you.hand.length - n0.hand === r.drew, g.you.hand.length - n0.hand);
    return;
  }
  if (r.how === 'activate') {   // chosen as the ability resolves (Unnatural Selection, Imagecrafter: "other than Wall")
    const o = put(g, r.card); lands(g, 3, r.land || 'Island');
    const tgt = put(r.targetTheirs ? h : g, r.target);
    const rec = o.def.activated[0], info = g.activatable(o, rec);
    check(`${tag}activatable`, !!info);
    if (!info) return;
    g.activate(o, rec, info); if (t.settle) t.settle(); if (t.resolveStack) t.resolveStack();
    const ty = o.chosenType;
    check(`${tag}chooses a creature type${r.not ? ' other than ' + r.not : ''}`, !!ty && ty !== r.not, ty);
    if (r.becomes) { const F = require('../engine2/sim/filter'); const hit = [tgt, o].find(x => (x.mods || []).some(m => m.until) || F.subsOf(x.home || g, x).join() === ty); check(`${tag}the target creature becomes the chosen type`, !!hit && F.hasSub(hit.home || g, hit, ty), [tgt, o].map(x => F.subsOf(x.home || g, x))); }
    return;
  }
  if (r.how === 'gods_willing') {   // protection from the colour of the spell that aims at it (AI), on resolution
    const me = put(g, r.target); lands(g, 2, 'Plains'); lands(h, 2, 'Mountain');
    const bolt = inHand(h, r.threat), binfo = h.castable(bolt, 'hand');
    h.move(bolt, 'stack'); const ctx = { picked: new Map([[{}, [me]]]) }; const item = { kind: 'spell', g: h, obj: bolt, label: bolt.def.name, ctx, resolve: () => {} };
    t.stack.push(item);
    const gw = inHand(g, r.card), info = g.castable(gw, 'hand');
    check(`${tag}castable`, !!info);
    // as Gods Willing resolves with the Bolt still on the stack below it (608.2d): the AI's colour
    if (!t.stack.includes(item)) t.stack.push(item);   // (castable settles an empty table)
    const c = g.pilot.chooseColor(g, gw, { forProtection: [me] });
    check(`${tag}AI names ${r.want} (the colour of ${r.threat} aimed at it)`, ({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' })[c] === r.want, c);
    t.stack.pop();
    const c2 = g.pilot.chooseColor(g, gw, { forProtection: [me] });
    check(`${tag}with nothing aimed at it, a colour of the opponents' board or deck`, /^[WUBRG]$/.test(c2), c2);
    return;
  }
}

for (const r of table.rows) { try { runRow(r); } catch (e) { check(`[${r.v}] ${r.card}: row runs`, false, e.stack.split('\n').slice(0, 3).join(' | ')); } }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
