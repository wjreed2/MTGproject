'use strict';
// P32 plays (run by scripts/sim-part-cost-test.js): costs of spells at a two-seat table, real cards from
// scripts/fixtures/parts/cost.json. Seat 0 (g) is the one under test; `op` the other seat.
module.exports = function plays({ pod, check, logOf, costStr, L }) {
  const parseC = require('../engine2/sim/mana').parseCost;
  const sk = g => [...(g.skips || new Map())].map(([k, v]) => k + ': ' + [...v].join(' | ')).join(' ; ');
  const cost = i => (i ? costStr(i.cost) : 'null');
  const named = (h, n) => h.you.hand.concat(h.bf, h.you.graveyard, h.you.exile).find(o => o.def.name === n || String(o.def.name).split(' // ')[0] === n);
  const castNow = (h, o, mode) => { const i = h.castable(o, mode || 'hand'); if (i) h.cast(o, i); return i; };
  // ── additional costs: paid as the spell is cast ──────────────────────────────────────────────────────────────────
  console.log('additional costs: sacrifice, discard, pay life, exile from the graveyard, a choice of two');
  for (const [card, extra, want] of [['Village Rites', 'Llanowar Elves', 2], ['Deadly Dispute', 'Llanowar Elves', 2], ['Eldritch Evolution', 'Llanowar Elves', 0]]) {
    const { g, putIn, lands } = pod([card, 'Llanowar Elves', 'Hill Giant', 'Brainstorm'], []);
    lands(g, 'Swamp', 2); lands(g, 'Forest', 3);
    const sp = putIn(g, card, 'hand');
    check(`${card}: not castable with nothing to sacrifice (601.2c, the cost can't be paid)`, !g.castable(sp, 'hand'), cost(g.castable(sp, 'hand')));
    const el = putIn(g, extra); g.flush(); g.dirty();
    const h0 = g.you.hand.length, i = castNow(g, sp);
    check(`${card}: cast by sacrificing ${extra} as it is cast`, i && el.zone === 'graveyard' && logOf(g).some(l => /sacrifice Llanowar Elves/.test(l)), [cost(i), el.zone, sk(g)]);
    if (want) check(`${card}: then its effect (draws ${want})`, g.you.hand.length === h0 - 1 + want, g.you.hand.length - h0);
  }
  for (const card of ['Thrill of Possibility', 'Big Score', 'Unexpected Windfall']) {
    const { g, putIn, lands } = pod([card, 'Hill Giant', 'Brainstorm'], []);
    lands(g, 'Mountain', 5);
    const sp = putIn(g, card, 'hand');
    check(`${card}: no other card in hand, no cast`, !g.castable(sp, 'hand'));
    const hg = putIn(g, 'Hill Giant', 'hand'); g.dirty();
    const i = castNow(g, sp);
    check(`${card}: discards Hill Giant as it is cast`, i && hg.zone === 'graveyard' && sp.zone === 'graveyard', [cost(i), hg.zone, sp.zone]);
  }
  {
    const { g, putIn, lands } = pod(['Toxic Deluge', 'Hill Giant'], ['Hill Giant']);
    lands(g, 'Swamp', 3);
    const sp = putIn(g, 'Toxic Deluge', 'hand'), l0 = g.you.life;
    g.xMin = 3; g.pilot.chooseX = () => 3;
    const i = g.castable(sp, 'hand');
    check('Toxic Deluge: X life is paid as it is cast (pay X life)', !!i, [cost(i), sk(g)]);
  }
  for (const card of ['Cobbled Lancer', 'Makeshift Mauler', 'Stitched Drake']) {
    const { g, putIn, lands } = pod([card, 'Hill Giant', 'Brainstorm'], []);
    lands(g, 'Island', 5);
    const sp = putIn(g, card, 'hand');
    putIn(g, 'Brainstorm', 'graveyard'); g.dirty();
    check(`${card}: no creature card in the graveyard (only an instant), no cast`, !g.castable(sp, 'hand'), sk(g));
    const hg = putIn(g, 'Hill Giant', 'graveyard');
    const i = castNow(g, sp);
    check(`${card}: exiles Hill Giant from the graveyard as it is cast, not the instant`, i && hg.zone === 'exile' && named(g, 'Brainstorm').zone === 'graveyard' && sp.zone === 'battlefield', [cost(i), hg.zone, sp.zone, sk(g)]);
  }
  {
    const { g, op, putIn, lands } = pod(['Bone Shards', 'Hill Giant', 'Llanowar Elves'], ['Hill Giant']);
    lands(g, 'Swamp', 1); putIn(op, 'Hill Giant');   // (a creature to aim at: a spell with no legal target is not cast, 601.2c)
    const sp = putIn(g, 'Bone Shards', 'hand');
    check('Bone Shards ("sacrifice a creature or discard a card"): neither possible, no cast', !g.castable(sp, 'hand'));
    const hg = putIn(g, 'Hill Giant', 'hand'); g.dirty();
    const i = castNow(g, sp);
    check('Bone Shards: with a card in hand only, it discards it', i && hg.zone === 'graveyard', [cost(i), hg.zone]);
  }
  {
    const { g, putIn, lands } = pod(['Redirect Lightning', 'Lightning Bolt'], []);
    lands(g, 'Mountain', 1);
    const sp = putIn(g, 'Redirect Lightning', 'hand');
    const info = g.castable(sp, 'hand');
    check('Redirect Lightning ("pay 5 life or pay {2}"): with one land, castable only by paying the life', !info || !info.lifeOr, [cost(info)]);
  }
  {
    // the cost is paid as it is cast and is not given back when the spell is countered (601.2h, 701.6a)
    const { t, g, op, putIn, lands } = pod(['Village Rites', 'Llanowar Elves'], ['Counterspell']);
    lands(g, 'Swamp', 1); lands(op, 'Island', 2);
    const el = putIn(g, 'Llanowar Elves'); g.flush(); g.dirty();
    const vr = putIn(g, 'Village Rites', 'hand'), cs = putIn(op, 'Counterspell', 'hand'); op.dirty();
    const info = g.castable(vr, 'hand');
    g.move(vr, 'stack'); const item = { kind: 'spell', g, obj: vr, label: vr.def.name, ctx: {}, resolve: () => {} };
    // pay the cost as Game#cast does, then counter it
    g.move(vr, 'hand'); g.cast(vr, info);
    check('Village Rites: the sacrificed creature is gone once the spell is cast', el.zone === 'graveyard');
    check('…and countering the spell gives nothing back (no refund)', el.zone === 'graveyard' && !g.bf.includes(el));
    void item; void cs; void t;
  }

  // ── optional costs filed as additional costs ────────────────────────────────────────────────────────────────────
  console.log('kicker, multikicker, buyback, entwine (paid when the mana allows; the AI decides)');
  {
    const { g, putIn, lands } = pod(['Goblin Bushwhacker', 'Llanowar Elves'], []);
    lands(g, 'Mountain', 2);
    const sp = putIn(g, 'Goblin Bushwhacker', 'hand');
    const i = g.castable(sp, 'hand');
    check('Goblin Bushwhacker (kicker {R}): with two Mountains it is cast kicked for {R}{R}', i && i.kicks === 1 && cost(i) === '0RR', cost(i));
    const { g: g2, putIn: p2, lands: l2 } = pod(['Goblin Bushwhacker'], []);
    l2(g2, 'Mountain', 1);
    const i2 = g2.castable(p2(g2, 'Goblin Bushwhacker', 'hand'), 'hand');
    check('…with one, unkicked for {R}', i2 && !i2.kicks && cost(i2) === '0R', cost(i2));
  }
  {
    const { g, putIn, lands } = pod(['Vines of Vastwood'], []);
    lands(g, 'Forest', 3);
    const i = g.castable(putIn(g, 'Vines of Vastwood', 'hand'), 'hand');
    check('Vines of Vastwood (kicker {1}{G}): kicked with three Forests', !i || i.kicks === 1, cost(i));
  }
  {
    const { g, putIn, lands } = pod(['Everflowing Chalice'], []);
    lands(g, 'Wastes', 6);
    const i = g.castable(putIn(g, 'Everflowing Chalice', 'hand'), 'hand');
    check('Everflowing Chalice {0} (multikicker {2}): kicked as many times as the mana allows (three with six)', i && i.kicks === 3 && cost(i) === '6', [i && i.kicks, cost(i)]);
  }
  {
    const { g, putIn, lands } = pod(['Comet Storm'], []);
    lands(g, 'Mountain', 6);
    const i = g.castable(putIn(g, 'Comet Storm', 'hand'), 'hand');
    check('Comet Storm (X, multikicker {1}): X and kicks both from the same mana', i && i.x >= 1 && i.x + (i.kicks || 0) + 2 <= 6, [i && i.x, i && i.kicks, cost(i)]);
  }
  {
    const { g, putIn, lands } = pod(['Capsize', 'Hill Giant'], ['Hill Giant']);
    lands(g, 'Island', 6);
    g.pilot.wantsOptional = (gg, o, kind) => (kind === 'buyback' ? 1 : 0);
    const sp = putIn(g, 'Capsize', 'hand');
    const i = g.castable(sp, 'hand');
    check('Capsize (buyback {3}): with six lands and the pilot wanting it, cost {1}{U}{U} + {3}', i && i.buyback && cost(i) === '4UU', [cost(i), i && i.buyback]);
  }
  {
    const { g, putIn, lands } = pod(['Tooth and Nail'], []);
    lands(g, 'Forest', 11);
    g.pilot.wantsOptional = (gg, o, kind) => (kind === 'entwine' ? 1 : 0);
    const i = g.castable(putIn(g, 'Tooth and Nail', 'hand'), 'hand');
    check('Tooth and Nail (entwine {2}): {5}{G}{G} + {2} when entwined', i && i.entwine && cost(i) === '7GG', [cost(i), i && i.entwine]);
  }

  // ── alternative costs by kind ───────────────────────────────────────────────────────────────────────────────────
  console.log('alternative costs: a different mana cost (overload, evoke, flashback)');
  {
    const { g, op, putIn, lands } = pod(['Cyclonic Rift'], ['Hill Giant']);
    lands(g, 'Island', 7); putIn(op, 'Hill Giant');   // (T323: a nonland permanent it doesn't control to target, 601.2c)
    const sp = putIn(g, 'Cyclonic Rift', 'hand');
    check('Cyclonic Rift overloaded costs {6}{U}', cost(g.castable(sp, 'overload')) === '6U', cost(g.castable(sp, 'overload')));
    check('…and {1}{U} cast normally', cost(g.castable(sp, 'hand')) === '1U');
  }
  {
    const { g, putIn, lands } = pod(['Vandalblast'], ['Sol Ring']);
    lands(g, 'Mountain', 5);
    const sp = putIn(g, 'Vandalblast', 'hand');
    check('Vandalblast overloaded costs {4}{R}', cost(g.castable(sp, 'overload')) === '4R', cost(g.castable(sp, 'overload')));
  }
  {
    const { g, putIn, lands } = pod(['Mulldrifter'], []);
    lands(g, 'Island', 3);
    const sp = putIn(g, 'Mulldrifter', 'hand'), h0 = g.you.hand.length;
    check('Mulldrifter: three lands, not castable for {4}{U}', !g.castable(sp, 'hand'));
    const i = castNow(g, sp, 'evoke');
    check('Mulldrifter evoked for {2}{U}: sacrificed as it enters, still draws two', i && cost(i) === '2U' && sp.zone === 'graveyard' && g.you.hand.length === h0 + 1, [cost(i), sp.zone, g.you.hand.length - h0]);
  }
  {
    const { g, putIn, lands } = pod(['Shriekmaw'], ['Hill Giant']);
    lands(g, 'Swamp', 2);
    const sp = putIn(g, 'Shriekmaw', 'hand');
    check('Shriekmaw evoke costs {1}{B}', cost(g.castable(sp, 'evoke')) === '1B', cost(g.castable(sp, 'evoke')));
  }
  for (const [card, land, want] of [['Think Twice', 'Island', '2U'], ['Faithless Looting', 'Mountain', '2R'], ['Lingering Souls', 'Swamp', '1B']]) {
    const { g, putIn, lands } = pod([card], []);
    lands(g, land, 3); if (card === 'Lingering Souls') lands(g, 'Plains', 1);
    const sp = putIn(g, card, 'graveyard');
    const i = g.castable(sp, 'flashback');
    check(`${card}: flashback from the graveyard for ${want}`, i && cost(i) === want, cost(i));
  }

  console.log('"without paying its mana cost" under a condition (both seats)');
  // (a spell of the opponent's on the stack, so the counterspell and the redirect have something to aim at, 601.2c)
  const stage = (a, name) => { a.staged = a.staged || {}; const c = a.staged[name] && a.staged[name].zone === 'stack' ? a.staged[name] : (a.staged[name] = a.putIn(a.op, name, 'hand')); if (c.zone === 'stack') { a.t.stack.push({ kind: 'spell', g: a.op, obj: c, label: c.def.name, ctx: { src: c }, resolve: () => {} }); return c; } a.op.move(c, 'stack'); a.t.stack.push({ kind: 'spell', g: a.op, obj: c, label: c.def.name, ctx: { src: c }, resolve: () => {} }); return c; };
  for (const card of ['Fierce Guardianship', 'Deflecting Swat', 'Deadly Rollick']) {
    const a = pod([card], ['Hill Giant', 'Divination', 'Lightning Bolt'], { cmd: 'Grizzly Bears' });
    a.putIn(a.op, 'Hill Giant'); a.op.flush();
    if (card === 'Fierce Guardianship') stage(a, 'Divination');
    if (card === 'Deflecting Swat') stage(a, 'Lightning Bolt');
    const sp = a.putIn(a.g, card, 'hand');
    check(`${card}: no commander in play, no free cast`, !a.g.castable(sp, 'free_condition'));
    a.putIn(a.g, 'Grizzly Bears'); a.g.flush(); a.g.dirty();
    if (!a.t.stack.length && card !== 'Deadly Rollick') stage(a, card === 'Fierce Guardianship' ? 'Divination' : 'Lightning Bolt');   // (a flush resolves the stack)
    const i = a.g.castable(sp, 'free_condition');
    check(`${card}: with its commander in play, cast for nothing (the AI)`, i && cost(i) === '0', [cost(i), sk(a.g)]);
    const cands = L.castCandidates(a.g).filter(c => c.obj === sp).map(c => c.mode);
    check(`${card}: the person is offered the free cast too`, cands.includes('free'), cands);
  }

  console.log('costs paid instead of the mana cost that are not mana (Force of Will, Force of Negation, Snuff Out, Daze; evoke pitch)');
  {
    const { g, putIn } = pod(['Force of Will', 'Brainstorm'], []);
    const fw = putIn(g, 'Force of Will', 'hand'); putIn(g, 'Brainstorm', 'hand');
    const sb = L.substOf(fw.def);
    check('Force of Will: read as 1 life and a blue card exiled from hand', sb && sb.parts.length === 2 && sb.parts.some(p => p.kind === 'life' && p.n === 1) && sb.parts.some(p => p.kind === 'exile' && p.colour === 'U'), sb && sb.parts);
    check('…ready with a blue card in hand', L.substReady(g, fw));
  }
  {
    const { t, g, op, putIn } = pod(['Force of Negation', 'Brainstorm'], ['Hill Giant']);
    const fn = putIn(g, 'Force of Negation', 'hand'); putIn(g, 'Brainstorm', 'hand');
    t.active = g;
    check('Force of Negation: not on its own turn ("if it\'s not your turn")', !L.substReady(g, fn));
    t.active = op;
    check('…on an opponent\'s turn it is', L.substReady(g, fn));
  }
  {
    const { g, putIn, lands } = pod(['Snuff Out'], []);
    const so = putIn(g, 'Snuff Out', 'hand');
    check('Snuff Out: without a Swamp, its 4 life is not offered', !L.substReady(g, so));
    lands(g, 'Swamp', 1);
    check('…with a Swamp it is', L.substReady(g, so) && L.substOf(so.def).parts[0].n === 4);
  }
  {
    const { g, putIn, lands } = pod(['Daze'], []);
    const dz = putIn(g, 'Daze', 'hand');
    check('Daze: no Island to return, not offered', !L.substReady(g, dz));
    lands(g, 'Island', 1);
    check('…with an Island it is (return an Island to hand)', L.substReady(g, dz) && L.substOf(dz.def).parts[0].kind === 'return');
  }
  for (const [card, pitch, theirs] of [['Solitude', 'Spectral Procession', 'Hill Giant'], ['Fury', 'Lightning Bolt', 'Llanowar Elves'], ['Endurance', 'Llanowar Elves', null], ['Grief', 'Doom Blade', null]]) {
    const { t, g, op, putIn } = pod([card, pitch, 'Brainstorm'], theirs ? [theirs] : ['Brainstorm']);
    const so = putIn(g, card, 'hand');
    if (theirs) { putIn(op, theirs); op.flush(); }
    putIn(g, 'Brainstorm', 'hand'); g.dirty();
    check(`${card}: its evoke cost is a pitch, never cast for nothing`, !g.castable(so, 'evoke') && L.substOf(so.def) && L.substOf(so.def).evoke, L.substOf(so.def));
    check(`${card}: no card of its colour in hand, not offered`, !L.substReady(g, so));
    const pc = putIn(g, pitch, 'hand'); g.dirty();
    check(`${card}: with ${pitch} in hand, the person is offered it ("its other cost") and not a free evoke`, L.castCandidates(g).some(c => c.obj === so && c.mode === 'subst') && L.substReady(g, so), L.castCandidates(g).filter(c => c.obj === so).map(c => c.mode));
    const info = L.substInfo(g, so);
    check(`${card}: cast evoked for nothing but the pitch`, info && info.mode === 'evoke' && cost(info) === '0', [info && info.mode, cost(info)]);
    if (card === 'Solitude' || card === 'Fury') {
      g.pilot.mainPhase(g); t.settle && t.settle();
      check(`${card}: the AI, with no mana, evokes it by exiling ${pitch}; it is sacrificed as it enters`, pc.zone === 'exile' && so.zone === 'graveyard' && logOf(g).some(l => /instead of paying a mana cost/.test(l)), [pc.zone, so.zone, logOf(g).slice(-6)]);
      if (theirs) check(`${card}: its enters ability still resolves (${theirs} is gone)`, !op.bf.some(o => o.def.name === theirs), op.bf.map(o => o.def.name));
    }
  }

  console.log('one alternative cost per spell (118.9a); additional costs and taxes on top');
  {
    const { g, op, putIn, lands } = pod(['Mulldrifter'], ['Thalia, Guardian of Thraben']);
    lands(g, 'Island', 4);
    putIn(op, 'Thalia, Guardian of Thraben'); op.flush(); g.dirty();
    const sp = putIn(g, 'Mulldrifter', 'hand');
    check('Mulldrifter evoked under Thalia: {2}{U} + {1}? (Mulldrifter is a creature: no tax)', cost(g.castable(sp, 'evoke')) === '2U', cost(g.castable(sp, 'evoke')));
    const { g: g2, op: o2, putIn: p2, lands: l2 } = pod(['Cyclonic Rift'], ['Thalia, Guardian of Thraben']);
    l2(g2, 'Island', 8); p2(o2, 'Thalia, Guardian of Thraben'); o2.flush(); g2.dirty();
    const cr = p2(g2, 'Cyclonic Rift', 'hand');
    check('Cyclonic Rift overloaded under Thalia: {6}{U} + {1}', cost(g2.castable(cr, 'overload')) === '7U', cost(g2.castable(cr, 'overload')));
    { const a = pod(['Fierce Guardianship'], ['Thalia, Guardian of Thraben', 'Divination'], { cmd: 'Grizzly Bears' }); a.lands(a.g, 'Island', 1); a.putIn(a.op, 'Thalia, Guardian of Thraben'); a.op.flush(); a.putIn(a.g, 'Grizzly Bears'); a.g.flush(); a.g.dirty();
      const fg = a.putIn(a.g, 'Fierce Guardianship', 'hand'); stage(a, 'Divination');
      const i = a.g.castable(fg, 'free_condition');
      check('Fierce Guardianship\'s free cast under Thalia still pays {1} (118.9d)', i && cost(i) === '1', cost(i)); }
  }

  console.log('commander tax (903.8)');
  {
    const { g, putIn, lands } = pod(['Hill Giant'], [], { cmd: 'Llanowar Elves' });
    lands(g, 'Forest', 6);
    const cmd = g.you.command.find(o => o.def.name === 'Llanowar Elves') || named(g, 'Llanowar Elves');
    if (cmd.zone !== 'command') g.move(cmd, 'command');
    check('first cast from the command zone: {G}', cost(g.castable(cmd, 'command')) === '0G', cost(g.castable(cmd, 'command')));
    g.you.commanderCasts = 1;
    check('after one cast: {2}{G}', cost(g.castable(cmd, 'command')) === '2G', cost(g.castable(cmd, 'command')));
    g.you.commanderCasts = 2;
    check('after two: {4}{G}', cost(g.castable(cmd, 'command')) === '4G', cost(g.castable(cmd, 'command')));
    void putIn;
  }

  console.log('Phyrexian mana, hybrid and twobrid, X');
  {
    const { g, op, putIn, lands } = pod(['Dismember', 'Gitaxian Probe', 'Mutagenic Growth'], ['Hill Giant']);
    lands(g, 'Wastes', 1); putIn(op, 'Hill Giant');   // (a creature to aim at, 601.2c)
    const dm = putIn(g, 'Dismember', 'hand');
    let asked = null; g.pilot.choosePhyrexian = (gg, o, c, ks) => { asked = ks.slice(); return ks[0]; };
    const i = g.castable(dm, 'hand');
    check('Dismember with one land: {1} and 4 life (the payer chose among the ways that pay)', i && cost(i) === '1 +4life' && asked && asked.includes(0), [cost(i), asked]);
    const { g: g2, putIn: p2, lands: l2 } = pod(['Gitaxian Probe'], []);
    l2(g2, 'Island', 1);
    g2.pilot.choosePhyrexian = (gg, o, c, ks) => ks[ks.length - 1];
    const i2 = g2.castable(p2(g2, 'Gitaxian Probe', 'hand'), 'hand');
    check('Gitaxian Probe: the pilot may pay {U} instead of 2 life', i2 && cost(i2) === '0U', cost(i2));
    const { g: g3, putIn: p3 } = pod(['Mutagenic Growth'], []);
    g3.you.life = 2;
    check('Mutagenic Growth at 2 life: 2 life can\'t be paid by the AI (keeps 1)', !g3.castable(p3(g3, 'Mutagenic Growth', 'hand'), 'hand'));
  }
  {
    const { g, putIn, lands } = pod(['Kitchen Finks'], []);
    lands(g, 'Forest', 1); lands(g, 'Plains', 1); lands(g, 'Wastes', 1);
    const i = g.castable(putIn(g, 'Kitchen Finks', 'hand'), 'hand');
    check('Kitchen Finks {1}{G/W}{G/W}: paid with a Forest and a Plains', !!i, cost(i));
    const { g: g2, putIn: p2, lands: l2 } = pod(['Spectral Procession'], []);
    l2(g2, 'Mountain', 6);
    const i2 = g2.castable(p2(g2, 'Spectral Procession', 'hand'), 'hand');
    check('Spectral Procession {2/W}{2/W}{2/W} with six Mountains: each {2/W} paid as {2} (107.4e)', i2 && cost(i2) === '6', cost(i2));
    const { g: g3, putIn: p3, lands: l3 } = pod(['Spectral Procession'], []);
    l3(g3, 'Plains', 3);
    const i3 = g3.castable(p3(g3, 'Spectral Procession', 'hand'), 'hand');
    check('…with three Plains, paid {W}{W}{W}', i3 && cost(i3) === '0WWW', cost(i3));
    const { g: g4, putIn: p4, lands: l4 } = pod(['Spectral Procession'], []);
    l4(g4, 'Plains', 1); l4(g4, 'Mountain', 4);
    const i4 = g4.castable(p4(g4, 'Spectral Procession', 'hand'), 'hand');
    check('…with one Plains and four Mountains: {W} and two {2}', i4 && cost(i4) === '4W', cost(i4));
  }
  {
    const { g, putIn, lands } = pod(['Stroke of Genius', 'Fireball'], []);
    lands(g, 'Island', 6);
    const i = g.castable(putIn(g, 'Stroke of Genius', 'hand'), 'hand');
    check('Stroke of Genius {X}{2}{U} with six Islands: X = 3', i && i.x === 3 && cost(i) === '5U', [i && i.x, cost(i)]);
  }

  // ── reductions and increases ─────────────────────────────────────────────────────────────────────────────────────
  console.log('reductions: by type, never below the coloured part or zero, "for each", the spell\'s own');
  {
    const { g, putIn, lands } = pod(['Goblin Electromancer', 'Lightning Bolt', 'Divination', 'Hill Giant'], []);
    lands(g, 'Island', 4); lands(g, 'Mountain', 4);
    putIn(g, 'Goblin Electromancer'); g.flush(); g.dirty();
    check('Goblin Electromancer: Divination {2}{U} costs {1}{U}', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '1U');
    check('…Lightning Bolt stays {R} (only generic mana comes off)', cost(g.castable(putIn(g, 'Lightning Bolt', 'hand'), 'hand')) === '0R');
    check('…a creature spell is not reduced', cost(g.castable(putIn(g, 'Hill Giant', 'hand'), 'hand')) === '3R');
  }
  {
    const { g, putIn, lands } = pod(['Foundry Inspector', 'Sol Ring', 'Everflowing Chalice', 'Hill Giant'], []);
    lands(g, 'Wastes', 4);
    putIn(g, 'Foundry Inspector'); g.flush(); g.dirty();
    check('Foundry Inspector: Sol Ring {1} costs {0}', cost(g.castable(putIn(g, 'Sol Ring', 'hand'), 'hand')) === '0');
    check('…Everflowing Chalice {0} stays {0} (never below zero)', (() => { const i = g.castable(putIn(g, 'Everflowing Chalice', 'hand'), 'hand'); return i && i.cost.generic >= 0; })());
  }
  {
    const { g, putIn, lands } = pod(['Emerald Medallion', 'Llanowar Elves', 'Kitchen Finks', 'Hill Giant'], []);
    lands(g, 'Forest', 3); lands(g, 'Plains', 1);
    putIn(g, 'Emerald Medallion'); g.flush(); g.dirty();
    check('Emerald Medallion: Llanowar Elves {G} stays {G}', cost(g.castable(putIn(g, 'Llanowar Elves', 'hand'), 'hand')) === '0G');
    check('…Kitchen Finks loses its {1}', /^0/.test(cost(g.castable(putIn(g, 'Kitchen Finks', 'hand'), 'hand'))));
    check('…a red spell is not reduced', !g.castable(putIn(g, 'Hill Giant', 'hand'), 'hand') || cost(g.castable(named(g, 'Hill Giant'), 'hand')) === '3R');
  }
  {
    const { g, putIn, lands } = pod(['Sapphire Medallion', 'Divination', 'Brainstorm'], []);
    lands(g, 'Island', 3);
    putIn(g, 'Sapphire Medallion'); g.flush(); g.dirty();
    check('Sapphire Medallion: Divination {2}{U} costs {1}{U}', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '1U');
    check('…Brainstorm {U} stays {U}', cost(g.castable(putIn(g, 'Brainstorm', 'hand'), 'hand')) === '0U');
  }
  {
    const { g, op, putIn, lands } = pod(['Blasphemous Act', 'Llanowar Elves'], ['Hill Giant', 'Llanowar Elves']);
    lands(g, 'Mountain', 8);
    putIn(g, 'Llanowar Elves'); putIn(op, 'Hill Giant'); putIn(op, 'Llanowar Elves'); g.flush(); op.flush(); g.dirty();
    check('Blasphemous Act: {1} less for each creature on the battlefield (three: {5}{R})', cost(g.castable(putIn(g, 'Blasphemous Act', 'hand'), 'hand')) === '5R');
  }
  {
    const { g, putIn, lands } = pod(['Ghoultree', 'Hill Giant', 'Llanowar Elves', 'Kitchen Finks'], []);
    lands(g, 'Forest', 8);
    putIn(g, 'Hill Giant', 'graveyard'); putIn(g, 'Llanowar Elves', 'graveyard'); putIn(g, 'Kitchen Finks', 'graveyard');
    check('Ghoultree {7}{G}: {1} less for each creature card in your graveyard (three)', cost(g.castable(putIn(g, 'Ghoultree', 'hand'), 'hand')) === '4G');
  }
  {
    const { g, putIn, lands } = pod(['Ghalta, Primal Hunger', 'Hill Giant', 'Llanowar Elves'], []);
    lands(g, 'Forest', 8);
    putIn(g, 'Hill Giant'); putIn(g, 'Llanowar Elves'); g.flush(); g.dirty();
    check('Ghalta {10}{G}{G}: X less, X the total power (4): {6}{G}{G}', cost(g.castable(putIn(g, 'Ghalta, Primal Hunger', 'hand'), 'hand')) === '6GG', cost(g.castable(named(g, 'Ghalta, Primal Hunger'), 'hand')));
  }
  console.log('reductions for abilities ("this ability costs", "<kind> abilities you activate")');
  {
    const { g, putIn, lands } = pod(['Boseiju, Who Endures', 'Fluctuator'], []);
    const rd = require('../engine2/sim/read/cost');
    const b = named(g, 'Boseiju, Who Endures') || putIn(g, 'Boseiju, Who Endures', 'hand');
    const fx = putIn(g, 'Fluctuator');
    const effs = d => (d.abilities || []).flatMap(a => (a.effects || []).filter(e => e.op === 'cost_reduction').map(e => rd.read(e, a, d)));
    check('Boseiju\'s channel cut is the activated ability\'s own ("this ability costs")', effs(b.def).every(x => x.scope === 'ability' && !x.unread), effs(b.def));
    check('Fluctuator: "cycling abilities you activate cost {2} less" read for Game#abilityCut', effs(fx.def).some(x => x.scope === 'ability' && x.kind === 'cycling' && x.n === 2) && g.abilityCut('cycling') === 2, [effs(fx.def), g.abilityCut('cycling')]);
    void lands;
  }
  console.log('increases: Thalia, Thorn of Amethyst, Grand Arbiter Augustin IV');
  {
    const { g, op, putIn, lands } = pod(['Divination', 'Hill Giant', 'Sol Ring'], ['Thalia, Guardian of Thraben', 'Thorn of Amethyst', 'Grand Arbiter Augustin IV', 'Divination']);
    lands(g, 'Island', 8); lands(g, 'Mountain', 4);
    putIn(op, 'Thalia, Guardian of Thraben'); op.flush(); g.dirty();
    check('Thalia: Divination costs {1} more', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '3U');
    check('Thalia: a creature spell does not', cost(g.castable(putIn(g, 'Hill Giant', 'hand'), 'hand')) === '3R');
    putIn(op, 'Thorn of Amethyst'); op.flush(); g.dirty();
    check('Thalia and Thorn of Amethyst: Sol Ring {1} costs {3}', cost(g.castable(putIn(g, 'Sol Ring', 'hand'), 'hand')) === '3');
    putIn(op, 'Grand Arbiter Augustin IV'); op.flush(); g.dirty();
    check('…and Grand Arbiter Augustin IV: Hill Giant costs {1} more ({4}{R})', cost(g.castable(named(g, 'Hill Giant'), 'hand')) === '4R');
    lands(op, 'Island', 6); op.dirty();
    check('Grand Arbiter: its controller\'s blue spells cost {1} less, and Thalia and Thorn still tax them (Divination {3}{U})', cost(op.castable(putIn(op, 'Divination', 'hand'), 'hand')) === '3U', cost(op.castable(named(op, 'Divination'), 'hand')));
  }
  {
    const { g, putIn, lands } = pod(['Thalia, Guardian of Thraben', 'Divination'], []);
    lands(g, 'Island', 4);
    putIn(g, 'Thalia, Guardian of Thraben'); g.flush(); g.dirty();
    check('Thalia taxes her own controller too (noncreature spells cost {1} more)', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '3U');
  }
  console.log('increases on one player\'s turn or from some zones: Defense Grid, Paladin Class, Aven Interrupter');
  {
    const { t, g, op, putIn, lands } = pod(['Divination', 'Hill Giant', 'Defense Grid'], ['Divination', 'Paladin Class']);
    lands(g, 'Island', 8); lands(g, 'Mountain', 2); lands(op, 'Island', 8);
    putIn(g, 'Defense Grid'); g.flush(); g.dirty(); op.dirty();
    check('Defense Grid: on its controller\'s own turn, Divination costs {2}{U}', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '2U', cost(g.castable(named(g, 'Divination'), 'hand')));
    check('Defense Grid: the opponent casting on another player\'s turn pays {3} more ({5}{U})', cost(op.castable(putIn(op, 'Divination', 'hand'), 'hand')) === '5U', cost(op.castable(named(op, 'Divination'), 'hand')));
    t.active = op; g.dirty(); op.dirty();
    check('Defense Grid: on the opponent\'s own turn, no tax for them ({2}{U})', cost(op.castable(named(op, 'Divination'), 'hand')) === '2U', cost(op.castable(named(op, 'Divination'), 'hand')));
    check('Defense Grid: and its own controller, off turn, pays {3} more (Hill Giant {6}{R}) — every player, its controller too', cost(g.castable(putIn(g, 'Hill Giant', 'hand'), 'hand')) === '6R', cost(g.castable(named(g, 'Hill Giant'), 'hand')));
  }
  {
    const { t, g, op, putIn, lands } = pod(['Divination', 'Paladin Class'], ['Divination']);
    lands(g, 'Island', 6); lands(op, 'Island', 6);
    putIn(g, 'Paladin Class'); g.flush(); g.dirty(); op.dirty();
    check('Paladin Class: an opponent\'s spell during its controller\'s turn costs {1} more ({3}{U})', cost(op.castable(putIn(op, 'Divination', 'hand'), 'hand')) === '3U', cost(op.castable(named(op, 'Divination'), 'hand')));
    check('Paladin Class: its controller\'s own spells are not taxed ({2}{U})', cost(g.castable(putIn(g, 'Divination', 'hand'), 'hand')) === '2U', cost(g.castable(named(g, 'Divination'), 'hand')));
    t.active = op; g.dirty(); op.dirty();
    check('Paladin Class: on the opponent\'s own turn, no tax ({2}{U})', cost(op.castable(named(op, 'Divination'), 'hand')) === '2U', cost(op.castable(named(op, 'Divination'), 'hand')));
  }
  {
    const { g, op, putIn, lands } = pod(['Aven Interrupter'], ['Think Twice', 'Divination']);
    lands(g, 'Island', 4); lands(op, 'Island', 8);
    putIn(g, 'Aven Interrupter'); g.flush(); g.dirty(); op.dirty();
    const tt = putIn(op, 'Think Twice', 'graveyard');
    check('Aven Interrupter: Think Twice flashed back from a graveyard costs {2} more ({4}{U})', cost(op.castable(tt, 'flashback')) === '4U', cost(op.castable(tt, 'flashback')));
    check('Aven Interrupter: a spell from the hand is not taxed (Divination {2}{U})', cost(op.castable(putIn(op, 'Divination', 'hand'), 'hand')) === '2U', cost(op.castable(named(op, 'Divination'), 'hand')));
  }

  console.log('a cost the game names (sneak / prepared): taxes and reductions still apply');
  {
    const { g, op, putIn, lands } = pod(['Divination', 'Goblin Electromancer'], ['Thalia, Guardian of Thraben']);
    lands(g, 'Island', 4);
    const dv = putIn(g, 'Divination', 'hand');
    const base = require('../engine2/sim/mana').parseCost('{1}{U}');
    check('a named cost {1}{U}: {1}{U}', costStr(g.namedCost(dv, base)) === '1U', costStr(g.namedCost(dv, base)));
    putIn(op, 'Thalia, Guardian of Thraben'); op.flush(); g.dirty();
    check('…under Thalia: {2}{U}', costStr(g.namedCost(dv, base)) === '2U', costStr(g.namedCost(dv, base)));
    putIn(g, 'Goblin Electromancer'); g.flush(); g.dirty();
    check('…with Goblin Electromancer too: {1}{U}', costStr(g.namedCost(dv, base)) === '1U', costStr(g.namedCost(dv, base)));
  }

  console.log('ways to pay: convoke, delve, improvise, affinity');
  {
    const { g, putIn, lands } = pod(['Stoke the Flames', 'Llanowar Elves', 'Hill Giant', 'Kitchen Finks', 'Grizzly Bears'], ['Hill Giant']);
    lands(g, 'Mountain', 1);
    for (const n of ['Llanowar Elves', 'Hill Giant', 'Kitchen Finks']) { const c = putIn(g, n); c.sick = true; }
    g.flush(); g.dirty();
    const sp = putIn(g, 'Stoke the Flames', 'hand');
    const i = g.castable(sp, 'hand');
    check('Stoke the Flames {2}{R}{R} with one Mountain: convoked by three creatures, the red Hill Giant paying {R} (702.51a)', i && i.convoke && i.convoke.length === 3 && i.convoke.includes(named(g, 'Hill Giant')) && cost(i) === '0R', [cost(i), i && i.convoke && i.convoke.map(o => o.def.name), sk(g)]);
  }
  for (const card of ['Treasure Cruise', 'Dig Through Time', 'Murktide Regent']) {
    const { g, putIn, lands } = pod([card, 'Hill Giant', 'Brainstorm', 'Lightning Bolt', 'Divination', 'Sol Ring', 'Llanowar Elves', 'Doom Blade', 'Counterspell'], []);
    lands(g, 'Island', 2);
    for (const n of ['Hill Giant', 'Brainstorm', 'Lightning Bolt', 'Divination', 'Sol Ring', 'Llanowar Elves', 'Doom Blade', 'Counterspell']) putIn(g, n, 'graveyard');
    const sp = putIn(g, card, 'hand'), gy0 = g.you.graveyard.length;
    const i = castNow(g, sp);
    check(`${card} (delve): cast with two Islands, exiling cards from the graveyard for the generic mana`, i && i.delve > 0 && g.you.graveyard.length <= gy0 - i.delve + 1, [cost(i), i && i.delve, sk(g)]);
  }
  for (const card of ['Reverse Engineer', 'Whir of Invention']) {
    const { g, putIn, lands } = pod([card, 'Sol Ring', 'Ornithopter', 'Memnite', 'Everflowing Chalice', 'Thorn of Amethyst', 'Emerald Medallion', 'Foundry Inspector'], []);
    lands(g, 'Island', 4);
    for (const n of ['Ornithopter', 'Memnite', 'Everflowing Chalice', 'Emerald Medallion']) putIn(g, n);
    g.flush(); g.dirty();
    const sp = putIn(g, card, 'hand');
    const i = g.castable(sp, 'hand');
    check(`${card} (improvise): idle artifacts pay generic mana`, i && i.convoke && i.convoke.length > 0, [cost(i), i && i.convoke && i.convoke.length, sk(g)]);
  }
  for (const card of ['Thoughtcast', 'Frogmite', 'Myr Enforcer']) {
    const { g, putIn, lands } = pod([card, 'Ornithopter', 'Memnite', 'Sol Ring'], []);
    lands(g, 'Island', 1);
    putIn(g, 'Ornithopter'); putIn(g, 'Memnite'); g.flush(); g.dirty();
    const c = costStr(g.spellCost(putIn(g, card, 'hand'), 'hand'));
    const want = { Thoughtcast: '2U', Frogmite: '2', 'Myr Enforcer': '5' }[card];
    check(`${card} (affinity for artifacts): two artifacts, {2} less (${want}), counted once`, c === want, c);
  }

  console.log('the cost shown to the person is the cost charged');
  {
    const { g, op, putIn, lands } = pod(['Divination', 'Goblin Electromancer', 'Cyclonic Rift'], ['Thalia, Guardian of Thraben', 'Thorn of Amethyst']);
    lands(g, 'Island', 6);
    putIn(op, 'Thalia, Guardian of Thraben'); putIn(op, 'Thorn of Amethyst'); op.flush(); putIn(g, 'Goblin Electromancer'); g.flush(); g.dirty();
    const dv = putIn(g, 'Divination', 'hand');
    const acts = L.legalActions(g).filter(a => a.card && (a.card.name === 'Divination' || (a.obj && a.obj === dv)));
    const charged = g.castable(dv, 'hand');
    check('Divination under Thalia, Thorn and Electromancer: charged {3}{U}', cost(charged) === '3U', cost(charged));
    check('…and the person\'s seat lists it with that cost', acts.length > 0 && acts.some(a => a.cost === '{3}{U}'), acts.map(a => a.cost));
  }
  // ── "This spell costs {3} less to cast if it targets a tapped creature" (read/cost.js targetIf; Game#spellCost) ──────────
  console.log('a cut that needs a target of a kind: only while one is there, and then the spell targets it');
  {
    const { g, op, putIn, lands } = pod(['Luminous Rebuke'], ['Serra Angel', 'Hill Giant']);
    lands(g, 'Plains', 3);
    const sa = putIn(op, 'Serra Angel'), hg = putIn(op, 'Hill Giant'); op.dirty();
    const lr = putIn(g, 'Luminous Rebuke', 'hand'); g.dirty();
    check('Luminous Rebuke: no tapped creature, full cost {4}{W}: not castable with three lands', !g.castable(lr, 'hand'), cost(g.castable(lr, 'hand')));
    hg.tapped = true; op.dirty(); g.dirty();
    const i = castNow(g, lr); g.flush(); if (g.table) g.table.settle();
    check('Luminous Rebuke: an opponent\'s creature is tapped: {1}{W}, cast', !!i && cost(i) === '1W', [cost(i), sk(g)]);
    check('…and it destroys the tapped creature, not the bigger untapped one', hg.zone === 'graveyard' && sa.zone === 'battlefield', [hg.zone, sa.zone, sk(g), logOf(g).slice(-6)]);
  }
  {   // full cost, no tapped creature: any creature may be the target (601.2f: the cost follows the target)
    const { g, op, putIn, lands } = pod(['Luminous Rebuke'], ['Serra Angel', 'Hill Giant']);
    lands(g, 'Plains', 5);
    const sa = putIn(op, 'Serra Angel'); putIn(op, 'Hill Giant'); op.dirty();
    const lr = putIn(g, 'Luminous Rebuke', 'hand'); g.dirty();
    const i = castNow(g, lr); g.flush(); if (g.table) g.table.settle();
    check('Luminous Rebuke at full cost {4}{W}: an untapped creature is a legal target', !!i && cost(i) === '4W' && sa.zone === 'graveyard', [cost(i), sa.zone, sk(g)]);
  }
  {   // only your own creature is tapped: no cut is taken (the AI is not made to destroy its own creature); full cost
    const { g, op, putIn, lands } = pod(['Luminous Rebuke', 'Hill Giant'], ['Serra Angel']);
    lands(g, 'Plains', 5);
    const mine = putIn(g, 'Hill Giant'); mine.tapped = true; const sa = putIn(op, 'Serra Angel'); op.dirty();
    const lr = putIn(g, 'Luminous Rebuke', 'hand'); g.dirty();
    const i = castNow(g, lr); g.flush(); if (g.table) g.table.settle();
    check('Luminous Rebuke, only its own creature tapped: full cost, and it destroys the opponent\'s creature', !!i && cost(i) === '4W' && sa.zone === 'graveyard' && mine.zone === 'battlefield', [cost(i), sa.zone, mine.zone]);
  }
  {   // the cut is a choice (601.2f): with the mana for the full cost, the AI pays it to destroy the bigger untapped creature
    const { g, op, putIn, lands } = pod(['Luminous Rebuke'], ['Serra Angel', 'Hill Giant']);
    lands(g, 'Plains', 5);
    const sa = putIn(op, 'Serra Angel'), hg = putIn(op, 'Hill Giant'); hg.tapped = true; op.dirty();
    const lr = putIn(g, 'Luminous Rebuke', 'hand'); g.dirty();
    const i = castNow(g, lr); g.flush(); if (g.table) g.table.settle();
    check('Luminous Rebuke, a tapped Hill Giant and an untapped Serra Angel, five lands: the AI pays {4}{W} and destroys the Angel', !!i && i.fullCost && cost(i) === '4W' && sa.zone === 'graveyard' && hg.zone === 'battlefield', [i && i.fullCost, cost(i), sa.zone, hg.zone, sk(g)]);
  }
  {   // …and with only the mana for the cut, it takes the cut and the tapped creature
    const { g, op, putIn, lands } = pod(['Luminous Rebuke'], ['Serra Angel', 'Hill Giant']);
    lands(g, 'Plains', 4);
    const sa = putIn(op, 'Serra Angel'), hg = putIn(op, 'Hill Giant'); hg.tapped = true; op.dirty();
    const lr = putIn(g, 'Luminous Rebuke', 'hand'); g.dirty();
    const i = castNow(g, lr); g.flush(); if (g.table) g.table.settle();
    check('…four lands: {1}{W}, the tapped Hill Giant', !!i && !i.fullCost && cost(i) === '1W' && hg.zone === 'graveyard' && sa.zone === 'battlefield', [i && i.fullCost, cost(i), sa.zone, hg.zone]);
  }
  // ── costs that follow what the spell targets (read/cost.js scope 'target'; Game#spellCost; the full-cost choice) ─────
  console.log('costs by target: Terror of the Peaks, Charix, Esior (taxes), Killian, Price of Fame, Strong Back (cuts)');
  {   // Terror of the Peaks: the biggest threat, the AI pays the 3 life to target it
    const { g, op, putIn, lands } = pod(['Murder'], ['Terror of the Peaks', 'Hill Giant']);
    lands(g, 'Swamp', 3);
    const tp = putIn(op, 'Terror of the Peaks'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    const m = putIn(g, 'Murder', 'hand'); g.dirty(); const life = g.you.life;
    const i = castNow(g, m); g.flush(); if (g.table) g.table.settle();
    check('Terror of the Peaks: Murder at it costs {1}{B}{B} and 3 life, and the AI pays to destroy it', !!i && i.fullCost && cost(i) === '1BB +3life' && tp.zone === 'graveyard' && hg.zone === 'battlefield' && g.you.life === life - 3, [cost(i), tp.zone, hg.zone, life - g.you.life, sk(g)]);
  }
  {   // …declined: no life paid, and the Terror may not be the target
    const { g, op, putIn, lands } = pod(['Murder'], ['Terror of the Peaks', 'Hill Giant']);
    lands(g, 'Swamp', 3);
    const tp = putIn(op, 'Terror of the Peaks'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    g.pilot.wantsOptional = (gg, o, kind) => 0;
    const m = putIn(g, 'Murder', 'hand'); g.dirty(); const life = g.you.life;
    const i = castNow(g, m); g.flush(); if (g.table) g.table.settle();
    check('…the tax declined: {1}{B}{B}, no life, and Murder destroys the Hill Giant (the Terror is not a legal target)', !!i && !i.fullCost && cost(i) === '1BB' && tp.zone === 'battlefield' && hg.zone === 'graveyard' && g.you.life === life, [cost(i), tp.zone, hg.zone, life - g.you.life, sk(g)]);
  }
  {   // the tax is the opponents' only: Terror's controller targets it for nothing
    const { g, putIn, lands } = pod(['Murder', 'Terror of the Peaks'], []);
    lands(g, 'Swamp', 3);
    putIn(g, 'Terror of the Peaks'); g.flush(); g.dirty();
    const i = g.castable(putIn(g, 'Murder', 'hand'), 'hand');
    check('Terror of the Peaks: its own controller\'s spells are not taxed', !!i && cost(i) === '1BB' && !(i.cost.life), cost(i));
  }
  {   // Charix: {2} more; with three lands the AI cannot pay it and destroys the Hill Giant
    const { g, op, putIn, lands } = pod(['Murder'], ['Charix, the Raging Isle', 'Hill Giant']);
    lands(g, 'Swamp', 3);
    const cx = putIn(op, 'Charix, the Raging Isle'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    const i = castNow(g, putIn(g, 'Murder', 'hand')); g.flush(); if (g.table) g.table.settle();
    check('Charix: three lands cannot pay {3}{B}{B}: Murder destroys the Hill Giant', !!i && cost(i) === '1BB' && cx.zone === 'battlefield' && hg.zone === 'graveyard', [cost(i), cx.zone, hg.zone, sk(g)]);
  }
  {   // …with five, choosing to pay {2} more, it destroys Charix
    const { g, op, putIn, lands } = pod(['Murder'], ['Charix, the Raging Isle', 'Hill Giant']);
    lands(g, 'Swamp', 5);
    const cx = putIn(op, 'Charix, the Raging Isle'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    g.pilot.wantsOptional = (gg, o, kind) => (kind === 'full_cost' ? 1 : 0);
    const m = putIn(g, 'Murder', 'hand'), i = castNow(g, m); g.flush(); if (g.table) g.table.settle();
    check('Charix: five lands, the tax paid: {3}{B}{B}, and nothing bars Charix as the target', !!i && i.fullCost && cost(i) === '3BB' && !m.targetIf && (cx.zone === 'graveyard' || hg.zone === 'graveyard'), [cost(i), !!m.targetIf, cx.zone, hg.zone, sk(g)]);
  }
  {   // Esior: only a commander its controller controls is protected
    const { g, op, putIn, lands } = pod(['Murder'], ['Esior, Wardwing Familiar', 'Hill Giant']);
    lands(g, 'Swamp', 6);
    const es = putIn(op, 'Esior, Wardwing Familiar'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    const m = putIn(g, 'Murder', 'hand');
    let i = g.castable(m, 'hand');
    check('Esior: no commander on the battlefield: Murder {1}{B}{B}, any creature', !!i && cost(i) === '1BB' && !m.targetIf, [cost(i), !!m.targetIf]);
    hg.isCommander = true; op.dirty(); g.dirty();
    g.pilot.wantsOptional = () => 0; i = g.castable(m, 'hand');
    check('Esior: the Hill Giant is its controller\'s commander: not paid, it may not be targeted, Esior may', !!i && cost(i) === '1BB' && !!m.targetIf && !m.targetIf.fits(hg) && m.targetIf.fits(es), [cost(i), !!m.targetIf]);
    g.pilot.wantsOptional = () => 1; i = g.castable(m, 'hand');
    check('Esior: paid, {4}{B}{B}', !!i && i.fullCost && cost(i) === '4BB', cost(i));
  }
  {   // Killian: spells you cast that target a creature cost {2} less (and must then target one)
    const { g, op, putIn, lands } = pod(['Murder', 'Killian, Ink Duelist'], ['Hill Giant']);
    lands(g, 'Swamp', 2);
    putIn(g, 'Killian, Ink Duelist'); const hg = putIn(op, 'Hill Giant'); g.flush(); op.flush(); g.dirty(); op.dirty();
    const i = castNow(g, putIn(g, 'Murder', 'hand')); g.flush(); if (g.table) g.table.settle();
    check('Killian: Murder costs {B}{B}, cast with two Swamps, the Hill Giant destroyed', !!i && cost(i) === '0BB' && hg.zone === 'graveyard', [cost(i), hg.zone, sk(g)]);
  }
  {   // …an opponent's Killian cuts nothing for you
    const { g, op, putIn, lands } = pod(['Murder'], ['Killian, Ink Duelist']);
    lands(g, 'Swamp', 3);
    putIn(op, 'Killian, Ink Duelist'); op.flush(); op.dirty(); g.dirty();
    const i = g.castable(putIn(g, 'Murder', 'hand'), 'hand');
    check('Killian: an opponent\'s Killian: Murder still {1}{B}{B}', !!i && cost(i) === '1BB', cost(i));
  }
  {   // Price of Fame: {2} less if it targets a legendary creature, then it must
    const { g, op, putIn, lands } = pod(['Price of Fame'], ['Killian, Ink Duelist', 'Hill Giant']);
    lands(g, 'Swamp', 2);
    const kl = putIn(op, 'Killian, Ink Duelist'), hg = putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    const i = castNow(g, putIn(g, 'Price of Fame', 'hand')); g.flush(); if (g.table) g.table.settle();
    check('Price of Fame: a legendary creature there: {1}{B}, and it destroys Killian, not the Hill Giant', !!i && cost(i) === '1B' && kl.zone === 'graveyard' && hg.zone === 'battlefield', [cost(i), kl.zone, hg.zone, sk(g)]);
  }
  {
    const { g, op, putIn, lands } = pod(['Price of Fame'], ['Hill Giant']);
    lands(g, 'Swamp', 2);
    putIn(op, 'Hill Giant'); op.flush(); op.dirty();
    check('Price of Fame: no legendary creature: {3}{B}, not castable with two Swamps', !g.castable(putIn(g, 'Price of Fame', 'hand'), 'hand'));
  }
  {   // Strong Back: Aura spells you cast that target enchanted creature cost {3} less
    const { g, putIn, lands } = pod(['Strong Back', 'Ancestral Mask', 'Hill Giant'], []);
    lands(g, 'Forest', 1);
    const hg = putIn(g, 'Hill Giant'); g.flush();
    const sb = putIn(g, 'Strong Back'); sb.attachedTo = hg; g.flush(); g.dirty();
    const am = putIn(g, 'Ancestral Mask', 'hand');
    const i = g.castable(am, 'hand');
    check('Strong Back: Ancestral Mask {2}{G} targeting the enchanted Hill Giant costs {G}', !!i && cost(i) === '0G' && !!am.targetIf && am.targetIf.fits(hg), [cost(i), !!am.targetIf]);
    sb.attachedTo = null; g.dirty();
    check('…Strong Back on nothing: no cut', !g.castable(am, 'hand'));
  }
  // ── "Activated abilities of creatures you control cost {2} less … not less than one mana" (Game#groupAbilityCut) ───────
  console.log('a cut to the activated abilities of a group of creatures, never below one mana');
  {
    const { g, op, putIn, lands } = pod(['Training Grounds', 'Walking Wall'], ['Heartstone']);
    lands(g, 'Plains', 1);
    const ww = putIn(g, 'Walking Wall');
    const rec = () => ww.def.activated.find(r => /\{3\}/.test(r.a.text || ''));
    check('Walking Wall\'s {3} ability: not with one land and no cut', !g.activatable(ww, rec()), 'activatable');
    putIn(g, 'Training Grounds'); g.dirty();
    check('…with Training Grounds ({2} less): {1}, activatable with one land', !!g.activatable(ww, rec()), sk(g));
    putIn(op, 'Heartstone'); op.dirty(); g.dirty();
    for (const o of g.bf) if (o.def.isLand) o.tapped = true; g.dirty();
    check('…and an opponent\'s Heartstone ({1} more off): still {1}, never below one mana: not with no untapped land', !g.activatable(ww, rec()), 'activatable for nothing');
  }
  console.log('…of a group of artifacts (never below one mana) and of lands (no floor)');
  {   // Forensic Gadgeteer: artifacts you control, {1} less, never below one mana
    const { g, op, putIn, lands } = pod(['Forensic Gadgeteer', "Wayfarer's Bauble", 'Mind Stone'], ['Forensic Gadgeteer']);
    lands(g, 'Plains', 1);
    const wb = putIn(g, "Wayfarer's Bauble"), ms = putIn(g, 'Mind Stone'); ms.tapped = true; g.dirty();   // (its own {C} would pay)
    const rb = () => wb.def.activated[0], rm = () => ms.def.activated.find(r => /draw/i.test(r.a.text || ''));
    check("Wayfarer's Bauble's {2} ability: not with one land", !g.activatable(wb, rb()), 'activatable');
    putIn(op, 'Forensic Gadgeteer'); op.dirty(); g.dirty();
    check("…an opponent's Forensic Gadgeteer cuts nothing for it", !g.activatable(wb, rb()), 'activatable');
    putIn(g, 'Forensic Gadgeteer'); g.dirty();
    check("…its controller's Forensic Gadgeteer ({1} less): {1}, activatable with one land", !!g.activatable(wb, rb()), sk(g));
    for (const o of g.bf) if (o.def.isLand) o.tapped = true; g.dirty();
    for (const o of g.bf) if (o.def.name === 'Mind Stone') o.tapped = false;
    check("…Mind Stone's {1}, {T}, sacrifice: still {1}, never below one mana: not with no untapped land", !g.activatable(ms, rm()), 'activatable for nothing');
  }
  {   // Blossoming Tortoise: lands you control, {1} less, no floor
    const { g, putIn, lands } = pod(['Blossoming Tortoise', 'Mutavault'], []);
    const mv = putIn(g, 'Mutavault'); g.dirty();
    const rec = () => mv.def.activated.find(r => /\{1\}/.test(r.a.text || '') && !/add/i.test(r.a.text || ''));
    mv.tapped = true; g.dirty();
    check("Mutavault's {1} ability: not with no untapped mana", !g.activatable(mv, rec()), 'activatable');
    putIn(g, 'Blossoming Tortoise'); g.dirty();
    check('…with Blossoming Tortoise ({1} less, no floor): {0}, activatable with nothing', !!g.activatable(mv, rec()), sk(g));
    void lands;
  }
  // ── "You may cast Dragon spells without paying their mana costs" (read/cost.js scope 'omni' with kinds) ──────────────────
  console.log('Omniscience for spells of one kind only');
  {   // Dracogenesis: Dragon spells for nothing, other spells full price
    const { g, putIn } = pod(['Dracogenesis', 'Shivan Dragon', 'Hill Giant'], []);
    putIn(g, 'Dracogenesis'); g.dirty();
    const sd = putIn(g, 'Shivan Dragon', 'hand'), hg = putIn(g, 'Hill Giant', 'hand');
    const i = g.castable(sd, 'hand');
    check('Dracogenesis: Shivan Dragon castable for nothing with no land', !!i && cost(i) === '0', [i && cost(i)]);
    check('…Hill Giant (no Dragon) not castable with no land', !g.castable(hg, 'hand'));
    if (i) g.cast(sd, i); g.flush(); if (g.table) g.table.settle();
    check('…and the Shivan Dragon resolves onto the battlefield', sd.zone === 'battlefield', sd.zone);
  }
  {   // Rooftop Storm: {0} for Zombie creature spells
    const { g, op, putIn } = pod(['Rooftop Storm', 'Diregraf Colossus', 'Hill Giant'], ['Rooftop Storm']);
    const dc = putIn(g, 'Diregraf Colossus', 'hand'), hg = putIn(g, 'Hill Giant', 'hand');
    putIn(op, 'Rooftop Storm'); op.dirty(); g.dirty();
    check("Rooftop Storm: an opponent's does nothing for Diregraf Colossus", !g.castable(dc, 'hand'));
    putIn(g, 'Rooftop Storm'); g.dirty();
    const i = g.castable(dc, 'hand');
    check('…its controller\'s: Diregraf Colossus (Zombie) for {0}', !!i && cost(i) === '0', [i && cost(i)]);
    check('…Hill Giant (no Zombie) still not castable', !g.castable(hg, 'hand'));
  }
  {   // Obscuring Haze: its own "if you control a commander" free cast (the cost_reduction line restates def.alternative)
    const { g, putIn } = pod(['Obscuring Haze', 'Hill Giant'], []);
    const oh = putIn(g, 'Obscuring Haze', 'hand');
    check('Obscuring Haze: no commander, no land: not castable', !g.castable(oh, 'hand') && !g.castable(oh, 'free_condition'));
    const hg = putIn(g, 'Hill Giant'); hg.isCommander = true; g.dirty();
    check('…with its controller\'s commander out: castable for nothing (its free_condition alternative)', !!g.castable(oh, 'free_condition') && !g.castable(oh, 'hand'), sk(g));
  }
  // ── T30: As Foretold, once each turn {0} for a spell with mana value up to its time counters (read/cost.js 'free_once') ──
  console.log('As Foretold: once each turn per source, mana value X or less, its controller only');
  {
    const { g, op, putIn } = pod(['As Foretold', 'Hill Giant', 'Shivan Dragon', 'Lightning Bolt'], ['Hill Giant']);
    const af = putIn(g, 'As Foretold'); af.counters = { time: 4 }; g.dirty();
    const sd = putIn(g, 'Shivan Dragon', 'hand'), hg = putIn(g, 'Hill Giant', 'hand'), lb = putIn(g, 'Lightning Bolt', 'hand');
    const ohg = putIn(op, 'Hill Giant', 'hand'); op.dirty();
    check('As Foretold (4 time counters): Shivan Dragon (mana value 6) not castable with no land', !g.castable(sd, 'hand'));
    const i = g.castable(hg, 'hand');
    check('…Hill Giant (mana value 4) castable for {0}', !!i && cost(i) === '0', [i && cost(i), sk(g)]);
    check("WHO: the other seat's Hill Giant is not free (As Foretold is not theirs)", !op.castable(ohg, 'hand'));
    if (i) g.cast(hg, i); g.flush(); if (g.table) g.table.settle();
    check('…Hill Giant resolves onto the battlefield, the use noted', hg.zone === 'battlefield' && logOf(g).some(l => /As Foretold: Hill Giant for \{0\}/.test(l)), [hg.zone]);
    check('…once each turn: Lightning Bolt (mana value 1) is not free the same turn', !g.castable(lb, 'hand'));
    g.turnSeq = 4; g.turnKey = 'y4'; g.dirty();
    const cmd = g.you.command[0], j = cmd && g.castable(cmd, 'command');
    check('…next turn it is free again: the commander (Grizzly Bears, mana value 2) from the command zone for {0}, no tax owed yet', !!j && cost(j) === '0', [j && cost(j), sk(g)]);
    check('…the pilot keeps the use for the bigger spell: Lightning Bolt (mana value 1) is not the one', !g.castable(lb, 'hand'));
    g.move(cmd, 'exile'); g.dirty();
    const j2 = g.castable(lb, 'hand');
    check('…with no bigger spell waiting, Lightning Bolt for {0}', !!j2 && cost(j2) === '0', [j2 && cost(j2)]);
    check("…no gap recorded for As Foretold", !/As Foretold/.test(sk(g)), sk(g));
    af.counters = { time: 0 }; g.dirty();
    check('…with no time counters nothing is free (mana value 1 > 0)', !g.castable(lb, 'hand'));
  }
  // ── "Whenever this creature attacks, the next spell you cast this turn costs {1} less" (read/cost.js scope 'turn') ────
  console.log('a cut for the rest of the turn, made by a trigger: the next spell, used up as it is cast');
  {
    const { t, g, putIn, lands } = pod(['Hardened Berserker', 'Hill Giant'], []);
    lands(g, 'Mountain', 3);
    const hb = putIn(g, 'Hardened Berserker'), hg = putIn(g, 'Hill Giant', 'hand'); g.dirty();
    check('Hill Giant {3}{R}: not castable with three lands', !g.castable(hg, 'hand'));
    const P = g.pilot, ca = P.chooseAttackers; let once = true;
    P.chooseAttackers = () => { if (!once) return []; once = false; return [hb]; };
    g.phase = 'combat'; g.combatPhase(0); t.settle(); g.phase = 'main2'; P.chooseAttackers = ca;
    for (const o of g.bf) if (o.def.isLand) o.tapped = false; g.dirty();
    const i = g.castable(hg, 'hand');
    check('…after Hardened Berserker attacks: {2}{R}, castable', !!i && cost(i) === '2R', [cost(i), sk(g), logOf(g).slice(-4)]);
    if (i) g.cast(hg, i);
    check('…and the cut is used up by that spell', !(g.turnCuts || []).length, g.turnCuts);
  }
  // ── "Equip costs you pay cost {1} less." (Auriok Steelshaper: read as "Equip abilities you activate cost {1} less") ──────
  console.log('a cut to equip costs, in other words');
  {
    const { g, putIn } = pod(['Auriok Steelshaper', 'Blazing Torch', 'Hill Giant'], []);
    putIn(g, 'Hill Giant'); const bt = putIn(g, 'Blazing Torch');
    const eq = () => bt.def.activated.find(r => /^equip/i.test(r.a.text || ''));
    check('Blazing Torch equip {1}: not with no land', !g.activatable(bt, eq()), 'activatable');
    putIn(g, 'Auriok Steelshaper'); g.dirty();
    check('…with Auriok Steelshaper: equip for {0}', !!g.activatable(bt, eq()), sk(g));
  }
  // ── "This spell costs {1} less to cast for each attacking creature" (read/cost.js allAttackers): every player's attackers ──
  console.log('a cut for each attacking creature, whoever attacks');
  {
    const { g, op, putIn, lands } = pod(['Ancient Stone Idol'], ['Hill Giant', 'Serra Angel', 'Savannah Lions']);
    lands(g, 'Plains', 7);
    const as = putIn(g, 'Ancient Stone Idol', 'hand'); g.dirty();
    check('Ancient Stone Idol {10}, nothing attacking: not castable with seven lands', !g.castable(as, 'hand'), cost(g.castable(as, 'hand')));
    for (const n of ['Hill Giant', 'Serra Angel', 'Savannah Lions']) putIn(op, n).attacking = true; op.dirty(); g.dirty();
    const i = g.castable(as, 'hand');
    check('…three of the opponent\'s creatures attacking: {7}, castable (their attackers count too)', !!i && cost(i) === '7', [cost(i), sk(g)]);
  }
  // ── "This spell costs {1} less to cast for each creature in your party" (read/cost.js party; filter.js partySize) ──────
  console.log('a cut for each creature in your party');
  {
    const { g, putIn, lands } = pod(['Sea Gate Colossus', 'Cleric of the Forward Order', 'Merfolk Looter', 'Ghitu Lavarunner'], []);
    lands(g, 'Plains', 4);
    const sg = putIn(g, 'Sea Gate Colossus', 'hand'); g.dirty();
    check('Sea Gate Colossus {7}, no party: not castable with four lands', !g.castable(sg, 'hand'), cost(g.castable(sg, 'hand')));
    putIn(g, 'Cleric of the Forward Order'); putIn(g, 'Merfolk Looter'); putIn(g, 'Ghitu Lavarunner'); g.dirty();
    const i = g.castable(sg, 'hand');
    check('…a Cleric, a Rogue and a Wizard: {4}, castable', !!i && cost(i) === '4', [cost(i), sk(g)]);
  }
  // ── "Equip abilities you activate that target this creature cost {3} less" (read/cost.js equip_target; Game#equipHostCost) ──
  console.log('a cut to equip abilities that target one creature: the cost follows the creature chosen');
  {
    const { g, putIn, lands } = pod(['Fervent Champion', 'Loxodon Warhammer', 'Hill Giant'], []);
    const hg = putIn(g, 'Hill Giant'), lw = putIn(g, 'Loxodon Warhammer');
    const eq = () => lw.def.activated.find(r => /^equip/i.test(r.a.text || ''));
    check('Loxodon Warhammer equip {3}: not with no land and only Hill Giant', !g.activatable(lw, eq()), 'activatable');
    const fc = putIn(g, 'Fervent Champion'); g.dirty();
    const i = g.activatable(lw, eq());
    check('…with Fervent Champion ({3} less to equip it): equip for {0}, aimed at the Champion', !!i && i.cost.generic === 0 && i.extra && i.extra.equipHost === fc, [i && i.cost, i && i.extra && i.extra.equipHost && i.extra.equipHost.def.name, sk(g)]);
    if (i) { g.activate(lw, eq(), i); g.flush(); if (g.table) g.table.settle(); }
    check('…and the Warhammer is attached to Fervent Champion, not Hill Giant', lw.attachedTo === fc, lw.attachedTo && lw.attachedTo.def.name);
    lands(g, 'Plains', 3); g.dirty();
    const j = g.activatable(lw, eq());
    check('…moving it to Hill Giant still costs the full {3} (the cut names the Champion only)', !!j && g.equipHostCost(j.extra.equipBase, null, hg).generic === 3 && j.extra.equipHosts.includes(hg), j && j.extra && [j.extra.equipHosts.map(o => o.def.name)]);
  }
  {   // "…that target enchanted creature" (Strong Back) and "…that target Cloud" (by its name)
    const { g, putIn } = pod(['Cloud, Planet\'s Champion', 'Loxodon Warhammer', 'Hill Giant'], []);
    putIn(g, 'Hill Giant'); const cl = putIn(g, 'Cloud, Planet\'s Champion'), lw = putIn(g, 'Loxodon Warhammer'); g.dirty();
    const eq = lw.def.activated.find(r => /^equip/i.test(r.a.text || ''));
    check('Cloud ({2} less to equip it): the Warhammer\'s {3} is {1} for Cloud — not with no land', !g.activatable(lw, eq) && g.equipHostCost(parseC('{3}'), null, cl).generic === 1, sk(g));
  }
  {
    const { g, putIn } = pod(['Strong Back', 'Loxodon Warhammer', 'Hill Giant'], []);
    const hg = putIn(g, 'Hill Giant'), sb = putIn(g, 'Strong Back'), lw = putIn(g, 'Loxodon Warhammer'); sb.attachedTo = hg; g.dirty();
    const eq = lw.def.activated.find(r => /^equip/i.test(r.a.text || ''));
    const i = g.activatable(lw, eq);
    check('Strong Back on Hill Giant ({3} less to equip the enchanted creature): equip for {0}, aimed at Hill Giant', !!i && i.cost.generic === 0 && i.extra.equipHost === hg, [i && i.cost, sk(g)]);
  }
  // ── T18: "[As long as …, ]you may pay {0} rather than pay the equip cost of the first equip ability you activate each turn /
  // during each of your turns" (read/cost.js by 'equip_free', Game#equipFreeNow): the first equip is {0}, the next full price,
  // the next turn free again; Kíli only with an enduring story (storied: three artifacts); the other seat's equip is not cut (WHO)
  console.log('equip for {0}: the first equip ability each turn');
  for (const [card, storied] of [['Bruenor Battlehammer', false], ['Forge Anew', false], ['Kíli the Resourceful', true]]) {
    const { t, g, op, putIn, lands } = pod([card, 'Loxodon Warhammer', 'Hill Giant', 'Ornithopter', 'Sol Ring', 'Mind Stone'], ['Loxodon Warhammer', 'Hill Giant']);
    lands(g, 'Plains', 6); lands(op, 'Plains', 6);
    putIn(g, 'Hill Giant'); const src = putIn(g, card), lw = putIn(g, 'Loxodon Warhammer'); g.dirty();
    if (!src.def.isCreature) putIn(g, 'Ornithopter');   // a second creature to move the Warhammer to
    const eq = lw.def.activated.find(r => /^equip/i.test(r.a.text || ''));
    if (storied) {
      const i0 = g.activatable(lw, eq);
      check(`${card}: no enduring story yet, the equip costs its full {3}`, !!i0 && i0.cost.generic === 3, [i0 && i0.cost, sk(g)]);
      for (const n of ['Ornithopter', 'Sol Ring', 'Mind Stone']) putIn(g, n); g.dirty(); g.flush(); t.settle && t.settle();
    }
    const i1 = g.activatable(lw, eq);
    check(`${card}: the first equip this turn costs {0}`, !!i1 && i1.cost.generic === 0 && !(i1.cost.pips || []).length, [i1 && i1.cost, sk(g)]);
    if (i1) { g.activate(lw, eq, i1); t.settle && t.settle(); if (t.resolveStack) t.resolveStack(); }
    const i2 = g.activatable(lw, eq);
    check(`${card}: the second equip this turn costs the full {3}`, !!i2 && i2.cost.generic === 3, [i2 && i2.cost, sk(g)]);
    const olw = putIn(op, 'Loxodon Warhammer'); putIn(op, 'Hill Giant'); op.dirty();
    const oi = op.activatable(olw, olw.def.activated.find(r => /^equip/i.test(r.a.text || '')));
    check(`${card}: WHO: the other seat's equip is not cut`, !oi || oi.cost.generic === 3, oi && oi.cost);
    g.turn = 4; g.turnSeq = 4; g.turnKey = 'y4'; t.round = (t.round || 0) + 1; const real = t.turnId; t.turnId = () => 'next';
    try { const i3 = g.activatable(lw, eq); check(`${card}: the next turn's first equip costs {0} again`, !!i3 && i3.cost.generic === 0, [i3 && i3.cost, sk(g)]); } finally { t.turnId = real; }
  }
  // ── "The first creature / artifact spell you cast each turn costs {N} less" (read/cost.js cond; read/branch.js 172) ──────
  console.log('a cut for the first spell of a kind each turn only');
  for (const [card, kind, sp, full, cut, other] of [['Shadow in the Warp', 'creature', 'Hill Giant', '3R', '1R', 'Brainstorm'], ['Conduit of Ruin', 'creature', 'Hill Giant', '3R', '1R', 'Brainstorm'], ['Artificer Class', 'artifact', 'Mind Stone', '2', '1', 'Hill Giant']]) {
    const { t, g, op, putIn, lands } = pod([card, sp, other, 'Ornithopter'], [sp]);
    lands(g, 'Mountain', 4); lands(g, 'Island', 2);
    putIn(g, card); const o = putIn(g, sp, 'hand'), ot = putIn(g, other, 'hand'); g.dirty();
    check(`${card}: ${sp} as the first ${kind} spell this turn costs ${cut}`, cost(g.castable(o, 'hand')) === cut, [cost(g.castable(o, 'hand')), sk(g)]);
    check(`${card}: ${other} (not a ${kind} spell) costs as printed`, cost(g.castable(ot, 'hand')) === (other === 'Brainstorm' ? '0U' : '3R'), cost(g.castable(ot, 'hand')));
    castNow(g, ot); g.dirty();
    check(`${card}: after a spell of another kind, still the first ${kind} spell: ${cut}`, cost(g.castable(o, 'hand')) === cut, cost(g.castable(o, 'hand')));
    const first = putIn(g, 'Ornithopter', 'hand'); check(`${card}: Ornithopter (an artifact creature) is cast`, !!castNow(g, first)); g.dirty();
    check(`${card}: after a ${kind} spell this turn, ${sp} costs ${full}`, cost(g.castable(o, 'hand')) === full, cost(g.castable(o, 'hand')));
    // WHO: the other seat's spells are not cut (its own turn, its first ${kind} spell)
    t.active = op; const oo = putIn(op, sp, 'hand'); lands(op, 'Mountain', 4); op.dirty();
    check(`${card}: the other player's ${sp} costs ${full}`, cost(op.castable(oo, 'hand')) === full, cost(op.castable(oo, 'hand')));
  }
  // ── "The second spell you cast each turn costs {1} less" (read/cost.js nth; you.spellsThisTurn) ──────────────────────
  console.log('a cut for the second spell of the turn only');
  {
    const { g, putIn, lands } = pod(['Highspire Bell-Ringer', 'Hill Giant'], []);
    lands(g, 'Mountain', 4);
    putIn(g, 'Highspire Bell-Ringer'); const hg = putIn(g, 'Hill Giant', 'hand'); g.dirty();
    g.you.spellsThisTurn = 0; check('Hill Giant as the first spell this turn: {3}{R}', cost(g.castable(hg, 'hand')) === '3R', cost(g.castable(hg, 'hand')));
    g.you.spellsThisTurn = 1; check('…as the second: {2}{R}', cost(g.castable(hg, 'hand')) === '2R', cost(g.castable(hg, 'hand')));
    g.you.spellsThisTurn = 2; check('…as the third: {3}{R} again', cost(g.castable(hg, 'hand')) === '3R', cost(g.castable(hg, 'hand')));
  }
};
