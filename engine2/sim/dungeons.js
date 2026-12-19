'use strict';
// Dungeons (309) and venturing into them (701.49), for every seat (P26f, 10 Dec).
//
// The four dungeon cards are real cards (data/dungeons.json, built like any card: their room abilities are read by the
// part readers). Venturing (701.49a-d): with no dungeon in the command zone the player chooses one (Undercity only
// through "venture into Undercity", 701.49d) and enters its topmost room; otherwise they move to an adjacent room,
// choosing at a fork (701.49b); from the bottommost room they complete the dungeon first and choose a new one (701.49c).
// Each room ability is a triggered ability that goes on the stack (309.4c); "Room abilities of dungeons you own trigger
// an additional time" (Hama Pashar, def.rdRoomTwice) adds one per such permanent. A dungeon whose marker is on its
// bottommost room is removed, and so completed, as a state-based action once its last room ability has left the stack
// (309.6, 309.7, 704.5t; Game#sba calls check). The choices come from `ask.pickOne(spec)`: the person's prompt
// (engine2/live/dungeons.js) or the AI's (pilot.chooseDungeon / chooseRoom).

const RV = require('./read/venture');

/** The dungeons a plain "venture into the dungeon" may enter (Undercity only through "venture into Undercity"). */
const CHOOSABLE = ['Lost Mine of Phandelver', 'Tomb of Annihilation', 'Dungeon of the Mad Mage'];
let DEFS = null;
function defs() {
  if (DEFS) return DEFS;
  const { buildDef } = require('./cards');
  DEFS = {};
  for (const c of require('./data/dungeons.json').cards) {
    const def = buildDef(Object.assign({ qty: 1 }, c));
    const oracle = c.row.oracle_text || ((c.row.faces_json || [])[0] || {}).oracle_text;
    DEFS[c.name] = { def, rooms: RV.rooms(def, oracle) };
  }
  return DEFS;
}
/** { name: [{ name, text, effects, next }] }: every dungeon's rooms (the AI's choices and the person's prompts read this). */
function maps() {
  const D = defs(), out = {};
  for (const [n, x] of Object.entries(D)) out[n] = x.rooms.map(r => ({ name: r.name, text: r.text, effects: r.rec ? r.rec.a.effects : [], next: r.next }));
  return out;
}

const atBottom = (g, d) => { const r = defs()[d.name].rooms[d.room]; return !!r && !r.next.length; };
/** A room ability of this dungeon that has triggered but not left the stack (309.6). */
function pending(g, d) {
  if (g.queue.some(q => q.rec && q.rec.room === d)) return true;
  return !!(g.table && g.table.stack.some(it => it.q && it.q.rec && it.q.rec.room === d));
}
/** 309.7: the dungeon leaves the game and the player completes it ("whenever you complete a dungeon"). */
function complete(g) {
  const d = g.dungeon; if (!d) return false;
  g.dungeon = null; g.dungeonsDone = (g.dungeonsDone || 0) + 1;
  (g.dungeonsCompleted = g.dungeonsCompleted || []).push(d.name);
  g.note(`    completes ${d.name}`);
  g.emit('dungeon_completed', { dungeon: d.name, controller: 'you' });
  return true;
}
/** The state-based action (704.5t). */
function check(g) {
  const d = g.dungeon;
  if (!d || !d.obj || !atBottom(g, d) || pending(g, d)) return false;
  return complete(g);
}

/** The AI's choices: pilot.chooseDungeon / chooseRoom (pilot.js, ablation key venture: the first option). */
const aiAsk = g => ({ pickOne: spec => (spec.what === 'dungeon' ? (g.pilot.chooseDungeon ? g.pilot.chooseDungeon(g, spec.names, maps()) : 0) : (g.pilot.chooseRoom ? g.pilot.chooseRoom(g, spec.rooms || []) : 0)) || 0 });

/** Venture into the dungeon (`which` 'Undercity': venture into Undercity). */
function venture(g, which, ctx, ask) {
  const D = defs();
  ask = ask || aiAsk(g);
  // T326: "Each opponent can't venture into the dungeon more than once each turn" (Keen-Eared Sentry; read/restriction.js lock
  // 'venture_once'): a second venture this turn does nothing (a venture into Undercity too: 701.49d is still a venture)
  const T = g.table, tid = T ? T.turnId() : g.turnKey;
  if (T && g.venturedTid === tid && T.locksOn(g).some(x => x.l && x.l.kind === 'venture_once')) { g.note(`    can't venture into the dungeon more than once this turn`); return false; }
  g.venturedTid = tid;
  let d = g.dungeon && g.dungeon.obj && D[g.dungeon.name] ? g.dungeon : null;
  if (d && atBottom(g, d)) { complete(g); d = null; }             // 701.49c
  let ix;
  if (!d) {
    const names = which === 'Undercity' ? ['Undercity'] : CHOOSABLE;
    const i = names.length > 1 ? ask.pickOne({ what: 'dungeon', card: ctx && ctx.src, text: 'Venture into the dungeon: choose a dungeon', options: names.map(x => `${x}: ${D[x].rooms.map(r => r.name).join(' → ')}`), dflt: 0, names }) : 0;
    const name = names[i] || names[0];
    d = g.dungeon = { name, room: 0, obj: g.newObj(D[name].def, 'command') };
    ix = 0;
  } else {
    const rooms = D[d.name].rooms, here = rooms[d.room], next = here.next;
    ix = next[0];
    if (next.length > 1) {
      const i = ask.pickOne({ what: 'room', card: ctx && ctx.src, text: `${d.name}: from ${here.name}, venture into which room?`, options: next.map(k => `${rooms[k].name}: ${rooms[k].text}`), dflt: 0, rooms: next.map(k => maps()[d.name][k]) });
      ix = next[i] != null ? next[i] : next[0];
    }
    d.room = ix;
  }
  const room = D[d.name].rooms[ix];
  g.note(`    ventures into ${d.name}: ${room.name} (${room.text})`);
  const cmdrs = g.bf.filter(o => o.isCommander && g.isCreature(o) && (o.owner || g) === g).length;   // (Dungeon Delver: each one has the ability)
  const times = 1 + g.bf.filter(o => !o.neutered && o.def.rdRoomTwice).length + cmdrs * g.bf.filter(o => !o.neutered && o.def.rdRoomTwiceCmdr).length;
  for (let k = 0; k < times && !g.over; k++) {
    if (!room.rec) { g.skip(d.name, 'room ability not found: ' + room.name); break; }
    // "When you move your venture marker into this room, [effect]" (309.4c): on the stack, its targets chosen then
    if (g.table) { g.queueDelayed(d.obj, room.rec.a.text, { effects: room.rec.a.effects }); g.queue[g.queue.length - 1].rec.room = d; }
    else require('./effects').run(g, room.rec.a.effects, { src: d.obj, trigger: true, rec: room.rec, abilityText: room.rec.a.text });
  }
  g.ventures = (g.ventures || 0) + 1;
  g.emit('venture', {});
  if (!g.table) check(g);
  return true;
}

module.exports = { venture, check, complete, maps, defs, CHOOSABLE };
