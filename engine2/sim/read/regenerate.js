'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part regenerate (P22, 9 Dec): which permanent gets a regeneration shield (701.19), read once when the card
// is loaded. effects.js OPS.regenerate reads only `e.rd`:
//
//   who   'self' ("Regenerate this creature") | 'host' (enchanted / equipped creature) | 'target' (what: 'creature' |
//         'permanent' | 'artifact' | 'land', adj: colours and adjectives, sub / subs (any of), colours (any of), other, ctl) | 'that' (what the ability already
//         chose or names) | 'each' (the effect's own filter: "Regenerate each creature you control")
//   unread  the words, when not understood
// "If ~ would be destroyed, regenerate it" is a replacement ability (read/replacement.js 'regen_auto'); "can't be
// regenerated" is the destroy reader's (rd.noRegen) and the restriction reader's.

const { lc, listOf } = require('./clauses');
const PD = require('./prevent_damage');

const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const ADJ = new Set(['artifact', 'attacking', 'blocking', 'legendary', 'tapped', 'untapped', 'nonblack', 'nonartifact']);

function readWords(t) {
  let m;
  if (/^regenerate (?:~|it)$/.test(t)) return { who: 'self' };
  if (/^regenerate (?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(t)) return { who: 'host' };
  if (/^regenerate (?:that creature|that permanent|it|them|those creatures)$/.test(t)) return { who: 'that' };
  // "Regenerate target Insect, Rat, Spider, or Squirrel" (Swarmyard), "target black or green creature" (Orcish Healer)
  if ((m = /^regenerate target ([a-z]+(?:, [a-z]+)*,? or [a-z]+)$/.exec(t))) { const subs = m[1].split(/,? or |, /).map(x => x.trim()).filter(Boolean); if (!subs.some(x => COL[x] || ADJ.has(x) || /^(creature|permanent|player)$/.test(x))) return { who: 'target', what: 'creature', adj: [], subs }; }
  if ((m = /^regenerate target (white|blue|black|red|green) or (white|blue|black|red|green) creature$/.exec(t))) return { who: 'target', what: 'creature', adj: [], colours: [COL[m[1]], COL[m[2]]] };
  // "Regenerate target creature with a +1/+1 counter on it" (Sporeback Troll), "…with power 5 or greater" (Vagrant Plowbeasts)
  if ((m = /^regenerate target creature with an? ([+\-0-9/a-z]+) counter on it$/.exec(t))) return { who: 'target', what: 'creature', adj: [], withCounter: m[1] };
  if ((m = /^regenerate target creature with power (\d+) or greater$/.exec(t))) return { who: 'target', what: 'creature', adj: [], minPower: +m[1] };
  // "Then if that creature's toughness is 1 or greater, regenerate it" (Gore Vassal): the creature the ability just changed
  if ((m = /^if that creature'?s toughness is (\d+) or greater, regenerate it$/.exec(t))) return { who: 'that', minTough: +m[1] };
  // "The next time target land would be destroyed this turn, remove all damage marked on it instead" (Pyramids): a shield
  // that only removes damage (no tap, not out of combat: Game#regenerate, o.dmgShield)
  if (/^the next time target land would be destroyed this turn, remove all damage marked on it instead$/.test(t)) return { who: 'target', what: 'land', adj: [], soft: true };
  if ((m = /^regenerate (another )?target (.+?)( you control)?$/.exec(t))) {
    const w = m[2].split(' '), noun = w.pop();
    if (!/^(creature|permanent|artifact|land)$/.test(noun) && !/^[a-z]+$/.test(noun)) return null;
    const known = /^(creature|permanent|artifact|land)$/.test(noun);
    if (w.some(a => !(COL[a] || ADJ.has(a)))) return null;
    return Object.assign({ who: 'target', what: known ? noun : 'creature', adj: w.map(a => COL[a] || a) }, known ? {} : { sub: noun }, m[1] ? { other: true } : {}, m[3] ? { ctl: 'you' } : {});
  }
  if (/^regenerate (?:each|all) /.test(t)) return { who: 'each' };
  return null;
}
function read(e, a, def) {
  if (!e || e.op !== 'regenerate') return null;
  const key = lc(e.text) + '|' + lc(a && a.text).length + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const short = def && def.name ? lc(def.name.split(/,| the /)[0]).trim() : '';
  // "Regenerate Eron." (Eron the Relentless): the card's short name is ~
  const fix = x => x.replace(/^~ (?=target |another |each |all |enchanted |equipped |that |it$|them$)/, 'regenerate ').replace(/^regenerate (.+?)(\.?)$/, (m0, w, dot) => (short && w === short ? 'regenerate ~' + dot : m0));   // a card named Regenerate
  const ss = PD.sentencesOf((a && a.text) || e.text || '', def).map(fix).flatMap(x => x.split(/(?:, then | and (?=regenerate))/)).map(x => x.replace(/\.$/, '').replace(/^then /, '').replace(/^you may /, '').replace(/^if you do, /, '').trim())
    .map(x => x.replace(MN.head(/if [^,]+, also (?=regenerate\b)/), ''));   // P53: "Spell mastery — If …, also regenerate each other creature you control" (Dark Dabbling)
  const own = fix(PD.norm(e.text, def).replace(/\.$/, '').trim());
  const mine = ss.filter(x => /^regenerate\b/.test(x));
  const all = listOf((a && a.effects) || [e], []).filter(x => x.op === 'regenerate');
  const pick = /^regenerate\b/.test(own) ? own : mine.length ? mine[Math.min(Math.max(0, all.indexOf(e)), mine.length - 1)]
    : ss.find(x => /^if that creature'?s toughness is \d+ or greater, regenerate it$|^the next time target land would be destroyed this turn, remove all damage marked on it instead$/.test(x));
  let rd = pick ? readWords(pick) : null;
  // "…: Regenerate" with the words elsewhere ("{B}: Regenerate this creature" filed without text): the effect's own target
  if (!rd && !pick && e.target && e.target.object && e.target.object.or_self && !e.target.n_targets) rd = { who: 'self' };
  if (!rd && !pick && !own && !lc(a && a.text).trim()) rd = { who: 'self' };   // a bare effect with no words: its source
  // umbra armor / totem armor filed as a regenerate effect: the keyword's own code (Game#umbraSave)
  if (!rd && /\b(?:umbra|totem) armor\b|instead remove all damage (?:marked on|from) it and destroy ~/.test(PD.norm((a && a.text) || '', def))) rd = { who: 'by', by: 'umbra_armor' };
  if (!rd) rd = { unread: pick || own || lc(a && a.text) || '(no words)' };
  // T326 (Debt of Loyalty): "Regenerate target creature. You gain control of that creature if it regenerates this way.": the shield
  // carries the control change (Game#regenerate, as it is used; read/gain_control.js 'by')
  if (rd.who === 'target' && /^regenerate target creature\. you gain control of that creature if it regenerates this way\.?$/.test(PD.norm((a && a.text) || '', def).trim())) rd.thenControl = true;
  // c5c34c (Skeleton Scavengers): "Regenerate this creature. When it regenerates this way, put a +1/+1 counter on it.": the shield carries the
  // counter (Game#regenerate puts it as the shield is used; read/put_counter.js 'by')
  { const tc = rd.who === 'self' && /:\s*regenerate (?:this creature|~)\. when it regenerates this way, put a ([+-]1\/[+-]1) counter on it\.?$/.exec(PD.norm((a && a.text) || '', def).trim()); if (tc) rd.thenCounter = tc[1]; }   // (e3e415 Matopi Golem: -1/-1 too)
  // T326 (Soldevi Sentry): "{1}: Choose target opponent. Regenerate this creature. When it regenerates this way, that player may draw a
  // card.": the shield carries the draw beside it (Game#regenerate runs it as the shield is used; rdBy: never run as the ability resolves)
  if (rd.who === 'self' && a && /^\{[^}]+\}: choose target opponent\. regenerate (?:this creature|~)\. when it regenerates this way, that player may draw a card\.?$/.test(PD.norm(a.text || '', def).trim())) {
    const dr = (a.effects || []).find(x => x && x.op === 'draw' && x.condition && /^when it regenerates this way\b/i.test(String(x.condition.text || '').trim()));
    if (dr) { rd.thenEff = dr; Object.defineProperty(dr, 'rdBy', { value: 'regenerate', enumerable: false, writable: true, configurable: true }); } }
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}
function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'regenerate') read(e, a, def);
  }
  return def;
}
function readRow(row) {
  const def = { name: row.c };
  const a = row.a || { kind: row.akind, text: row.text, effects: [row.e] };
  const e = (listOf(a.effects, []).filter(x => x.op === 'regenerate')[0]) || row.e;
  delete e.rd;
  return read(e, a, def);
}
module.exports = { read, parse, readRow };
