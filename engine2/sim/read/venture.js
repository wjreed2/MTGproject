'use strict';
// Reader for the part venture (P26f, 10 Dec): venture into the dungeon (701.49a-c) and venture into Undercity (701.49d),
// read once when the card is loaded. effects.js OPS.venture and engine2/sim/dungeons.js read fields only:
//
//   e.rd.into     'dungeon' (a dungeon of the player's choice) | 'undercity' (Undercity when not in a dungeon, 701.49d)
//   e.rd.unread   the words, when not understood (the handler records a gap and does nothing). The data files Planechase's
//   e.rd.planechase  "planeswalk" filed under venture (Path of the Animist): a Planechase action, nothing in these games (T315)
//   def.rdRoomTwice     "Room abilities of dungeons you own trigger an additional time" (Hama Pashar)
//   def.rdDungeonPayoff the card cares about completing a dungeon ("if you've completed a dungeon", "whenever you complete
//                       a dungeon"): the AI then picks the shortest dungeon (pilot.chooseDungeon)
//   rooms(def, oracle)  a dungeon card's rooms: [{ name, text, rec (its room ability), next: [room indexes] }] from
//                       "Name — effect. (Leads to: A, B)" (309.4, 309.4c)

const { lc, sentences } = require('./clauses');

const VERB = /\bventure into (the dungeon|undercity)\b/;

function readWords(s) {
  const m = VERB.exec(s);
  return m ? { into: m[1] === 'undercity' ? 'undercity' : 'dungeon' } : null;
}

function read(e, a, def) {
  if (!e || e.op !== 'venture') return null;
  const own = lc(e.text).replace(/\.$/, '');
  let s = own;
  if (!s && a && a.text) { const hit = sentences(lc(a.text)).filter(x => VERB.test(x)); if (hit.length) s = hit[0]; }
  // no words of its own and none in the ability (a dungeon effect built from the data's fields): the op says it
  const fieldsOnly = !s && !VERB.test(lc(a && a.text)) && !/planeswalk/.test(lc(a && a.text));
  const key = 'venture|' + s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  // T315: Planechase's "planeswalk" (701.31) filed under venture (Path of the Animist): no planar deck in these games, nothing happens
  const rd = /^(?:then )?(?:you may )?planeswalk$/.test(s) ? { planechase: true } : (s && readWords(s)) || (fieldsOnly ? { into: 'dungeon', fieldsOnly: true } : { unread: s || lc(a && a.text) || '(no words)' });
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function walk(es, a, def) {
  for (const e of [].concat(es || [])) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'venture') read(e, a, def);
    walk(e.sub, a, def); walk(e.then, a, def); walk(e.else, a, def);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, a, def);
  }
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (a) walk(a.effects, a, def);
  }
  const t = lc(def.text);
  // e2 (Dungeon Delver): 'Commander creatures you own have "Room abilities … trigger an additional time."': one more per such commander (dungeons.js)
  if (/\bcommander creatures you own have "room abilities of dungeons you own trigger an additional time\.?"/.test(t)) def.rdRoomTwiceCmdr = true;
  else if (/\broom abilities of dungeons you own trigger an additional time\b/.test(t)) def.rdRoomTwice = true;
  if (/\b(?:you'?ve completed a dungeon|you complete a dungeon|completed a dungeon)\b/.test(t)) def.rdDungeonPayoff = true;
  return def;
}

/** A dungeon card's rooms, top first, each with its room ability (the def's trigger whose text starts with the room's name). */
function rooms(def, oracle) {
  const lines = String(oracle || '').split('\n').map(x => x.trim()).filter(x => / — /.test(x) && !/^you can'?t enter\b/i.test(x));
  const out = lines.map(x => {
    const m = /^(.+?) — (.*?)(?:\s*\(Leads to: ([^)]*)\))?$/.exec(x);
    const name = m[1], text = m[2];
    const rec = (def.triggers || []).find(r => String(r.a.text || '').startsWith(name + ' —')) || null;
    return { name, text, rec, leads: m[3] ? m[3].split(/,\s*/) : [] };
  });
  for (const r of out) { r.next = r.leads.map(n => out.findIndex(x => x.name === n)).filter(i => i >= 0); delete r.leads; }
  return out;
}

module.exports = { read, parse, readWords, rooms };
