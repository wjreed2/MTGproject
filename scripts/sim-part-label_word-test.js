#!/usr/bin/env node
'use strict';
// Part test T4: label words. An ability word (207.2c) or a flavor word (207.2d) that read/ability_word.js WORDS does not list
// ("Exterminate! — When this creature enters, …", "Eminence — …", "Protector — …", "Smear Campaign — {1}, {T}: …") has no rules
// meaning: the line under it is an ordinary ability the card data holds as its own record (trigger, static, activated). The lock
// gives such a card the part keyword:label word (read/ability_word.js labelOf), and words:keyword:label word when a line under the
// word is not read: a condition read/branch.js does not read, voting (701.38, not modelled), or no record for the line.
// Rows play the line on real cards (scripts/fixtures/parts/label_word.json, the shared runner scripts/sim-part-p26-run.js).
const path = require('path');
const sim = require('../engine2/sim');
const AW = require('../engine2/sim/read/ability_word');
const L = require('./playtest-card-lock');
const fx = require('./fixtures/parts/label_word-cards.json').cards;
const table = require(process.argv[2] ? path.resolve(process.argv[2]) : './fixtures/parts/label_word.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
const defOf = n => deck.unique.find(d => d.name === n);

console.log('reader: which words are labels, and whether the lines under them are read');
{
  // [card, word, 'read' | 'unread' | 'not a label', why]
  const rows = [
    ['Dalek Drone', 'exterminate!', 'read', 'an enters trigger'],
    ['Displacer Kitten', 'avoidance', 'read', 'a cast trigger'],
    ['Jumbo Cactuar', '10,000 needles', 'read', 'an attack trigger'],
    ['Vexilus Praetor', 'aegis of the emperor', 'read', 'a grant static'],
    ['Skorpekh Lord', 'command protocols', 'read', 'a pump and grant static'],
    ['Clamavus', 'proclamator hailer', 'read', 'a counted pump static'],
    ['Rikku, Resourceful Guardian', 'steal', 'read', 'an activated ability'],
    ['Edgar Markov', 'eminence', 'not a label', 'eminence is in WORDS (POOLB: its own part)'],
    ['Cryptothrall', 'protector', 'read', 'a grant static'],
    ['Daily Bugle Building', 'smear campaign', 'read', 'an activated ability'],
    ['Commissar Severina Raine', 'leading from the front', 'read', 'an attack trigger'],
    ['Commissar Severina Raine', 'summary execution', 'read', 'an activated ability'],
    ["Council's Judgment", 'will of the council', 'read', 'an object vote (701.38, T69 read/vote.js: the play is in sim-part-vote-test.js)'],
    ['Expropriate', "council's dilemma", 'read', 'a choice vote; "owned by the voter" and "for each time / money vote" read (T344: the play is in sim-part-vote-test.js)'],
    ["Selvala's Stampede", "council's dilemma", 'read', 'a choice vote (T69); its reveal is not'],
    ['Captain Mar-Vell, Space-Born', 'cosmic awareness', 'read', 'the condition "an opponent has cast a spell this turn" is read (T326 batch 11, filter.js opp_cast_any; played in sim-part-t326-test.js)'],
    ['Gyruda, Doom of Depths', 'companion', 'not a label', 'companion has rules (702.139)'],
    ['Case of the Stashed Skeleton', 'solved', 'not a label', 'a Case is solved (719.3c)'],
    ['Dalek Drone', 'flying', 'not a label', 'a keyword on its own line'],
  ];
  for (const [card, w, want, why] of rows) {
    const d = defOf(card); if (!d) { check(card + ' in the fixture', false); continue; }
    const l = AW.labelOf(d, w);
    const got = !l ? 'not a label' : l.unread ? 'unread' : 'read';
    check(`${card} / ${w}: ${want} (${why})`, got === want, l);
    const ps = L.partsOf(d);
    if (want === 'read') check(`…the lock gives it keyword:label word, not keyword:${w}`, ps.has('keyword:label word') && !ps.has('keyword:' + w) && !ps.has('words:keyword:label word'), [...ps]);
    if (want === 'unread') check('…the lock gives it words:keyword:label word', ps.has('words:keyword:label word'), [...ps]);
    if (want === 'not a label' && w !== 'flying' && !AW.WORDS.includes(w)) check(`…the lock keeps keyword:${w}`, ps.has('keyword:' + w), [...ps]);
  }
  // T69: a vote read whole. T326: Selvala's reveal "until you reveal a creature card for each wild vote" is read too (the votes'
  // count, read/reveal.js; played: sim-part-t326-test.js), so no words part is left
  { const d = defOf("Selvala's Stampede"); check("Selvala's Stampede: the vote is read and so is the reveal (T69, T326)", L.partsOf(d).has('keyword:label word') && ![...L.partsOf(d)].some(p => /^words:/.test(p)), [...L.partsOf(d)]); }
  // a label line that is read: Clamavus's amount the data filed as a condition ('for each +1/+1 counter on it') is the pump's
  // own amount since T249 (cards.js; counted on each creature: sim-part-t249-test.js plays it), so no part holds it back
  { const d = defOf('Clamavus'); check('Clamavus: the label is read, no words:condition left (T249)', L.partsOf(d).has('keyword:label word') && !L.partsOf(d).has('words:condition') && !d.statics.some(r => (r.a.effects || []).some(e => e.op === 'pump' && e.condition)), [...L.partsOf(d)]); }
  // synthetic lines: a word printed on its own line too is not a label; a label line with no record is unread
  const mk = (text, kws, more) => Object.assign({ name: 'Test Card', text, keywords: new Map(kws.map(k => [k, null])), triggers: [], statics: [], activated: [], abilities: [], restrictions: [] }, more || {});
  check('a word printed alone on a line ("Rage") is not a label', AW.labelOf(mk('Rage\nRage — Whenever this creature attacks, draw a card.', ['rage']), 'rage') === false);
  const nr = AW.labelOf(mk('Rage — Whenever this creature attacks, draw a card.', ['rage']), 'rage');
  check('a label line with no ability record is unread', !!(nr && nr.unread && /no ability record/.test(nr.unread)), nr);
}

const extra = {
  // the card becomes this seat's commander and goes to the command zone (eminence: Game#_refresh reads g.commander)
  commander(c, st) { const { g, name } = c.split(st.card); const o = ['library', 'hand'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!o) throw new Error('not in deck: ' + st.card); g.move(o, 'command'); g.commander = o; o.isCommander = true; g.dirty(); },
  // can the seat cast the card from its hand with exactly this mana? (st.want)
  castWith(c, st) { const g = c.G(st.card.split(':')[0]), name = st.card.split(':').slice(1).join(':'); const o = g.you.hand.find(x => x.def.name === name) || c.put(st.card, 'hand'); g.you.pool.length = 0; g.you.pool.push(...st.pool); c.t.active = g; const got = !!g.castable(o, 'hand'); g.you.pool.length = 0; return { ok: got === st.want, det: got }; },
  kw(c, st) {
    const out = []; let ok = true;
    for (const [k, ks] of Object.entries(st.kw)) { const o = c.refOf(k); const g = o && (o.home || c.G(k.split(':')[0])); for (const w of ks) if (!o || !g.hasKw(o, w)) { ok = false; out.push(k + ' lacks ' + w); } }
    for (const [k, ks] of Object.entries(st.nokw || {})) { const o = c.refOf(k); const g = o && (o.home || c.G(k.split(':')[0])); for (const w of ks) if (o && g.hasKw(o, w)) { ok = false; out.push(k + ' has ' + w); } }
    return { ok, det: out.join('; ') };
  },
  pt(c, st) {
    const out = []; let ok = true;
    for (const [k, v] of Object.entries(st.pt)) { const o = c.refOf(k); const ch = o && (o.home || c.G(k.split(':')[0])).chars(o); const [p, t] = v.split('/').map(Number); if (!ch || ch.power !== p || ch.toughness !== t) { ok = false; out.push(k + ' ' + (ch ? ch.power + '/' + ch.toughness : 'missing')); } }
    return { ok, det: out.join('; ') };
  },
  toBf(c, st) { const g = c.G(st.card.split(':')[0]); const o = g.commander; g.move(o, 'battlefield'); o.sick = false; g.flush(); },
  // protection from everything (702.16j): checked through the engine's own protection test
  prot(c, st) { const TB = require('../engine2/sim/table'); const src = c.find(st.src).o; const out = []; let ok = true; for (const [k, want] of Object.entries(st.prot)) { const o = c.refOf(k); const g = o && (o.home || c.G(k.split(':')[0])); const got = !!TB.protectedFrom(g, o, src); if (got !== want) { ok = false; out.push(k + ' ' + got); } } return { ok, det: out.join('; ') }; },
  fresh(c, st) { const o = c.refOf(st.card); return { ok: !!o && o.zone === 'battlefield' && o.sick === true, det: o ? o.zone + ' sick=' + o.sick : 'missing' }; },
};
const { runTable } = require('./sim-part-p26-run');
const f = runTable(table, extra);
console.log(`\nreaders: ${passed} passed, ${failed} failed`);
process.exit(f || failed ? 1 : 0);
