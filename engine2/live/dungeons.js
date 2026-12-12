'use strict';
// engine2/live — venture into the dungeon, for the person.
//
// P26f: the dungeons are the real dungeon cards now (engine2/sim/dungeons.js, data/dungeons.json): their rooms and the
// "(Leads to: ...)" arrows come from the cards, and each room ability goes on the stack (309.4c). This file is the
// person's half: ask.pickOne is the prompt (the dungeon as they enter one, the room at each fork; default: the first).
const DG = require('../sim/dungeons');

/** Every dungeon's rooms: `next` are the rooms a fork leads to. */
const MAPS = new Proxy({}, { get: (_, k) => DG.maps()[k], ownKeys: () => Object.keys(DG.maps()), getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: DG.maps()[k] }) });
const CHOOSABLE = DG.CHOOSABLE;

/** Venture for a seat that asks (the person, an AI seat at a live table). `ask.pickOne({ what, text, options, dflt, card }) → index`. */
function ventureLive(g, which, ctx, ask) {
  const r = DG.venture(g, which, ctx, ask);
  if (g.dungeon) g.dungeon.live = true;
  return r;
}

module.exports = { ventureLive, MAPS, CHOOSABLE };
