'use strict';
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
  const fix = x => x.replace(/^~ (?=target |another |each |all |enchanted |equipped |that |it$|them$)/, 'regenerate ');   // a card named Regenerate
  const ss = PD.sentencesOf((a && a.text) || e.text || '', def).map(fix).flatMap(x => x.split(/(?:, then | and (?=regenerate))/)).map(x => x.replace(/\.$/, '').replace(/^you may /, '').replace(/^if you do, /, '').trim());
  const own = fix(PD.norm(e.text, def).replace(/\.$/, '').trim());
  const mine = ss.filter(x => /^regenerate\b/.test(x));
  const all = listOf((a && a.effects) || [e], []).filter(x => x.op === 'regenerate');
  const pick = /^regenerate\b/.test(own) ? own : mine[Math.min(Math.max(0, all.indexOf(e)), mine.length - 1)];
  let rd = pick ? readWords(pick) : null;
  // "…: Regenerate" with the words elsewhere ("{B}: Regenerate this creature" filed without text): the effect's own target
  if (!rd && !pick && e.target && e.target.object && e.target.object.or_self && !e.target.n_targets) rd = { who: 'self' };
  if (!rd && !pick && !own && !lc(a && a.text).trim()) rd = { who: 'self' };   // a bare effect with no words: its source
  // umbra armor / totem armor filed as a regenerate effect: the keyword's own code (Game#umbraSave)
  if (!rd && /\b(?:umbra|totem) armor\b|instead remove all damage (?:marked on|from) it and destroy ~/.test(PD.norm((a && a.text) || '', def))) rd = { who: 'by', by: 'umbra_armor' };
  if (!rd) rd = { unread: pick || own || lc(a && a.text) || '(no words)' };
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
