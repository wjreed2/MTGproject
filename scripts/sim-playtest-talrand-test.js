'use strict';

const assert = require('node:assert/strict');
const sim = require('../engine2/sim');
const fixtures = require('./fixtures/playtest-cards-talrand.json').cards.concat(require('./fixtures/playtest-cards.json').cards);
const row = name => {
  const entry = fixtures.find(c => c.name === name);
  assert.ok(entry, name);
  return entry;
};

function pod(...lists) {
  const seats = lists.map((names, i) => ({
    name: 'Seat ' + i,
    deck: sim.loadDeck({ commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names, 'Island'])].map(name => ({
      ...row(name), qty: name === 'Island' ? 20 : names.filter(n => n === name).length || 1,
    })) }),
    pilot: sim.makePilot({ interaction: 'fire' }),
  }));
  const t = new sim.Table(seats, { rng: sim.mulberry32(17), trace: true });
  t.round = 1;
  t.active = t.games[0];
  t.step = 'main1';
  for (const g of t.games) {
    g.turn = 1;
    g.turnKey = '1:' + g.seat;
    g.phase = 'main1';
    g.pilot.respond = null;
  }
  return { t, games: t.games };
}

function put(g, name, to = 'battlefield') {
  const obj = g.you.library.concat(g.you.hand).find(o => o.def.name === name);
  assert.ok(obj, name);
  g.move(obj, to);
  return obj;
}

function cast(g, obj, mana, opts) {
  g.you.pool = Array(mana).fill('WUBRGC');
  g.dirty();
  const info = g.castable(obj, 'hand');
  assert.ok(info, obj.def.name + ' should be castable');
  g.cast(obj, info, opts);
  return info;
}

function hold(t, play) {
  assert.equal(t.running, false);
  t.running = true;
  try { play(); } finally { t.running = false; }
  return t.stack.at(-1);
}

function chooseTargets(g, ...objects) {
  g.pilot.chooseEnemyTargets = (_g, candidates, n, _op, all) => {
    assert.equal(n, objects.length);
    for (const obj of objects) assert.ok((all ? all() : candidates).includes(obj));
    return objects;
  };
}

function boars(g) {
  return g.bf.filter(o => o.isToken && o.def.name === 'Boar');
}

// Curse of the Swine: exact X, simultaneous exile, each previous controller gets one Boar per creature.
{
  const { t, games: [me, opp, third] } = pod(['Curse of the Swine', 'Hill Giant'], ['Hill Giant'], ['Hill Giant']);
  const spell = put(me, 'Curse of the Swine', 'hand');
  const mine = put(me, 'Hill Giant');
  const theirs = put(opp, 'Hill Giant');
  const other = put(third, 'Hill Giant');
  me.isHuman = true; // human X is limited by all legal targets
  chooseTargets(me, mine, theirs, other);
  const item = hold(t, () => assert.equal(cast(me, spell, 5).x, 3));
  assert.deepEqual([...item.ctx.picked.values()][0], [mine, theirs, other]);
  assert.equal(mine.zone, 'battlefield', 'no target leaves during announcement');
  other.home.move(other, 'hand');
  t.run();
  assert.equal(spell.zone, 'graveyard');
  assert.equal(mine.zone, 'exile');
  assert.equal(theirs.zone, 'exile');
  assert.equal(other.zone, 'hand');
  for (const owner of [me, opp]) {
    assert.equal(boars(owner).length, 1);
    const [boar] = boars(owner);
    assert.ok(owner.isCreature(boar));
    assert.deepEqual(boar.def.colors, ['G']);
    assert.ok(boar.def.subLc.includes('boar'));
    assert.equal(owner.chars(boar).power, 2);
    assert.equal(owner.chars(boar).toughness, 2);
  }
  assert.equal(boars(third).length, 0);
}
{
  const { games: [me, opp] } = pod(['Curse of the Swine'], []);
  const spell = put(me, 'Curse of the Swine', 'hand');
  me.isHuman = true;
  me.xMin = 0;
  me.pilot.chooseEnemyTargets = () => assert.fail('X=0 has no targets');
  assert.equal(cast(me, spell, 2).x, 0);
  assert.equal(spell.zone, 'graveyard');
  assert.equal(boars(me).length + boars(opp).length, 0);
}
{
  const { games: [me, opp] } = pod(['Curse of the Swine'], []);
  const spell = put(me, 'Curse of the Swine', 'hand');
  opp.move(opp.commander, 'battlefield');
  opp.returnExiledCommander = card => {
    assert.equal(card.zone, 'exile');
    assert.equal(boars(opp).length, 1, 'command zone choice follows resolution');
    return true;
  };
  chooseTargets(me, opp.commander);
  cast(me, spell, 3);
  assert.equal(opp.commander.zone, 'command');
}

// Reality Shift: the target's controller manifests, and can turn a creature card up for its own cost.
for (const own of [false, true]) {
  const { games: [me, opp] } = pod(['Reality Shift', 'Hill Giant', 'Ornithopter'], ['Hill Giant', 'Ornithopter']);
  const affected = own ? me : opp;
  const victim = put(affected, 'Hill Giant');
  const spell = put(me, 'Reality Shift', 'hand');
  const top = put(affected, 'Ornithopter', 'hand');
  affected.move(top, 'library');
  const untouched = (own ? opp : me).you.library[0];
  chooseTargets(me, victim);
  cast(me, spell, 2);
  assert.equal(victim.zone, 'exile');
  assert.equal(top.zone, 'battlefield');
  assert.equal(top.home, affected);
  assert.equal(top.faceDown.how, 'manifest');
  assert.equal(affected.chars(top).power, 2);
  assert.equal(affected.chars(top).toughness, 2);
  assert.equal(untouched.zone, 'library');
  const up = affected.faceUpOptions().find(option => option.obj === top);
  assert.ok(up);
  affected.payFaceUp(up);
  assert.equal(top.faceDown, null);
  assert.equal(top.def.name, 'Ornithopter');
}
{
  const { t, games: [me, opp] } = pod(['Reality Shift'], ['Hill Giant']);
  const victim = put(opp, 'Hill Giant');
  const spell = put(me, 'Reality Shift', 'hand');
  const top = opp.you.library[0];
  chooseTargets(me, victim);
  hold(t, () => cast(me, spell, 2));
  opp.move(victim, 'hand');
  t.run();
  assert.equal(top.zone, 'library');
}

