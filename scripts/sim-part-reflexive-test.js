#!/usr/bin/env node
'use strict';
// Part test RF3: reflexive triggers (603.12) and who chooses (115, 601.2c, 109.4), played on a three-seat table.
//   reflexive  "When you do" as the condition of an effect (not a branch), "you may pay {N}. When you do" as the condition,
//              and "<action>. When you do, …" with no condition in the data (read/branch.js reflexSplit): the action is
//              done (or paid) as the ability resolves, THEN the reflexive trigger goes on the stack and its target is chosen.
//              Not done / not paid: nothing more happens.
//   who        (scripts/fixtures/parts/who-chooses.json) "target … that player controls" offers only that player's objects;
//              "target player exiles a card from their graveyard": that player chooses.
// Table: scripts/fixtures/parts/reflexive.json (or argv[2]); card rows + IR: scripts/fixtures/parts/reflexive-cards.json.
// A row: { card, variation, ai, decks: { me, op, op2 }, put: ["seat:Card" | ["seat:Card", zone] | ["seat:Aura/Equipment", "battlefield", "seat:host"]], ans: { what: answer },
//   aim: "seat:Card" | "player:seat", do: [step], expect }
//   steps: { cast: "seat:Card", aim }  { turn: "seat", attack: [[a, d]], crew: "seat:Vehicle" (crewed in main 1) }
//          t99: turn blocks { "seat:Blocker": "seat:Attacker" } (the defenders' blocks; with none, no seat blocks)
//          { activate, granted: true, k, pool }: the k-th ability granted to it (t14)
//          { toGy: "seat:Card", active: "seat", newTurn: n }: the card goes from its library to its graveyard on that seat's turn (t14)
//          (turn: main1Cast "seat:Card" + main1Aim: cast in main 1 of that turn, an "until end of turn" spell; the turn's aim is set again after)  { gainLife: { seat: n } }  { activate: "seat:Card", k, pool: [mana], x (t60) }
//   t22: expect offers { "seat:Card|mode": bool } with offersPool [mana]; tapAt ["seat:Card"]; expect subs { "seat:Card": [subtypes it has] }, types { "seat:Card": [exactly its card types, of artifact/creature/land/enchantment/planeswalker] }; ctrAt { "seat:Card": n } (+1/+1 counters to start with, ctrAtKind), { attacking: [["seat:Card", "seat"]] } (creatures already attacking, then the step's cast), cast x / modes / keepTurn, activate loyalty: true
//   t60: backAt ["seat:Card"] (its back face / second Room door before the steps); step { playLand: "seat:Card", back: true }; expect tapped / goaded { "seat:Card": bool }
//   t103: turn step blocks { "me:Blocker": "seat:Attacker" }: the person's blocks (a person-seat row)
//   t103: gyOnly { seat: [cards] } (after the puts: every other card of that graveyard back to the library)
//   t103: curseAt { "seat:Aura": "seat" } (an Aura that enchants that player, before the steps)
//   t93: foretoldAt ["seat:Card"] (in exile, foretold on an earlier turn); cast step mode / from ("foretell", "exile")
//   t41: faceDownAt ["seat:Card"] (manifested before the steps); expect faceDown { "seat:Card": bool }
//   poison { seat: n }, lifeAt { seat: n }, top { seat: [cards, top first] } (t19: before the steps); table.cards: the card file under fixtures/parts (t19)
//   expect: poison { seat: n } (t19), zone { "seat:Card": zone }, n { "seat:zone": count } (t14), life { seat: n }, ctr { "seat:Card": n } (ctrKind), pt { "seat:Card": "p/t" } and
//   kws { "seat:Card": [...] } (seen in the main phase after combat of a turn step), asked [ordered question prefixes],
//   notAsked [prefixes], skips 0, log [regex sources that must appear], noLog [regex sources that must not]
const path = require('path');
const { mk } = require('./sim-seat-harness');
const tablePath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'fixtures/parts/reflexive.json');
const table = require(tablePath);
const cards = require(path.join(__dirname, 'fixtures/parts', table.cards || 'reflexive-cards.json')).cards;   // t19: a table may name its own card file

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const ZONES = ['battlefield', 'hand', 'library', 'graveyard', 'exile', 'command'];

