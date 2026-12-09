'use strict';
// engine2/live — venture into the dungeon, for the person.
//
// The sim walks one fixed path through each dungeon (engine2/sim/effects.js `venture`). At a live table the person's
// seat ventures here instead (effects.js calls `pilot.venture` when the pilot has it): they choose the dungeon as they
// enter one (Lost Mine of Phandelver, Tomb of Annihilation, Dungeon of the Mad Mage; the initiative always enters
// Undercity), and the room at each fork. The default at every question is the sim's own path, so a prompt left
// unanswered plays out exactly as the AI would. Room abilities resolve at once (as in the sim), in the engine's own
// IR ops; a room the engine cannot run goes on the not-read list like any card.

const ONE = { kind: 'fixed', value: 1 };
const n = v => ({ kind: 'fixed', value: v });
const TREASURE = { name: 'Treasure', types: 'Artifact — Treasure', abilities_text: '{T}, Sacrifice this artifact: Add one mana of any color.', predefined: true };
const R = (name, text, effects, next) => ({ name, text, effects, next });

/** Every dungeon's rooms: `next` are the rooms a fork leads to (the first is the sim's path). */
const MAPS = {
  'Lost Mine of Phandelver': [
    R('Cave Entrance', 'Scry 1', [{ op: 'scry', n: ONE, target: { who: 'you' } }], [2, 1]),
    R('Goblin Lair', 'Create a 1/1 red Goblin creature token', [{ op: 'create_token', n: ONE, token: { name: 'Goblin', types: 'Creature — Goblin', pt: '1/1', colors: ['R'] }, target: { who: 'you' } }], [4, 3]),
    R('Mine Tunnels', 'Create a Treasure token', [{ op: 'create_token', n: ONE, token: TREASURE, target: { who: 'you' } }], [4, 5]),
    R('Storeroom', 'Put a +1/+1 counter on target creature', [{ op: 'put_counter', n: ONE, counter_kind: '+1/+1', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], [6]),
    R('Dark Pool', 'Each opponent loses 1 life and you gain 1 life', [{ op: 'drain', n: ONE, target: { who: 'each_opponent' }, text: 'Each opponent loses 1 life and you gain 1 life.' }], [6]),
    R('Fungi Cavern', 'Target creature gets -4/-0 until your next turn', [{ op: 'pump', pump: { p: -4, t: 0 }, target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, duration: 'until_your_next_turn', text: 'Target creature gets -4/-0 until your next turn.' }], [6]),
    R('Temple of Dumathoin', 'Draw a card', [{ op: 'draw', n: ONE, target: { who: 'you' } }], []),
  ],
  'Tomb of Annihilation': [
    R('Trapped Entry', 'Each player loses 1 life', [{ op: 'lose_life', n: ONE, target: { who: 'each_player' }, text: 'Each player loses 1 life.' }], [1, 2]),
    R('Veils of Fear', 'Each player loses 2 life unless they discard a card', [{ op: 'lose_life', n: n(2), target: { who: 'each_player' }, text: 'Each player loses 2 life unless they discard a card.' }], [3]),
    R('Oubliette', 'Discard a card and sacrifice an artifact, a creature, and a land', [{ op: 'discard', n: ONE, target: { who: 'you' }, text: 'Discard a card.' }, { op: 'sacrifice_forced', n: ONE, target: { who: 'you', object: { types: ['creature'] } }, text: 'Sacrifice a creature.' }], [4]),
    R('Sandfall Cell', 'Each player loses 2 life unless they sacrifice an artifact, a creature, or a land', [{ op: 'lose_life', n: n(2), target: { who: 'each_player' }, text: 'Each player loses 2 life.' }], [4]),
    R('Cradle of the Death God', 'Create a 4/4 black God Horror creature token with deathtouch', [{ op: 'create_token', n: ONE, token: { name: 'The Atropal', types: 'Legendary Creature — God Horror', pt: '4/4', colors: ['B'], abilities_text: 'Deathtouch' }, target: { who: 'you' } }], []),
  ],
  'Dungeon of the Mad Mage': [
    R('Yawning Portal', 'You gain 1 life', [{ op: 'gain_life', n: ONE, target: { who: 'you' } }], [1]),
    R('Dungeon Level', 'Scry 1', [{ op: 'scry', n: ONE, target: { who: 'you' } }], [2, 3]),
    R('Goblin Bazaar', 'Create a Treasure token', [{ op: 'create_token', n: ONE, token: TREASURE, target: { who: 'you' } }], [4]),
    R('Twisted Caverns', "Target creature can't attack until your next turn", [{ op: 'restriction', text: "Target creature can't attack until your next turn.", target: { who: 'any', object: { types: ['creature'], controller: 'opp' }, n_targets: 1 }, duration: 'until_your_next_turn' }], [4]),
    R('Lost Level', 'Scry 2', [{ op: 'scry', n: n(2), target: { who: 'you' } }], [5, 6]),
    R('Runestone Caverns', 'Exile the top two cards of your library. You may play them', [{ op: 'draw', n: n(2), target: { who: 'you' }, text: 'Exile the top two cards of your library. You may play them. (simplified: drawn)' }], [7]),
    R("Muiral's Graveyard", 'Create two 1/1 black Skeleton creature tokens', [{ op: 'create_token', n: n(2), token: { name: 'Skeleton', types: 'Creature — Skeleton', pt: '1/1', colors: ['B'] }, target: { who: 'you' } }], [7]),
    R('Deep Mines', 'Scry 3', [{ op: 'scry', n: n(3), target: { who: 'you' } }], [8]),
    R("Mad Wizard's Lair", 'Draw three cards and reveal them. You may cast one of them without paying its mana cost', [{ op: 'draw', n: n(3), target: { who: 'you' } }], []),
  ],
  Undercity: [
    R('Secret Entrance', 'Search your library for a basic land card, reveal it, put it into your hand', [{ op: 'search_library', target: { who: 'you', object: { types: ['land'], supertypes: ['basic'], text: 'basic land' } }, zone_to: 'hand', text: 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.' }], [1, 2]),
    R('Forge', 'Put two +1/+1 counters on target creature', [{ op: 'put_counter', n: n(2), counter_kind: '+1/+1', target: { who: 'any', object: { types: ['creature'], controller: 'you' }, n_targets: 1 } }], [3, 4]),
    R('Lost Well', 'Scry 2', [{ op: 'scry', n: n(2), target: { who: 'you' } }], [4, 5]),
    R('Trap!', 'Target player loses 5 life', [{ op: 'lose_life', n: n(5), target: { who: 'target_player' }, text: 'Target player loses 5 life.' }], [6]),
    R('Arena', 'Goad target creature', [{ op: 'goad', target: { who: 'any', object: { types: ['creature'] }, n_targets: 1 }, text: 'Goad target creature.' }], [6, 7]),
    R('Stash', 'Create a Treasure token', [{ op: 'create_token', n: ONE, token: TREASURE, target: { who: 'you' } }], [7]),
    R('Archives', 'Draw a card', [{ op: 'draw', n: ONE, target: { who: 'you' } }], [8]),
    R('Catacombs', 'Create a 4/1 black Skeleton creature token with menace', [{ op: 'create_token', n: ONE, token: { name: 'Skeleton', types: 'Creature — Skeleton', pt: '4/1', colors: ['B'], abilities_text: 'Menace' }, target: { who: 'you' } }], [8]),
    R('Throne of the Dead Three', 'Reveal the top ten cards of your library. Put a creature card from among them onto the battlefield with three +1/+1 counters on it', [{ op: 'search_library', target: { who: 'you', object: { types: ['creature'] } }, zone_to: 'battlefield', text: 'put a creature card onto the battlefield' }], []),
  ],
};
/** The dungeons a plain "venture into the dungeon" may enter (Undercity only through the initiative). */
const CHOOSABLE = ['Lost Mine of Phandelver', 'Tomb of Annihilation', 'Dungeon of the Mad Mage'];

/**
 * Venture for the person's seat. `ask` is the driver: ask.pickOne({ text, options, dflt, card }) → index.
 * g.dungeon is { name, room, live: true } (room: the index of the room the marker is on).
 */
function ventureLive(g, which, ctx, ask) {
  const E = require('../sim/effects');
  let d = g.dungeon && g.dungeon.live && MAPS[g.dungeon.name] ? g.dungeon : null;
  let roomIx;
  if (!d) {
    // Entering a dungeon: the initiative enters Undercity; otherwise the person chooses (default: the sim's own).
    let name = which === 'Undercity' ? 'Undercity' : null;
    if (!name) {
      const dflt = 0;
      const i = ask.pickOne({ what: 'dungeon', card: ctx && ctx.src, text: 'Venture into the dungeon: choose a dungeon', options: CHOOSABLE.map(x => `${x}: ${MAPS[x].map(r => r.name).join(' → ')}`), dflt, names: CHOOSABLE });
      name = CHOOSABLE[i] || CHOOSABLE[dflt];
    }
    d = g.dungeon = { name, room: 0, live: true };
    roomIx = 0;
  } else {
    const here = MAPS[d.name][d.room];
    const next = here.next;
    if (!next.length) { g.dungeon = null; return ventureLive(g, which, ctx, ask); }   // (completed already: a new dungeon)
    roomIx = next[0];
    if (next.length > 1) {
      const rooms = MAPS[d.name];
      const i = ask.pickOne({ what: 'room', card: ctx && ctx.src, text: `${d.name}: from ${here.name}, venture into which room?`, options: next.map(k => `${rooms[k].name}: ${rooms[k].text}`), dflt: 0, rooms: next.map(k => rooms[k]) });
      roomIx = next[i] != null ? next[i] : next[0];
    }
    d.room = roomIx;
  }
  const rooms = MAPS[d.name], room = rooms[roomIx];
  g.note(`    ventures into ${d.name}: ${room.name} (${room.text})`);
  // "Room abilities of dungeons you own trigger an additional time" (Hama Pashar).
  const times = 1 + g.bf.filter(o => !o.neutered && /room abilities of dungeons you own trigger an additional time/i.test(o.def.text || '')).length;
  for (let k = 0; k < times && !g.over; k++) E.run(g, room.effects, { src: ctx && ctx.src, trigger: true, activated: true, abilityText: room.text });
  g.ventures = (g.ventures || 0) + 1;
  g.emit('venture', {});
  if (!room.next.length) {
    g.dungeon = null; g.dungeonsDone = (g.dungeonsDone || 0) + 1;
    g.note(`    completes ${d.name}`);
    g.emit('dungeon_completed', {});
  }
  return true;
}

module.exports = { ventureLive, MAPS, CHOOSABLE };