// Baral: generic reduction for your instants/sorceries and an optional loot on a successful counter.
for (const decline of [false, true]) {
  const { t, games: [me, opp] } = pod(['Baral, Chief of Compliance', 'Counterspell', 'Reality Shift', 'Hill Giant'], ['Hill Giant']);
  put(me, 'Baral, Chief of Compliance');
  const discard = put(me, 'Hill Giant', 'hand');
  const reality = put(me, 'Reality Shift', 'hand');
  const theirSpell = put(opp, 'Hill Giant', 'hand');
  const counter = put(me, 'Counterspell', 'hand');
  me.you.pool = ['U'];
  me.dirty();
  const shiftCost = me.castable(reality, 'hand').cost;
  assert.equal(shiftCost.generic, 0);
  assert.deepEqual(shiftCost.pips, ['U']);
  assert.equal(me.castable(discard, 'hand'), null);
  const item = hold(t, () => assert.equal(cast(opp, theirSpell, 4).cost.generic, 3));
  me.pilot.declineDraw = () => decline;
  me.pilot.chooseDiscard = () => [discard];
  const top = me.you.library[0];
  t.active = opp;
  cast(me, counter, 2, { aim: item });
  assert.equal(theirSpell.zone, 'graveyard', 'spell was countered');
  assert.equal(top.zone, decline ? 'library' : 'hand');
  assert.equal(discard.zone, decline ? 'hand' : 'graveyard');
}

// A counter from an ability also triggers Baral, while casting the target itself does not.
{
  const { t, games: [me, opp] } = pod(['Baral, Chief of Compliance', 'Glen Elendra Guardian', 'Hill Giant'], ['Opt']);
  put(me, 'Baral, Chief of Compliance');
  const guardian = put(me, 'Glen Elendra Guardian');
  const discard = put(me, 'Hill Giant', 'hand');
  const top = me.you.library[0];
  const opt = put(opp, 'Opt', 'hand');
  t.active = opp;
  hold(t, () => cast(opp, opt, 1));
  assert.equal(top.zone, 'library');
  me.pilot.declineDraw = () => false;
  me.pilot.chooseDiscard = () => [discard];
  me.you.pool = ['U', 'C'];
  me.dirty();
  const ability = guardian.def.activated[0];
  const info = me.activatable(guardian, ability);
  assert.ok(info);
  me.activate(guardian, ability, info);
  assert.equal(opt.zone, 'graveyard');
  assert.equal(top.zone, 'hand');
  assert.equal(discard.zone, 'graveyard');
}

// The generic reduction also applies to the X portion of a spell's cost.
{
  const { games: [me, opp] } = pod(['Baral, Chief of Compliance', 'Curse of the Swine'], ['Hill Giant', 'Ornithopter']);
  put(me, 'Baral, Chief of Compliance');
  const spell = put(me, 'Curse of the Swine', 'hand');
  chooseTargets(me, put(opp, 'Hill Giant'), put(opp, 'Ornithopter'));
  const info = cast(me, spell, 3);
  assert.equal(info.x, 2);
  assert.equal(info.cost.generic, 1);
  assert.deepEqual(info.cost.pips, ['U', 'U']);
  assert.equal(boars(opp).length, 2);
}

// A manifested creature whose mana cost contains X can be turned face up, with X treated as zero.
{
  const { games: [me, opp] } = pod(['Reality Shift'], ['Hill Giant', 'Goldvein Hydra']);
  const spell = put(me, 'Reality Shift', 'hand');
  const giant = put(opp, 'Hill Giant');
  const hydra = put(opp, 'Goldvein Hydra', 'hand');
  opp.move(hydra, 'library');
  chooseTargets(me, giant);
  cast(me, spell, 2);
  opp.you.pool = ['G'];
  opp.dirty();
  const opt = opp.faceUpOptions().find(option => option.obj === hydra);
  assert.ok(opt);
  assert.equal(opt.cost.x, 0);
  assert.deepEqual(opt.cost.pips, ['G']);
  opp.payFaceUp(opt);
  assert.equal(hydra.faceDown, null);
  assert.equal(hydra.zone, 'graveyard');
}

// Wavebreak Hippocamp: only the first spell cast by its controller on each opponent's turn.
{
  const { t, games: [me, opp, third] } = pod(['Wavebreak Hippocamp', 'Opt', 'Opt', 'Opt', 'Opt'], ['Opt'], []);
  const fish = put(me, 'Wavebreak Hippocamp', 'hand');
  cast(me, fish, 3);
  const opt = (who, expected) => {
    const spell = put(who, 'Opt', 'hand');
    const before = me.you.library.length;
    cast(who, spell, 1);
    assert.equal(before - me.you.library.length, expected);
  };
  me.pilot.chooseScry = () => false;
  opt(me, 1);
  for (const active of [opp, third]) {
    t.active = active;
    me.you.spellsThisTurn = 0;
    me.turnKey = 'o' + active.seat + ':1';
    if (active === opp) opt(opp, 0);
    opt(me, 2);
    if (active === opp) opt(me, 1);
  }
}

console.log('Talrand house deck card scenarios passed');