function zoneOf(H, s) {
  const i = s.indexOf(':'), seat = s.slice(0, i), name = s.slice(i + 1), g = H.G(seat);   // (T93: names with a colon)
  const is = o => o.def.name === name || o.def.name.split(' // ')[0] === name;
  for (const h of H.t.games) if (h.bf.some(o => is(o) && (o.owner === g || (o.stolen && o.stolen.from === g) || (!o.owner && !o.stolen && h === g)))) return h === g ? 'battlefield' : 'battlefield:' + ['me', 'op', 'op2'][H.t.games.indexOf(h)];
  for (const z of ZONES.slice(1)) if (g.you[z].some(is)) return z;
  return 'gone';
}

for (const r of table.rows) {
  const label = `${r.card} — ${r.variation}${r.ai ? ' (AI seat)' : ' (person)'}`;
  let H;
  try {
    H = mk(r.decks, { ai: !!r.ai, cards, seed: r.seed });
    for (const p of r.put || []) { const [s, z, on] = [].concat(p); H.put(s, z, on ? { attachTo: H.ref(on).o } : undefined); }   // t103: ["seat:Equipment", "battlefield", "seat:Creature"]: put attached to it
    Object.assign(H.ans, r.ans || {});
    for (const [sx, n] of Object.entries(r.poison || {})) H.G(sx).you.poison = n;   // t19: poison counters to start with
    for (const [sx, n] of Object.entries(r.lifeAt || {})) H.G(sx).you.life = n;   // t19: life to start with
    for (const [sx, ns] of Object.entries(r.top || {})) { const g = H.G(sx), top = ns.map(n => H.find(sx + ':' + n, ['library', 'hand'])); for (const o of top) if (o.zone !== 'library') g.move(o, 'library'); g.you.library = top.concat(g.you.library.filter(o => !top.includes(o))); }   // t19: the top of a library, in order
    if (r.aim) H.aim(H.G('me'), r.aim);
    for (const sx of r.backAt || []) { const { g, o } = H.ref(sx); o.frontDef = o.def; o.def = o.def.backDef; g.dirty(); }   // t60: on the battlefield as its back face / second door (a Room cast as that door)
    for (const sx of r.foretoldAt || []) { const o = H.find(sx, ['library', 'hand']); const g = H.G(sx.split(':')[0]); g.move(o, 'exile'); o.foretold = 'earlier'; g.dirty(); }   // t93: foretold on an earlier turn
    for (const sx of r.tapAt || []) { const { g, o } = H.ref(sx); o.tapped = true; g.dirty(); }   // t22: tapped to start with
    for (const sx of r.faceDownAt || []) { const { g, o } = H.ref(sx); g.putFaceDown(o, 'manifest'); g.dirty(); }   // t41: face down to start with (a 2/2 manifest)
    for (const [sx, ns] of Object.entries(r.gyOnly || {})) { const g = H.G(sx); for (const o of g.you.graveyard.slice()) if (!ns.includes(o.def.name)) g.move(o, 'library'); g.dirty(); }   // t103: that graveyard holds only these (the cards an enters mill put there go back to the library)
    for (const [sx, seat] of Object.entries(r.curseAt || {})) { const { g, o } = H.ref(sx); o.attachedTo = null; o.enchantsPlayer = H.G(seat); if (H.t) H.t.curses = true; g.dirty(); }   // t103: an Aura enchanting that player to start with
    for (const [sx, n] of Object.entries(r.ctrAt || {})) { const { g, o } = H.ref(sx); o.counters = Object.assign({}, o.counters, { [r.ctrAtKind || '+1/+1']: n }); g.dirty(); }   // t22: counters to start with
    const seen = {};
    for (const st of r.do || []) {
      if (st.attacking) {   // t22: creatures already attacking (a cast during combat): [["seat:Card", "defending seat"]]
        for (const [a, d] of st.attacking) { const { g, o } = H.ref(a); o.attacking = true; g.attackPlan = g.attackPlan || new Map(); g.attackPlan.set(o, g.opps.find(p => p.game === H.G(d))); g.dirty(); }
      }
      if (st.cast) H.cast(st.cast, { aim: st.aim || r.aim, x: st.x, modes: st.modes, keepTurn: st.keepTurn, noMana: st.noMana, pool: st.pool, mode: st.mode, from: st.from });   // (t93: mode 'foretell' + from 'exile')   // t26: noMana (paid from its lands), pool [mana]
      else if (st.activate && st.granted) {   // t14: an ability another permanent grants it (Game#grantedAbilities)
        const { g, o } = H.ref(st.activate), rec = g.grantedAbilities(o)[st.k || 0];
        H.aim(g, st.aim || r.aim); const was = H.t.active; H.t.active = g; for (const m of st.pool || []) g.you.pool.push(m);
        const info = rec && g.activatable(o, rec); if (info) { g.activate(o, rec, info); g.you.pool.length = 0; H.settle(); } else check(`${label}: ${st.activate} can activate its granted ability`, false); H.t.active = was;
      }
      else if (st.activate) { const was = H.t.active; if (st.onTurn) H.t.active = H.G(st.onTurn); H.activate(st.activate, st.k || 0, { aim: st.aim || r.aim, pool: st.pool, loyalty: st.loyalty, x: st.x, keepTurn: !!st.onTurn }); H.t.active = was; }   // t60: onTurn "seat": activated during that seat's turn   // t22: loyalty
      else if (st.toGy) {   // t14: a card put into its owner's graveyard straight from the library ("from anywhere"), on `active`'s turn; newTurn: a later turn
        if (st.newTurn) for (const g of H.t.games) g.turnKey = 't14-' + st.newTurn;
        if (st.active) H.t.active = H.G(st.active);
        H.put(st.toGy, 'graveyard');
      }
      else if (st.playLand) { const g = H.G(st.playLand.split(':')[0]), o = H.find(st.playLand, ['hand']); const was = H.t.active; H.t.active = g; g.playLand(o, { back: !!st.back }); H.settle(); H.t.active = was; }   // t60: a land played from hand (back: an MDFC's land face)
      else if (st.gainLife) { for (const [s, n] of Object.entries(st.gainLife)) H.G(s).gainLife(n); H.settle(); }
      else if (st.turn) {
        if (st.aim || r.aim) H.aim(H.G(st.turn), st.aim || r.aim);
        const meBlocks = st.blocks && Object.keys(st.blocks).every(k => k.startsWith('me:'));   // t103: the person's blocks; t99: AI seats' blocks
        H.turn(st.turn, { attack: st.attack, blocks: meBlocks ? undefined : st.blocks, main1: st.crew ? () => { const v = H.ref(st.crew).o; v.crewedKey = H.G(st.crew.split(':')[0]).turnKey; H.G(st.crew.split(':')[0]).dirty(); } : st.main1Cast ? () => { H.cast(st.main1Cast, { aim: st.main1Aim }); if (st.aim || r.aim) H.aim(H.G(st.turn), st.aim || r.aim); } : undefined, main2: () => { for (const s of Object.keys((r.expect || {}).kws || {})) seen[s] = H.kws(s); } }, meBlocks ? { me: { blocks: st.blocks } } : undefined);   // t103: blocks { "me:Blocker": "seat:Attacker" } (the person's seat blocks)
      }
    }
    const x = r.expect || {};
    for (const k of Object.keys(x.kws || {})) if (!(k in seen)) seen[k] = H.kws(k);   // no turn step: as it stands now
    for (const [s, z] of Object.entries(x.zone || {})) check(`${label}: ${s} in ${z}`, zoneOf(H, s) === z, zoneOf(H, s));
    for (const [s, n] of Object.entries(x.n || {})) { const [seat, z] = s.split(':'); const k = z === 'battlefield' ? H.G(seat).bf.length : H.G(seat).you[z].length; check(`${label}: ${s} holds ${n}`, k === n, k); }   // t14: cards in a seat's zone
    for (const [s, n] of Object.entries(x.life || {})) check(`${label}: ${s} life ${n}`, H.G(s).you.life === n, H.G(s).you.life);
    for (const [s, n] of Object.entries(x.poison || {})) check(`${label}: ${s} poison ${n}`, (H.G(s).you.poison || 0) === n, H.G(s).you.poison);   // t19
    for (const [s, n] of Object.entries(x.ctr || {})) check(`${label}: ${s} ${x.ctrKind || '+1/+1'} counters ${n}`, H.ctr(s, x.ctrKind) === n, H.ctr(s, x.ctrKind));
    for (const [s, v] of Object.entries(x.faceDown || {})) { const { o } = H.ref(s); check(`${label}: ${s} face ${v ? 'down' : 'up'}`, !!o && !!o.faceDown === v, o ? !!o.faceDown : 'gone'); }   // t41
    for (const [s, v] of Object.entries(x.goaded || {})) { const { o } = H.ref(s); check(`${label}: ${s} ${v ? '' : 'not '}goaded`, !!o && !!o.goad === v, o ? o.goad || null : 'gone'); }   // t60
    for (const [s, v] of Object.entries(x.tapped || {})) { const { o } = H.ref(s); check(`${label}: ${s} ${v ? 'tapped' : 'untapped'}`, !!o && !!o.tapped === v, o ? !!o.tapped : 'gone'); }   // t60
    for (const [s, v] of Object.entries(x.pt || {})) check(`${label}: ${s} is ${v}`, H.pt(s) === v, H.pt(s));
    for (const [k, want] of Object.entries(x.offers || {})) { const [s, mode] = k.split('|'), g = H.G(s.split(':')[0]), o = H.find(s, ['hand']); const was = H.t.active; H.t.active = g; for (const m of x.offersPool || []) g.you.pool.push(m);   // t22: the person is offered that cast (live/legal.js castCandidates), with only offersPool in the pool
      const ok = !!o && require('../engine2/live/legal').castCandidates(g).some(m => (m.obj || m.o || m.card) === o && m.mode === mode); g.you.pool.length = 0; H.t.active = was; check(`${label}: ${k} offered ${want}`, ok === want, ok); }
    for (const [s, ss] of Object.entries(x.subs || {})) { const { g, o } = H.ref(s); const have = o ? require('../engine2/sim/filter').subsOf(o.home || g, o) : 'gone'; check(`${label}: ${s} has subtypes ${ss}`, o && ss.every(k => have.includes(k)), have); }   // t22
    for (const [s, ts] of Object.entries(x.types || {})) { const { g, o } = H.ref(s); const h = o && (o.home || g); const have = o ? ['artifact', 'creature', 'land', 'enchantment', 'planeswalker'].filter(k => (h.chars(o), k === 'creature' ? h.isCreature(o) : o.def.types.has(k))) : 'gone'; check(`${label}: ${s} is ${ts}`, o && JSON.stringify(have) === JSON.stringify(ts), have); }   // t22: exactly these card types
    for (const [s, ks] of Object.entries(x.kws || {})) check(`${label}: ${s} has ${ks}`, ks.every(k => (seen[s] || []).includes(k)), seen[s]);
    if (x.asked) { let i = 0; for (const q of H.asked) if (i < x.asked.length && q.startsWith(x.asked[i])) i++; check(`${label}: asked in order ${x.asked.join(' > ')}`, i === x.asked.length, H.asked); }
    for (const q of x.notAsked || []) check(`${label}: not asked ${q}`, !H.asked.some(a => a.startsWith(q)), H.asked);
    if (x.skips != null) check(`${label}: ${x.skips} gaps`, H.skips().length === x.skips, H.skips());
    for (const re of x.log || []) check(`${label}: log /${re}/`, H.log(new RegExp(re), 400).length > 0);
    for (const re of x.noLog || []) check(`${label}: no log /${re}/`, H.log(new RegExp(re), 400).length === 0, H.log(new RegExp(re), 5));
  } catch (e) { check(`${label}: ran`, false, e.stack.split('\n').slice(0, 3).join(' ')); }
}
console.log(`\n${path.basename(tablePath)}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
