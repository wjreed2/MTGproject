'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part discard (P18, 9 Dec): every wording decision about an effect that makes a player discard is made here,
// once, when the card is loaded. The handler (effects.js OPS.discard) reads only the fields written under `e.rd`. (Discard as
// a COST is not this part: activated abilities' costs are P11, additional and alternative costs P32. Connive, recruit and
// learn are read by read/draw.js, which marks their discard `rdBy`.)
//
//   key      the words it was read from (an effect copied with other words is read again)
//   words    the clause it was read from (its own text, or the ability's clause when the data gave it none)
//   form     'n'        a player discards N cards; who chooses: `random` (at random), `caster` (you look at / see their hand and
//                       choose, `cf` the kind you may choose, `upTo`), else the discarding player (`f` the kind they must
//                       discard: "discard a creature card")
//            'hand'     a player discards their whole hand ("discard your hand", "all the cards in their hand")
//            'rest'     a player keeps `keep` cards of their choice (a number, 'x', or 'fewest': as many as the player with the fewest
//                       cards in hand, the Balance family) and discards the rest
//            'all_kind' a player discards every card in hand of a kind (`f`: "discards all nonland cards")
//            'it'       the card an anaphor names ("if it isn't a land card, discard it": ctx.last / the event's card)
//            'by'       another part's code does it (`by`: 'connive' / 'recruit' / 'learn' / 'unless' (a branch's "unless you
//                       discard a card" pays it) / 'cost' (an additional or alternative cost's words))
//            'unread'   not understood: the handler records a gap and does nothing
//   who      'you' | 'each_player' | 'each_opponent' | 'target_player' | 'target_opponent' | 'that_player' (the player the
//            ability is about: its chosen player, the trigger's player) | 'defending' | 'controller' (the controller of the
//            object the ability is about) | 'couldnt' ("each player / opponent who can't" the sacrifice before it) | 'those'
//            (the players an attack was aimed at: "you and those players each draw a card, then discard")
//   may      the discarding player may decline ("you may discard a card", "each player may discard their hand"); for the caster
//            form, "you may choose" (`may` too)
//   n        how many: a number, or null when the data's `e.n` is the amount (X, "that many", "for each …", "equal to …");
//            `upTo` "up to N"; `any` "any number of"; `half` 'down' | 'up' ("half the cards in their hand, rounded down")
//   f        the kind of card the discarding player must discard ({ types, notTypes, mvMax }), null for any card
//   cf       the caster form's kind of card you may choose (same shape)
//   unless   { discard: { n, f } } "unless they discard a land card" (one such card instead) | { life: N } "unless they pay N
//            life" | { mana: '{2}' } "unless they pay {2}": the discarding player decides
//   when     'now' | 'end' (at the beginning of the next end step)
//   condRead the effect's data condition is read here (runList runs it without that condition)
//   unread   the words when they are not understood

const lc = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);
const NUMW = 'an|a|one|another|two|three|four|five|six|seven|eight|nine|ten|\\d+|x|that many';

const SUBS = new Set(require('../subtypes.json').map(x => String(x).toLowerCase()));
const CARD_TYPES = ['land', 'creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'kindred', 'legendary', 'historic', 'permanent'];

// "nonland", "creature", "noncreature, nonland", "artifact or creature", "instant or sorcery", "nonland permanent",
// "creature or planeswalker", "creature, enchantment, or planeswalker" (+ "with mana value N or less") → a card filter, or null
// when a word is not known.
function cardKind(s0) {
  let s = lc(s0).replace(/\bcards?\b/g, '').replace(/\s+/g, ' ').trim();
  const out = {};
  const mv = / with mana value (\d+) or (less|greater)$/.exec(s);
  if (mv) { if (mv[2] === 'less') out.mvMax = +mv[1]; else out.mvMin = +mv[1]; s = s.slice(0, mv.index).trim(); }
  { const cl = /^((?:white|blue|black|red|green)(?:,? or (?:white|blue|black|red|green))+) (.*)$/.exec(s);   // "a green or white creature card" (Talara's Bane)
    if (cl) { out.colours = cl[1].split(/,? or /); s = cl[2].trim(); } }
  { const nc = /^non(white|blue|black|red|green) ?(.*)$/.exec(s); if (nc) { out.notColour = nc[1]; s = nc[2].trim(); if (!s) return out; } }   // t326 (Specter's Shriek: "a nonblack card")
  { const cm = /^(colorless|multicolored|monocolored|white|blue|black|red|green) ?(.*)$/.exec(s); if (cm) { out.colour = cm[1]; s = cm[2].trim(); if (!s) return out; } }
  if (/^nonbasic land$/.test(s)) { out.types = ['land']; out.notBasic = true; return out; }   // Encroach
  if (/^basic land$/.test(s)) { out.types = ['land']; out.basic = true; return out; }   // Thirst for Discovery
  // creature / card subtypes ("a Spirit or Arcane card": Psychic Spear): any of them
  { const ps = s.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim()).filter(Boolean);
    if (ps.length && ps.every(p => !CARD_TYPES.includes(p) && !/^non/.test(p) && SUBS.has(p))) { out.subs = ps; return out; } }
  if (!s) return out;
  const parts = s.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim()).filter(Boolean);
  // "noncreature, nonland": every word a "non-" is an AND of exclusions; otherwise the words are alternatives
  if (parts.every(p => /^non-?[a-z]+$/.test(p))) {
    const nt = parts.map(p => p.replace(/^non-?/, ''));
    if (!nt.every(t => CARD_TYPES.includes(t))) return null;
    out.notTypes = nt; return out;
  }
  const types = [];
  for (const p of parts) {
    const m = /^(?:(non-?[a-z]+) )?([a-z]+)$/.exec(p);
    if (!m || !CARD_TYPES.includes(m[2])) return null;
    if (m[1]) { const x = m[1].replace(/^non-?/, ''); if (!CARD_TYPES.includes(x)) return null; (out.notTypes = out.notTypes || []).push(x); }
    if (m[2] !== 'permanent' || !m[1]) types.push(m[2]);
  }
  if (types.length) out.types = types;
  return out;
}

// Does card `o` (a hand card) fit a filter cardKind made?
function fits(o, f, x) {
  if (!f) return true;
  const d = o.def, has = t => (t === 'permanent' ? !!d.isPermanent : t === 'legendary' ? !!(d.supertypes && d.supertypes.has('legendary')) : t === 'historic' ? !!((d.supertypes && d.supertypes.has('legendary')) || d.types.has('artifact') || (d.subLc || []).includes('saga')) : d.types.has(t));
  if (f.types && !f.types.some(has)) return false;
  if (f.name != null && d.name !== f.name) return false;   // T163: a chosen name, resolved by effects.js discardNow
  if (f.nameLc != null && String(d.name || '').toLowerCase() !== f.nameLc) return false;   // e3e415 (Stomping Slabs: read/branch.js wayOf "a card named …")
  if (f.notBasic && d.supertypes && d.supertypes.has('basic')) return false;
  if (f.basic && !(d.supertypes && d.supertypes.has('basic'))) return false;
  if (f.subs && !f.subs.some(sb => (d.subLc || []).includes(sb)) && !(f.orKw && d.keywords && d.keywords.has(f.orKw))) return false;   // (c5 orKw: Shipwreck Sifters' "or a card with disturb")
  if (f.colours) { const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }; if (!f.colours.some(c => (d.colors || []).includes(C[c]))) return false; }
  if (f.notTypes && f.notTypes.some(has)) return false;
  if (f.notColour && (d.colors || []).includes({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[f.notColour])) return false;   // c5c34c (Redcap Melee: "a nonred permanent")
  if (f.mvMax != null && (d.mv || 0) > (f.mvMax === 'x' ? (x == null ? 0 : x) : f.mvMax)) return false;
  if (f.mvMin != null && (d.mv || 0) < (f.mvMin === 'x' ? (x == null ? 0 : x) : f.mvMin)) return false;
  if (f.colour) { const cs = (d.colors || []).length; const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
    if (f.colour === 'colorless' ? cs !== 0 : f.colour === 'multicolored' ? cs < 2 : f.colour === 'monocolored' ? cs !== 1 : !(d.colors || []).includes(C[f.colour])) return false; }
  return true;
}

// The clauses of an ability's text that make someone discard (not an activation cost, not an additional cost).
function clausesOf(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  const sents = body.split(/(?<=\.)(?<!(?:^|[^a-z])[a-wyz]\.)\s+|(?<=\.")\s+(?=[a-z])|\s*•\s*|\n/)   // (T326: not after a one-letter abbreviation, "u.s.s. enterprise-c").map(s => s.trim()).filter(Boolean);
  const out = [];
  for (let s of sents) {
    s = s.replace(/^[ivx]+(?:, [ivx]+)* — /, '').replace(/^\+ (?:\{[^}]+\})+ — /, '').replace(/^[a-z' .-]+ — /, '').trim();
    if (/^[^"]*?:\s/.test(s)) s = s.replace(/^[^"]*?:\s+/, '');
    if (!/\bdiscard/.test(s) || /^as an additional cost\b/.test(s)) continue;
    out.push(s);
  }
  return out;
}

const PARENT = new WeakMap();   // an effect inside a branch → that branch (its condition may hold the clause's "unless …")
function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    if (e.op === 'branch') for (const x of e.sub || []) if (x && typeof x === 'object') PARENT.set(x, e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

const keyOf = (e, a) => lc(e.text).replace(/\.$/, '') + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + JSON.stringify((e.target && e.target.object) || null).length + '|' + String((e.condition && e.condition.text) || '').length + '|' + JSON.stringify(e.n || null) + '|' + (e.rdBy || '');
function read(e, a, def, cl) {
  if (!e || e.op !== 'discard') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text);
  const key = keyOf(e, a);
  if (e.rd && e.rd.key === key) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (/\bdiscard/.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, own, words, form: null };
  e.rd = rd;
  if (own === 'puts the rest into their graveyard' && /\bthat player exiles a card from it, then you exile a card from it\. repeat this process until all cards in that hand have been exiled\. that player returns the cards they exiled this way to their hand and puts the rest into their graveyard\b/.test(at)) { rd.form = 'by'; rd.by = 'exile'; return rd; }   // c5c34c (Struggle for Sanity: effects.js exile 'struggle')
  // c5c34c (Circling Vultures: "You may discard this card any time you could cast an instant."): the static's permission is a hand
  // ability cards.js makes ('Discard this card:' with no effect, Game#handAbilitiesOf); the static itself does nothing
  if (a && a.kind === 'static' && /^you may discard this card any time you could cast an instant\.?$/.test(at.trim())) { rd.form = 'by'; rd.by = 'hand_ability'; return rd; }
  // T326 (Phantasmagorian: "When you cast this spell, any player may discard three cards. If a player does, counter Phantasmagorian."):
  // each player in turn order may discard N; one who does makes the "if a player does" after it true (effects.js 'any_may')
  { const m = /^any player may discard (\w+) cards$/.exec(words.trim()); if (m && num(m[1])) { rd.form = 'any_may'; rd.n = num(m[1]); return rd; } }
  // T326 (Rise // Fall's Fall): "… then discards each nonland card revealed this way": the nonland cards the random reveal before it showed
  if (/^target player reveals two cards at random from their hand, then discards each nonland card revealed this way\.?$/.test(at.trim()) && (!own.trim() || /\bdiscards each nonland card revealed this way$/.test(own.trim()))) { rd.form = 'nonland_revealed'; rd.who = 'that'; return rd; }
  // c5 (Nebuchadnezzar): "Then that player discards all cards with that name revealed this way.": the named cards among those the reveal
  // before it showed (effects.js discardOp 'named_revealed')
  if (/^(?:then )?that player discards all cards with that name revealed this way$/.test(own.trim()) && /\bchoose a card name\. target opponent reveals x cards at random from their hand\b/.test(at)) { rd.form = 'named_revealed'; rd.who = 'that'; return rd; }
  /* c5c34c (Sirocco): "Target player reveals their hand. For each blue instant card revealed this way, that player discards that card
     unless they pay 4 life.": card by card, that player pays the life or discards it (effects.js discardOp 'each_revealed_unless') */
  { const sm = /^for each (white|blue|black|red|green) (instant|sorcery|creature|artifact|enchantment|land) card revealed this way, that player discards that card unless they pay (\d+) life$/.exec(words.trim());
    if (sm && /^target player reveals their hand\. for each /.test(at)) { rd.form = 'each_revealed_unless'; rd.who = 'that'; rd.colour = ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[sm[1]]; rd.type = sm[2]; rd.life = +sm[3]; if (e.condition && /^unless they pay \d+ life$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; return rd; } }
  // c5 (Oath of Scholars): "that player chooses target player who has more cards in hand than they do and is their opponent. The
  // first player may discard their hand and draw three cards.": the upkeep's player, if such an opponent; the draw is this one's
  // (effects.js discardOp 'oath_hand'; read/draw.js by 'oath')
  if (/^that player chooses target player who has more cards in hand than they do and is their opponent\. the first player may discard their hand$/.test(own.trim())) { rd.form = 'oath_hand'; rd.who = 'that'; rd.may = true; rd.n = 3; return rd; }
  classify(e, rd, words, at, def, a);
  return rd;
}

const WHO = [
  [/^(?:you )?(may )?discards? /, 'you'],
  [/^each player on your team (may )?discards? /, 'you'],          // no team games here: your team is you (810 only)
  [/^each player (may )?discards? /, 'each_player'],
  [/^(?:each opponent|each other player|each of your opponents) (may )?discards? /, 'each_opponent'],
  // T75: "any number of target players each discard …" (Tinybones Joins Up, Cabal Conditioning): chosen as it goes on the stack
  // (effects.js announceTargetPlayers, as for mill and draw); rd.count below
  [/^any number of target (?:players|opponents) each (may )?discards? /, 'target_players'],
  [/^target player (may )?discards? /, 'target_player'],
  [/^target opponent (may )?discards? /, 'target_opponent'],
  // T326 day D (Fervent Mastery: "an opponent discards any number of cards, then draws that many cards"): chosen as it resolves, not
  // a target (effects.js discardSeats -> chooseOppNow)
  [/^an opponent (may )?discards? /, 'chosen_opp'],
  [/^(?:that player|they|the player|that opponent|the chosen player|that attacking player|that player or that planeswalker'?s controller) (may )?discards? /, 'that_player'],
  [/^defending player (may )?discards? /, 'defending'],
  // c5c34c (Chain of Plasma): "that player or that permanent's controller may discard a card": the player the damage before it
  // hit, or the damaged permanent's controller (effects.js discardSeats 'about', aboutPayer)
  [/^(?:then )?that player or that permanent'?s controller (may )?discards? /, 'about'],
  [/^(?:its controller|that creature'?s controller|that spell'?s controller|enchanted creature'?s controller) (may )?discards? /, 'controller'],
  [/^(?:each player|each opponent) who can'?t (may )?discards? /, 'couldnt'],
];
const SUBJ = { each_opponent: 'each opponent', target_opponent: 'target opponent', each_player: 'each player', target_player: 'target player' };

function classify(e, rd, w0, at, def, a) {
  let w = w0;
  const f0 = (e.target && e.target.object) || null, who0 = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  rd.when = 'now';
  // e3e415 (Phantasmagorian): "any player may discard three cards. If a player does, …": each player in turn order may discard that
  // many; one who does stops it (effects.js discard 'any_may'; "if a player does" is ctx.prevDid)
  { const am = /^any player may discard (two|three|four|five|\d+) cards$/.exec(lc(e.text || '').trim().replace(/\.$/, ''));
    if (am) return set('any_may', { n: ({ two: 2, three: 3, four: 4, five: 5 })[am[1]] || +am[1] }); }
  // c5 (Noxious Vapors): "… then discards all other nonland cards": read/reveal.js 'vapors' does it
  if (/^(?:then )?(?:each player )?discards all other nonland cards$/.test(lc(e.text || '').trim().replace(/\.$/, '')) && /\bchooses one card of each colou?r from it, then discards all other nonland cards\b/.test(lc((a && a.text) || ''))) return set('by', { by: 'reveal' });
  // T326 (Harness Infinity): "Exchange your hand and graveyard." filed as a discard and a return: the return does the exchange (no
  // card is discarded: read/reanimate.js 'exchange_zones')
  if (/^exchange your (?:hand|graveyard|library) and (?:hand|graveyard|library)\.?$/.test(lc(e.text).trim()) && a && (a.effects || []).some(x => x && x !== e && x.op === 'return_from_gy' && /^exchange your\b/i.test(String(x.text || '').trim()))) return set('by', { by: 'exchange_zones' });
  // "The next time you would draw a card this turn, each opponent discards a card instead" (Words of Waste): the condition is the
  // one-shot draw replacement (read/branch.js next_draw, effects.js); the effect is what follows it
  if (cond === 'the next time you would draw a card this turn' && w && w.startsWith(cond + ', ')) w = w.slice(cond.length + 2).replace(/ instead$/, '');

  // the keyword actions read/draw.js owns (connive / recruit / learn: their discard is done there)
  if (e.rdBy) return set('by', { by: e.rdBy });
  // T326 day A (Unstable Experiment): "…, then up to one target creature you control connives." filed as this discard (its
  // reminder's +1/+1 counter as its sub): the connive itself (701.50; effects.js connive), the sub is its counter
  if (/^(?:then )?up to one target creature you control connives$/.test(w || '')) {
    for (const x of [].concat(e.sub || [])) if (x && (x.op === 'put_counter' || x.op === 'branch')) x.rdBy = 'connive';
    return set('connive', { connive: { form: 'connive', conniver: 'target', upTo: true, tgt: { types: ['creature'], controller: 'you' }, n: { kind: 'fixed', value: 1 } } });
  }
  // a replacement's "instead" (Mox Diamond's "discard a land card instead", Library of Leng): not a discard that runs here
  if (a && a.kind === 'replacement' && oppDiscardLine(at)) return set('by', { by: 'replacement' });   // Game#discard (oppDiscardOf)
  if (a && a.kind === 'replacement' && LENG.test(lc(at).trim())) return set('by', { by: 'replacement' });   // e2: Game#discard (lengOf)
  if (a && a.kind === 'replacement' && require('./draw').cryptOf(at)) return set('by', { by: 'replacement' });   // c5c34c (Breathstealer's Crypt): Game#draw
  // T326 (Heightened Awareness): "As this enchantment enters, discard your hand.": done as it enters (614.1c, Game#_entered; read/replacement.js)
  if (a && a.kind === 'replacement' && /^as (?:this [a-z]+|~) enters, discard your hand\.?$/.test(lc(at).trim()) && /^discard your hand$/.test(lc(w || '').trim())) return set('hand', { who: 'you' });
  if (a && a.kind === 'replacement') return unread('replacement: ' + (w || at));
  // "… connives" / "recruit" / "learn" whose discard the data kept as a plain effect of its own (read/draw.js did not claim it):
  // the reminder text is the reading ("draw a card, then discard a card"; learn's "discard a card to draw a card" is its mode)
  if (!w && /\b(?:connives?|recruits?|learn)\b/.test(at) && who0 === 'you' && e.n && e.n.kind === 'fixed' && !(f0 && (f0.types || f0.text))) return set('n', { who: 'you', n: e.n.value || 1, kw: true });
  if (!w && /\blearn\b/.test(at) && who0 === 'you') return set('n', { who: 'you', n: 1, kw: true });
  if (!w && /^as an additional cost\b/.test(at)) return set('by', { by: 'cost' });
  if (!w) return unread('(no words)');
  // e3e415 (Minamo's Meddling): "Counter target spell. That spell's controller reveals their hand, then discards each card with the same name as a card spliced onto that spell."
  if (/^that spell's controller reveals their hand, then discards each card with the same name as a card spliced onto that spell$/.test(w) && /^counter target spell\. /.test(at)) return set('all_kind', { who: 'countered', f: { spliced: true } });
  if (/^discard (?:this card|~)(?!\w)/.test(w)) return set('by', { by: 'cost' });

  // a granted ability's quoted text (Assassin Gauntlet: Equipped creature … has "Whenever this creature deals combat damage
  // to a player, draw a card, then discard a card."): the ability belongs to the permanent that has it
  { const qm = /\b(?:ha(?:s|ve)|gains?) "(.+?)"?\.?$/.exec(w); if (qm && /\bdiscard/.test(qm[1])) { w = qm[1].replace(/"$/, '').replace(/\.$/, ''); if (/^[^"]*?:\s/.test(w)) w = w.replace(/^[^"]*?:\s+/, ''); rd.granted = w; } }
  // a die-roll row or an ability word
  w = w.replace(/^\d+(?:—\d+)? \| /, '').replace(MN.HEAD, MN.cut);
  // a trigger head left in the clause ("when this creature enters, each opponent discards a card")
  w = w.replace(/^(?:when|whenever|at the beginning of|at end of)\b[^,]*, (?:if [^,]*, )?/, '');
  // a draw before it in the same sentence (the data holds the draw as its own effect): "draw two cards, then discard a card"
  for (let k = 0; k < 2; k++) {
  w = w.replace(/^\+ (?:\{[^}]+\})+ — /, '').replace(/^if [^,]+, instead /, '').replace(/^(?:if you do|if they do|then|and|instead),? /, '').replace(/^if [^,]+, (?=(?:you )?(?:may )?draw\b|(?:that|target) player reveals\b)/, '');
  w = w.replace(/^(target opponent|target player|that player|each opponent) reveals their hand and (?=discards\b)/, '$1 ');
  // trip3 (Unscrupulous Agent: "target opponent exiles a card from their hand"): a discard of their choice that goes to exile instead
  // (not a discard: no discard event; effects.js discardNow rd.toExile)
  if (/^(target opponent|target player) exiles a card from their hand$/.test(w)) { w = w.replace(/ exiles a card from their hand$/, ' discards a card'); rd.toExile = true; }
  // c5 (Bladecoil Serpent): "for each {B}{B} spent to cast it, each opponent discards a card": a card per pair, the data's amount (e.n;
  // read/amount.js pairSpent)
  if (/^for each \{([wubrg])\}\{\1\} spent to cast it, each opponent discards a card$/.test(w) && e.n && e.n.kind === 'variable') { w = 'each opponent discards a card for each'; rd.pairSpent = true; }
  // T344 (Wheel of Misfortune): "each player who didn't choose the lowest number discards their hand": the players are the
  // repeat's (read/repeat_for_each.js bid_seats: effects.js discardSeats keeps only them), the discard is each one's whole hand
  if (/\bdeterm\w* the highest and lowest numbers\b/.test(at)) w = w.replace(/^each player who didn'?t choose the (?:lowest|highest) number (?=discards\b)/, 'each player ');
  w = w.replace(/\s*\([^)]*\)/g, '');   // a note the data put in brackets ("(the damaged player; not targeted)")
  w = w.replace(/^(?:that|target) player reveals (?:a|one|two|three|four|x|a number of) cards? from their hand and (?=you (?:may )?choose\b)/, '');   // Pulse of the Dross
  w = w.replace(/,? and they discard (that card|those cards)$/, '. that player discards $1');   // Thought-Stalker Warlock
  // T326: "Return target nonland permanent to its owner's hand. Then that player discards a card if you control a Zombie."
  // (Compelling Deterrence): the data's branch holds the condition; "that player" is the returned permanent's owner (the
  // 'controller' form: effects.js discardOp, the target the spell chose)
  { const br = a && Array.isArray(a.effects) ? a.effects.find(x => x && x.op === 'branch' && (x.sub || []).includes(e) && x.condition && x.condition.text) : null;
    const ct = br ? lc(br.condition.text).replace(/\.$/, '') : null;
    if (ct && /^if /.test(ct) && w.endsWith(' ' + ct) && /^return target [a-z ]+ to its owner'?s hand\. then that player discards\b/.test(lc(at))) w = w.slice(0, -(ct.length + 1)).replace(/^(?:then )?that player (?=discards\b)/, 'its controller '); }
  // T326: "When you do, choose a nonland card name, then target player reveals their hand and discards all cards with that name."
  // (Cabal Therapist): the data kept the choice in the discard's words and its subject in the reveal before it
  { const m = /^choose a (nonland )?card name, then discards all cards with that name$/.exec(w);
    if (m && who0 === 'target_player' && /\bchoose a (?:nonland )?card name, then target player reveals their hand and discards all cards with that name\b/.test(lc(at))) return set('all_kind', { who: 'target_player', f: m[1] ? { chosenName: true, nonland: true } : { chosenName: true } }); }
  /* c5c34c (Brain Pry): "Choose a nonland card name. Target player reveals their hand. That player discards a card with that name. If they
     can't, you draw a card.": one card of the name the reveal before it chose (effects.js all_kind onlyOne; none: "if they can't") */
  if (/^that player discards a card with that name$/.test(w) && who0 === 'target_player' && /\bchoose a nonland card name\. target player reveals their hand\. that player discards a card with that name\b/.test(lc(at))) return set('all_kind', { who: 'target_player', f: { chosenName: true, nonland: true }, onlyOne: true });
  /* c5c34c (Mind Extraction): "Target player reveals their hand and discards all cards of each of the sacrificed creature's colors.": every
     card that shares a colour with the creature sacrificed to cast it (effects.js all_kind f.sacColours; a colourless one: none) */
  if (who0 === 'target_player' && /^target player (?:reveals their hand and )?discards all cards of each of the sacrificed creature's colou?rs$/.test(w) && ((def && def.additional) || []).some(ac => /^(?:as an additional cost to cast this spell, )?sacrifice a creature\.?$/i.test(String(ac.text || '').trim()))) return set('all_kind', { who: 'target_player', f: { sacColours: true } });
  w = w.replace(/^(?:that|target) player reveals their hand,? (?:and )?(?=you (?:may )?choose\b)/, '').replace(/ also (?=discards?\b)/, ' ');
  w = w.replace(/^(?:you )?(?:mill \w+ cards?, )?(?:you )?draw (?:a|\w+) cards? and (?=each opponent|target opponent|target player)/, '');
  w = w.replace(/^(target opponent|target player|each opponent|each player|that player|they) (?:loses? \w+ life|sacrifices? [^,]+?)(?:,| and) (?=discards?\b)/, '$1 ');
  w = w.replace(/^(?:you )?(?:may )?(?:gain \w+ life, )?(?:target player |that player |each player |they )?draws? [^,]*?(?:,| and) (?=(?:then )?(?:you |that player |they |target player |each player )?(?:may )?discards?\b)/, '');
  }
  // lead-ins the flow reads
  for (let k = 0; k < 3; k++) w = w.replace(/^(?:if you do|if they do|when you do|then|and|otherwise|if you can'?t|instead),? /, '');
  if (/^if [^,]+, (?:you may )?(?:[a-z' ]+ )?discards?\b/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  // timing
  { const tm = / at the beginning of the next end step$/.exec(w) || null;
    if (tm) { rd.when = 'end'; w = w.slice(0, tm.index); }
    else if (/^at the beginning of the next end step$/.test(cond)) { rd.when = 'end'; rd.condRead = true; } }
  // a third-person verb with no subject continues the sentence's subject, which the data names ("…, then discards a card")
  if (/^(?:may )?discards /.test(w)) {
    const lead = /^(target player|target opponent|each player|each opponent|that player|defending player)\b/.exec(lc(at).replace(/^[^,]*?(?:when|whenever|at)\b[^,]*, /, ''));
    w = (lead ? lead[1] : SUBJ[who0] || (who0 === 'you' ? 'you' : 'that player')) + ' ' + w;
  }
  // a second action the data holds as its own effect ("…, then draws that many cards", "and loses 2 life")
  w = w.replace(/(?:,? (?:and|then)|,) (?:then )?(?:you |they |that player |each opponent who [^,]*? )?(?:draws?|gains?|loses?|create|destroy|returns?|put|puts|it deals|deals|exile|search|scry|mills?|untap|tap|sacrifices?|investigate|shuffle|surveil|amass|proliferate)\b.*$/, '');
  w = w.replace(/\. (?:if (?:you|they) do|then|you|that player)\b.*$/, m => (/discards (?:that card|those cards|it|them)$/.test(m) ? m : ''));
  w = w.replace(/ instead$/, () => { rd.instead = true; return ''; });
  w = w.replace(/, (?:mills?|loses?) [^,]*,?$/, '').replace(/,$/, '').trim();

  // "draw three cards, then discard one of them" (Casting of Bones, Krovikan Sorcerer, Soldevi Sage): one of the cards just drawn
  if (/^(?:you )?discard one of them$/.test(w) && /\bdraws? (?:two|three|four|\w+) cards?,? then discard one of them\b/.test(at)) return set('n', { who: 'you', n: 1, fromDrawn: true });
  // "You choose from it a nonland card with mana value 3 or less and a card with mana value 4 or greater" (Distended Mindbender): one each
  if (/\byou choose from it\b/.test(at)) {
    const DM = /^(?:you )?(?:choose from it )?(?:and )?(?:an?|one) ([a-z ,-]*?) ?card( with mana value \d+ or (?:less|greater))?(?:\.? that player discards those cards)?$/;
    const dm = DM.exec(w) || (f0 && f0.text ? DM.exec(lc(f0.text)) : null);   // (the data's words for the card when the clause is only "that player discards those cards")
    if (dm) { const cf = cardKind(dm[1].trim()); if (cf == null) return unread(w);
      { const mv = / with mana value (\d+) or (less|greater)$/.exec(dm[2] || ''); if (mv) { if (mv[2] === 'less') cf.mvMax = +mv[1]; else cf.mvMin = +mv[1]; } }
      const who = /\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b/.test(at) ? 'target_player' : 'that_player';
      return set('n', { who, n: 1, caster: true, cf: Object.keys(cf).length ? cf : null }); }
  }
  // T326 (Binding Negotiation: "Target opponent reveals their hand. You may choose a nonland card from it. If you do, they discard
  // it."): the data's branch holds the choice ("you may … if you do", read/branch.js may), its discard is the caster's pick
  { const bm = /\btarget (opponent|player) reveals their hand\. you may choose (an?|one) ([a-z -]+?) card from it\. if you do, they discard it\b/.exec(at);
    if (bm && /^(?:if you do, )?they discard it$/.test(w)) { const cf = cardKind(bm[3].trim()); if (cf != null) return set('n', { who: 'target_' + bm[1], n: 1, caster: true, cf: Object.keys(cf).length ? cf : null, may: false }); } }
  // ---- the caster looks at / sees the hand and chooses ("You choose a nonland card from it. That player discards that card.")
  // (twin a5, Stinging Vitriol: "… They discard that card.")
  { const MV = '(?: with mana value (\\d+|x) or (less|greater))?';
    const cmre = new RegExp('^(?:you )?(may )?choose (up to )?(an|a|one|two|three|\\d+|x) ?([a-z ,-]*?) ?cards?' + MV + ' from (?:it|their hand)' + MV + '(?: for each [^.]+)?(?:\\.|,)? (?:if you do, |and |then )?(?:(?:that|the) player discards|they discard) (?:that card|those cards|it|them)$|^(?:you )?(may )?choose (up to )?(an|a|one|two|three|\\d+|x) ?([a-z ,-]*?) ?cards?' + MV + ' from (?:it|their hand)' + MV + '(?:,? and they discard that card)?$');
    let cm = cmre.exec(w);
    if (cm && cm[10]) cm = [cm[0], cm[10], cm[11], cm[12], cm[13], cm[14], cm[15], cm[16], cm[17]];
    if (cm) { const mvN = cm[5] || cm[7], mvW = cm[6] || cm[8]; cm = [cm[0], cm[1], cm[2], cm[3], cm[4], mvN, mvW]; }
    if (cm) {
      // c5c34c (Last Rites): "you choose a nonland card from it for each card discarded this way": as many as the discard before it
      // took (the data's amount, ctx.discarded)
      const perDisc = / for each card discarded this way\b/.test(w) && e.n && e.n.kind === 'variable' && /^for each card discarded this way$/i.test(String(e.n.formula || '').trim()) && (cm[3] === 'a' || cm[3] === 'an');
      if (/ for each /.test(w) && !perDisc) return unread(w);
      const k = cm[3] === 'x' || perDisc ? null : num(cm[3]);
      const cf = cardKind((cm[4] || '').trim());
      if (cf == null) return unread(w);
      if (cm[5]) { const lim = cm[5] === 'x' ? 'x' : +cm[5]; if (cm[6] === 'less') cf.mvMax = lim; else cf.mvMin = lim; }
      let who = who0 === 'each_opponent' ? 'each_opponent' : who0 === 'target_opponent' ? 'target_opponent' : who0 === 'target_player' ? 'target_player' : 'that_player';
      // "that player" after "target player/opponent reveals their hand": the player that reveal chose (announce's tpFollow)
      if (/\btarget opponent reveals\b/.test(at)) who = 'target_opponent'; else if (/\btarget player reveals\b/.test(at)) who = 'target_player';
      else if (/\beach opponent reveals\b/.test(at)) who = 'each_opponent';
      else if (/\bchoose target opponent\b/.test(at)) who = 'target_opponent';   // Thought-Stalker Warlock
      if (k == null && !(e.n && e.n.kind !== 'fixed')) return unread(w);
      return set('n', { who, n: k, caster: true, cf: Object.keys(cf).length ? cf : null, may: !!cm[1], upTo: !!cm[2] });
    } }
  { const om = /^(?:you )?(may )?choose (one|two|three|a card) of (?:them|those cards)\.? (?:that|the) player discards (?:that card|those cards|it|them)$/.exec(w);
    if (om) {
      const rv = /\breveals (a|one|two|three|four|x|a number of) cards? from their hand\b/.exec(at);
      if (!rv) return unread(w);
      const who = /\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b/.test(at) ? 'target_player' : /\beach opponent reveals\b/.test(at) ? 'each_opponent' : 'that_player';
      return set('n', { who, n: num(om[2] === 'a card' ? 'a' : om[2]), caster: true, may: !!om[1], revealN: rv[1] === 'a number of' || rv[1] === 'x' ? null : num(rv[1]) });
    } }
  // e3e415 (Talara's Bane): "Target opponent reveals their hand. You choose a green or white creature card from it. You gain life equal
  // to that creature card's toughness, then that player discards that card.": the choice, the life (rd.gainTough; the data's gain_life
  // is this part's: rdBy) and the discard, as one (effects.js discard caster)
  { const tb = /^you gain life equal to that creature card'?s toughness, then (?:that|the) player discards that card$/.test(w) && /\byou choose an? ([a-z ,-]+?) card from it\b/.exec(at);
    if (tb) { const cf = cardKind(tb[1]); if (cf == null) return unread(w);
      for (const x of (a && a.effects) || []) if (x && x !== e && x.op === 'gain_life' && /^(?:equal to )?that creature card'?s toughness$/i.test(String((x.n && x.n.formula) || (x.amount && x.amount.formula) || '').trim())) Object.defineProperty(x, 'rdBy', { value: 'discard', configurable: true, writable: true, enumerable: false });
      return set('n', { who: /\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b/.test(at) ? 'target_player' : 'that_player', n: 1, caster: true, cf: Object.keys(cf).length ? cf : null, gainTough: true }); } }
  // "that player discards that card" alone (the choosing was its own clause the data split off)
  if (/^(?:that|the) player discards (?:that card|those cards)$/.test(w)) {
    const pv = /\b(?:you )?(may )?choose (up to )?(an|a|one|two|three|\d+|x) ?([a-z ,-]*?) ?cards?( of that colou?r)?(?: with mana value (\d+) or less)? from (?:it|their hand)\b/.exec(at);
    // T163: "Choose a color. … you choose a card of that color from it" (Addle): the colour chosen as it resolves (effects.js discardNow)
    if (pv && pv[5] && !/\bchoose a colou?r\b/.test(at)) return unread(w);
    const chC = !!(pv && pv[5]); if (pv) pv.splice(5, 1);
    // "that player reveals X cards from their hand and you choose one of them. That player discards that card." (Hollow Specter)
    { const hv = /\breveals (x|a|one|two|three|a number of) cards? from their hand and you choose one of them\b/.exec(at);
      if (!pv && hv) return set('n', { who: /\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b/.test(at) ? 'target_player' : 'that_player', n: 1, caster: true, revealN: hv[1] === 'x' || hv[1] === 'a number of' ? null : num(hv[1]) }); }
    if (!pv) return unread(w);
    if (pv[3] === 'x') { const cfx = cardKind(pv[4] || ''); if (cfx == null) return unread(w);   // "choose X cards from it" (Abandon Hope): the data's X
      return set('n', { who: /\blook at target opponent'?s hand\b|\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b|\blook at target player'?s hand\b/.test(at) ? 'target_player' : 'that_player', n: null, caster: true, cf: Object.keys(cfx).length ? cfx : null }); }
    const cf = cardKind(pv[4] || ''); if (cf == null) return unread(w);
    if (pv[5]) cf.mvMax = +pv[5];
    if (chC) cf.chosenColour = true;
    const who = /\btarget opponent reveals\b/.test(at) ? 'target_opponent' : /\btarget player reveals\b/.test(at) ? 'target_player' : /\beach opponent reveals\b/.test(at) ? 'each_opponent' : 'that_player';
    return set('n', { who, n: num(pv[3]), caster: true, cf: Object.keys(cf).length ? cf : null, may: !!pv[1], upTo: !!pv[2] });
  }

  // Rakdos Augermage: "Reveal your hand and discard a card of target opponent's choice. Then that player reveals their hand and
  // discards a card of your choice." (byOpp: the targeted opponent picks from your hand; the second is the caster form)
  if (/^(?:you )?(?:reveal your hand and )?discard a card of target opponent'?s choice$/.test(w)) return set('n', { who: 'you', n: 1, caster: true, byOpp: true });
  if (/^(?:that player |target opponent )?(?:reveals their hand and )?discards a card of your choice$/.test(w)) return set('n', { who: who0 === 'target_player' ? 'target_player' : 'target_opponent', n: 1, caster: true });
  // Messenger Jays: "For each card drawn this way, discard a card" (as many as the draw before it drew)
  if (/^for each card drawn this way,? discard a card$/.test(w)) return set('n', { who: 'you', n: null, nFrom: 'drawn' });
  // Pox: "… then discards a third of the cards in their hand … Round up each time."
  if ((/\bdiscards? a third of the cards in their hand$/.test(w) || (/^each player loses a third of their life, then discards a third of the cards in their hand, then sacrifices a third of the creatures they control of their choice, then sacrifices a third of the lands they control of their choice\. round up each time\.?$/.test(String(at || '').trim()) && /^a third of the cards in their hand$/.test(lc((e.n && e.n.formula) || '')))) && /\bround up each time\b/.test(at)) return set('n', { who: who0 === 'each_player' ? 'each_player' : 'that_player', n: null, third: 'up' });
  // the Balance family: "Each player discards cards the same way" (Balancing Act), "Players discard cards and sacrifice
  // creatures the same way" (Magus of the Balance), "Players sacrifice creatures and discard cards the same way" (Restore
  // Balance): each player keeps as many cards as the player with the fewest in hand and discards the rest (keep 'fewest')
  if (/^(?:each player discards cards|players discard cards(?: and sacrifice creatures)?|players sacrifice creatures and discard cards) the same way$/.test(w) || (/^players discard cards$/.test(w) && /\bdiscard cards and sacrifice creatures the same way\b/.test(at))) return set('rest', { who: 'each_player', keep: 'fewest' });
  // ---- "… chooses N cards in their hand and discards the rest" (Monomania, Breakthrough)
  { const rm = /^(?:(target player|that player|you) )?chooses? (an|a|one|two|three|four|five|x|\d+) cards? in (?:their|your) hand,? and discards? the rest$/.exec(w)
      || (/^(?:then )?discards? the rest$/.test(w) && /\bchooses? (an|a|one|two|three|four|five|x|\d+) cards? in (?:their|your) hand\b/.exec(at));
    if (rm) {
      const kw = rm[2] || rm[1];
      const keep = kw === 'x' ? 'x' : num(kw);
      if (keep == null) return unread(w);
      const who = /^target player\b/.test(w) || who0 === 'target_player' ? 'target_player' : who0 === 'target_opponent' ? 'target_opponent' : 'you';
      return set('rest', { who, keep });
    } }

  // "Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card" (Torment
  // of Hailfire, Nicol Bolas the Deceiver): the data made the discard an option of its own; this effect is that discard, as
  // read/sacrifice_forced.js reads the sacrifice (`punisher`; which option happens is the punished player's choice: a punisher part)
  { const SW = { each_opponent: 'each opponent', target_opponent: 'target opponent', each_player: 'each player', target_player: 'target player' };
    const pm = SW[who0] && !e.text && /^(?:each opponent|target opponent|each player|target player)\b[^,]*? unless (?:that player|they) [a-z ,']*?\bor discards? (a|an|one|two|three) cards?$/.exec(w);
    if (pm) { w = SW[who0] + ' discards ' + pm[1] + (pm[1] === 'a' || pm[1] === 'an' || pm[1] === 'one' ? ' card' : ' cards'); rd.punisher = true; } }
  // c5c34c (Wand of Ith): "the player discards it unless they pay life equal to its mana value": the card the reveal before it showed
  // (form 'it'), the life its mana value (effects.js discard unless.lifeMv; 0 life may be paid, 119.4)
  { const lm = /^(?:the|that) player discards it unless (?:they|that player) pays? life equal to its mana value$/.exec(w); if (lm) { rd.unless = { lifeMv: true }; w = 'that player discards it'; } }
  // c5c34c (Skullscorch): "target player discards two cards at random unless that player has ~ deal 4 damage to them": the
  // discarding player may take the damage from the source instead (effects.js discard unless.dmg); the damage the data files
  // beside it ("if that player chooses to have ~ deal damage to them instead of discarding") is this reading's
  { const nm = def ? lc(String(def.name).split(' // ')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '~', who = '(?:~|this creature|' + nm + ')';
    const re = new RegExp('unless (?:they|that player) (?:has|have) ' + who + ' deal (\\d+) damage to them$');
    const dw = new RegExp(' ' + re.source).exec(w), dc = cond && new RegExp('^' + re.source).exec(cond);
    if (dw || dc) { if (dw) w = w.slice(0, dw.index); rd.unless = { dmg: +(dw || dc)[1] }; if (dc) rd.condRead = true;
      const sib = x => x && x !== e && x.op === 'damage' && x.condition && new RegExp('^if that player chooses to have ' + who + ' deal damage to them instead of discarding$').test(lc(x.condition.text || ''));
      for (const x of [].concat(e.sub || [], ((a && a.effects) || []).filter(sib))) if (x && x.op === 'damage') Object.defineProperty(x, 'rdBy', { value: 'discard', configurable: true, writable: true, enumerable: false }); } }
  // ---- "unless …" (the discarding player decides)
  // (e3e415 Tainted Specter: "unless they put a card from their hand on top of their library": unless.top, effects.js discardOp)
  { const um = / unless (?:they|you|that player) (?:discards? (an|a|one) ([a-z ,-]+?) card|pays? (\d+) life|pays? ((?:\{[^}]+\})+)|(puts? a card from their hand on top of their library))$/.exec(w)
      || (cond && /^unless (?:they|you|that player) (?:discards? (an|a|one) ([a-z ,-]+?) card|pays? (\d+) life|pays? ((?:\{[^}]+\})+)|(puts? a card from their hand on top of their library))$/.exec(cond));
    if (um) {
      if (um[2] != null) { const f = cardKind(um[2]); if (f == null) return unread(w); rd.unless = { discard: { n: num(um[1]) || 1, f } }; }
      else if (um[5]) rd.unless = { top: true };
      else if (um[3]) rd.unless = { life: +um[3] };
      else rd.unless = { mana: um[4].toUpperCase() };
      if (um.input === cond) rd.condRead = true; else w = w.slice(0, um.index);
      if (cond && /^unless /.test(cond)) rd.condRead = true;   // the same words filed as the data's condition too: read here
    } else if (/^unless /.test(cond)) w = w.replace(/ unless .*$/, '');
    else if (/^if /.test(cond) && w.endsWith(' ' + cond.replace(/\.$/, ''))) w = w.slice(0, w.length - cond.replace(/\.$/, '').length - 1);   // c5 (Triumph of Cruelty): "… discards a card if you control the creature with the greatest power …": the data's condition, runList's gate checks it   // "unless there are seven or more cards in your graveyard": a condition of the game, the data's own: runList's condition gate checks it (or records the gap)
    else if (/ unless /.test(w)) {
      // Shoreline Looter: "Then discard a card unless there are seven or more cards in your graveyard" filed as a branch holding
      // the discard: the branch checks it
      const pb = PARENT.get(e), pc = pb && pb.condition ? lc(pb.condition.text).replace(/\.$/, '') : '';
      if (/^unless /.test(pc) && w.endsWith(' ' + pc)) w = w.slice(0, w.length - pc.length - 1);
      else return unread(w);
    }
  }

  // T101: "you may pay {1} and discard a card. If you do, …" (Conspiracy Theorist, Wolf of Devil's Breach, Banon): one optional
  // action, the mana and the discard together; the may-branch asks once (effects.js runList), and neither is done unless both can be
  { const pm = /^you may pay ((?:\{[0-9wubrgc]\})+) and (discard (?:a|one|two) cards?)$/.exec(w); if (pm) {
      // (only as the first step of the branch the words open: Wolf of Devil's Breach's flat list has no "if you do" gate for what follows)
      const br = a && (a.effects || []).find(b => b && b.op === 'branch' && Array.isArray(b.sub) && b.sub[0] === e && b.sub.length >= 2 && b.condition && /^you may pay /i.test(String(b.condition.text || '')));
      // e3e415 (Wolf of Devil's Breach): a flat list, the step after it gated "if you do": this step asks its own "may" (effects.js payFlat)
      const es = a && Array.isArray(a.effects) ? a.effects : [], nx = es[es.indexOf(e) + 1];
      const flat = !br && es.indexOf(e) >= 0 && nx && nx.condition && /^if you do$/i.test(String(nx.condition.text || '').trim());
      if (!br && !flat) return unread(w);
      if (flat) rd.payFlat = true;
      rd.payFirst = pm[1].toUpperCase(); w = 'you ' + pm[2]; } }
  // T326 (Blim, Comedic Genius): "then each player loses life and discards cards equal to …": the life is the ability's lose_life
  // (the same amount); the discard is the rest
  { const lm = /^(?:then )?each player loses life and (discards cards equal to .+)$/.exec(w);
    if (lm && a && listOf(a.effects || [], []).some(x => x && x !== e && x.op === 'lose_life')) w = 'each player ' + lm[1]; }
  // ---- who
  let who = null, rest = null;
  // T219: "Choose target player. They may discard up to X cards." (Mishra's Command): that target player, up to X (the spell's X),
  // they choose how many (none allowed)
  if (/^choose target player\. they may discard up to x cards$/.test(w)) return set('n', { who: 'target_player', n: null, upTo: true, may: true, nX: true });
  // "you and those players each draw a card, then discard a card at random" (Zurzoth): the data files the discard twice, the second
  // for its other players (who0 not you): those players are the ones the attack was aimed at (effects.js discardSeats 'those')
  if (/^discard /.test(w) && who0 && who0 !== 'you' && /\byou and those players each [^.]*?\bthen discard\b/.test(at)) { who = 'those'; rest = w.slice(8).trim(); }
  if (!who) for (const [re, k] of WHO) { const m = re.exec(w); if (m) { who = k; rd.may = !!m[1]; rest = w.slice(m[0].length).trim(); break; } }
  if (!who) {
    // "you may have target player discard a card" (Brutal Nightstalker, Hag Hedge-Mage)
    const hm = /^you may have (target player|target opponent|that player) discard (.+)$/.exec(w);
    if (hm) { who = hm[1].replace(' ', '_'); rd.may = true; rd.mayCaster = true; rest = hm[2]; }
  }
  if (!who && /^those players each discard /.test(w) && /\beach opponent\b/.test(at)) { who = 'each_opponent'; rest = w.replace(/^those players each discard /, ''); }
  if (!who) return unread(w);
  if (who === 'target_players') rd.count = { any: true, opps: /^any number of target opponents\b/.test(w) };
  // the data names the player "that player" means for a trigger about each player (Necrogen Mists: "At the beginning of each
  // player's upkeep, that player discards a card"; Bottomless Pit) — that player, never every player
  if (who === 'couldnt' && !/\bwho can'?t\b/.test(at)) return unread(w);
  if (who === 'couldnt' && /^each (?:player|opponent) who can'?t$/.test(cond)) rd.condRead = true;   // the sacrifice before it says who (ctx.couldntWho)

  // ---- what
  rest = rest.replace(/^(?:of )?/, '').replace(/\.$/, '').trim();
  let m;
  if (/^their hands$/.test(rest) && who === 'target_players') return set('hand', { who });   // T219: "any number of target opponents each discard their hands" (Wheel and Deal)
  if (/^(?:their|your|his or her) hand$|^all (?:the )?cards (?:in|from) (?:their|your) hand$|^all cards in (?:their|your) hand$/.test(rest)) return set('hand', { who });
  if ((m = /^half (?:the )?cards in (?:their|your) hand(?:, rounded (up|down))?$/.exec(rest))) return set('n', { who, n: null, half: m[1] || (/\bround (up|down) each time\b/.exec(at || '') || [])[1] || 'down' });
  // T163: "Choose a color. … discards all cards of that color" (Persecute, Crosis), "Choose a nonland card name. … discards all
  // cards with that name" (Cabal Therapy): chosen as it resolves (effects.js discardNow), only when the ability says what is chosen
  // c5 (Tsabo's Decree): "Choose a creature type. Target player reveals their hand and discards all creature cards of that type.": the
  // type the choose step before it named (ctx.chosenType; effects.js discardNow chosenF)
  if (/^all creature cards of that type$/.test(rest) && /\bchoose a creature type\b/.test(at)) return set('all_kind', { who, f: { types: ['creature'], chosenType: true } });
  if ((m = /^all cards (of that colou?r|with that name)$/.exec(rest))) {
    if (/colou?r$/.test(m[1])) { if (!/\bchoose a colou?r\b/.test(at)) return unread(w); return set('all_kind', { who, f: { chosenColour: true } }); }
    const nm = /\bchoose a (nonland )?card name\b/.exec(at); if (!nm) return unread(w);
    return set('all_kind', { who, f: nm[1] ? { chosenName: true, nonland: true } : { chosenName: true } });
  }
  // T326: "Whenever you cast a Spirit or Arcane spell, target player reveals their hand and discards all cards with that spell's
  // mana value" (Infernal Kirin): the cast spell's mana value as it resolves (effects.js discardNow, filter.js quantity)
  // T326 (Void): "Choose a number. … discards all nonland cards with mana value equal to the number": the number the choose step named
  { const vm = /^all ([a-z]+ )?cards with mana value equal to (?:the|that|the chosen) number$/.exec(rest);
    if (vm && /^choose a number\. /.test(at)) { const f = vm[1] ? cardKind(vm[1].trim()) : {}; if (f == null) return unread(w); return set('all_kind', { who, f: Object.assign({}, f, { chosenMv: true }) }); } }
  if (/^all cards with that spell'?s mana value$/.test(rest) && a && a.trigger && a.trigger.event === 'cast_spell') return set('all_kind', { who, f: { evtMv: true } });
  // e3e415 (Hint of Insanity): "discards all nonland cards with the same name as another card in their hand": rd.dupName (effects.js discardNow)
  if ((m = /^all ([a-z ,-]+?) cards with the same name as another card in their hand$/.exec(rest))) { const f = cardKind(m[1]); if (f == null) return unread(w); return set('all_kind', { who, f, dupName: true }); }
  if ((m = /^all ([a-z ,-]+?) cards?(?: in (?:their|your) hand)?$/.exec(rest))) {
    const f = cardKind(m[1]); if (f == null || !Object.keys(f).length) return unread(w);
    return set('all_kind', { who, f });
  }
  if (/^(?:it|that card)$/.test(rest)) return set('it', { who });
  // T219: "you may discard one or more land cards. When you do, …" (Loamcrafter Faun): any number, none meaning you did not
  if ((m = /^one or more ([a-z ,-]*?) ?cards$/.exec(rest)) && who === 'you' && rd.may) { const f = m[1] ? cardKind(m[1]) : {}; if (f == null) return unread(w); return set('n', { who, n: null, any: true, anyNumber: true, f: Object.keys(f).length ? f : null }); }   // (anyNumber: the data's amount 'one or more' is this choice, not a count)
  if (/^any number of cards at random$/.test(rest) && who === 'you') return set('n', { who, n: null, any: true, random: true });   // trip3 (Rites of Initiation): how many is chosen, which ones are random (pilot.js chooseRandomDiscardN)
  if ((m = /^any number of ([a-z ,-]*?) ?cards?$/.exec(rest))) { const f = m[1] ? cardKind(m[1]) : {}; if (f == null) return unread(w); return set('n', { who, n: null, any: true, f: Object.keys(f).length ? f : null }); }
  if ((m = new RegExp('^(up to )?(' + NUMW + ') ([a-z ,-]*?) ?cards?( at random)?$').exec(rest))) {
    const nWord = m[2];
    let n = nWord === 'x' || nWord === 'that many' ? null : num(nWord);
    if (n == null && !(e.n && (e.n.kind !== 'fixed' || e.n.value != null))) return unread(w);
    if (n == null && e.n && e.n.kind === 'fixed') n = e.n.value;
    const f = m[3] ? cardKind(m[3]) : {};
    if (f == null) return unread(w);
    return set('n', { who, n, upTo: !!m[1], random: !!m[4], f: Object.keys(f).length ? f : null });
  }
  // "discards a card at random" split from its count by the data ("at random" alone, the count in e.n: Mind Twist)
  if (/^(?:a card )?at random$/.test(rest) || (/^at random$/.test(w))) return set('n', { who, n: null, random: true });
  // "cards equal to …" / "a card for each …" / "a number of cards equal to …": the data's amount
  if (/^(?:cards equal to|a number of cards equal to|that many cards|a card for each|x cards, where x is|cards? equal to)\b/.test(rest) && e.n && e.n.kind !== 'fixed') return set('n', { who, n: null });
  if ((m = /^(a|an|one|two|three) cards? for each\b/.exec(rest)) && e.n && e.n.kind !== 'fixed') return set('n', { who, n: null });
  // T326 day B (Capital Punishment): "discards a card for each taxes vote" inside the repeat over those votes (read/repeat_for_each.js
  // count): one card each time
  if (/^a card for each [a-z][a-z' -]*? vote$/.test(rest) && e.n && e.n.kind === 'fixed' && e.n.value === 1 && a && /\bvotes for\b/i.test(String(a.text || ''))) return set('n', { who, n: 1 });
  return unread(w);
}
const own0 = e => lc(e.text);

function walkAbility(a, def) {
  const list = listOf(a.effects, []);
  const ds = list.filter(e => e.op === 'discard');
  if (!ds.length) return;
  const at = lc(a.text);
  // "Each opponent discards two cards unless they discard a nonland card" (Bandit's Talent) filed as two modes: not modes; the
  // first is the discard, the second is what they may discard instead (effects.js rdOnly)
  for (const e of list) {
    if (e.op !== 'modal' || !e.modes || !e.modes.options || e.modes.options.length !== 2) continue;
    const [o0, o1] = e.modes.options.map(o => [].concat(o));
    if (o0.length === 1 && o1.length === 1 && o0[0].op === 'discard' && o1[0].op === 'discard' && / discards? (?:a|an|one|two|three) cards? unless (?:they|you) discard an? [a-z, -]+ card\b/.test(at)) {
      e.rdOnly = 0; o1[0].rdBy = 'unless';
      const um = / discards? (a|an|one|two|three) cards? unless (they|you) discard (a|an) ([a-z, -]+?) card\b/.exec(at);
      const subj = um && um[2] === 'you' ? 'you' : SUBJ[(o0[0].target && o0[0].target.who)] || 'each opponent';
      o0[0].text = o0[0].text || (um ? subj + (subj === 'you' ? ' discard ' : ' discards ') + um[1] + ' cards unless ' + um[2] + ' discard ' + um[3] + ' ' + um[4] + ' card' : '');
    }
  }
  // e2 (The Long Reach of Night): "Each opponent sacrifices a creature of their choice unless they discard a card" filed as two modes:
  // not modes; the sacrifice reads both (read/sacrifice_forced.js 'sac_unless_discard'), this discard is its words
  for (const e of list) {
    if (e.op !== 'modal' || !e.modes || !e.modes.options || e.modes.options.length !== 2) continue;
    const [o0, o1] = e.modes.options.map(o => [].concat(o));
    if (o0.length === 1 && o1.length === 1 && o0[0].op === 'sacrifice_forced' && o1[0].op === 'discard' && /^unless they discard a card\.?$/.test(lc(o1[0].text).trim()) && /(?:^|— )each opponent sacrifices an? [a-z ]+ of their choice unless they discard a card\.?$/.test(at.trim())) {
      e.rdOnly = 0; o1[0].rdBy = 'unless'; o1[0].rd = { key: keyOf(o1[0], a), form: 'by', by: 'unless', words: lc(e.text) };
    }
  }
  // "That player loses 5 life unless they discard a card" (Painful Quandary) filed as two modes: the loss reads its own "unless"
  // (read/lose_life.js unlessDiscard: Game#oppDiscardsInstead); not modes, and this discard does nothing of its own
  for (const e of list) {
    if (e.op !== 'modal' || !e.modes || !e.modes.options || e.modes.options.length !== 2) continue;
    const [o0, o1] = e.modes.options.map(o => [].concat(o));
    if (o0.length === 1 && o1.length === 1 && o0[0].op === 'lose_life' && o0[0].rd && o0[0].rd.unlessDiscard && o1[0].op === 'discard') {
      e.rdOnly = 0; o1[0].rdBy = 'unless'; o1[0].rd = { key: keyOf(o1[0], a), form: 'by', by: 'unless', words: lc(e.text) };
    }
  }
  const cl = clausesOf(a.text), used = new Set();
  for (const e of ds) { const own = lc(e.text).replace(/\.$/, ''); if (!own || !/\bdiscard/.test(own)) continue; const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 16))); if (i >= 0) used.add(i); }
  let k = 0;
  for (let j = 0; j < ds.length; j++) {
    const e = ds[j];
    let c = null;
    if (!/\bdiscard/.test(lc(e.text))) { while (k < cl.length && used.has(k)) k++; if (k < cl.length) { used.add(k); c = cl[k++]; } else if (cl.length) c = cl[cl.length - 1]; }   // (a second copy of the same mode: "If it was kicked, choose both instead")
    // T326 (Does Machines: "When this Class enters, mill two cards, draw two cards, then discard two cards."): a wordless discard
    // after your own mill / draw steps of the same sentence is its last clause
    { const tm = c && /, (?:mill|draw) [a-z0-9 ]+ cards?(?:, (?:mill|draw) [a-z0-9 ]+ cards?)*,? (?:and |then )(discard (?:a|an|one|two|three|four|x|\d+) cards?)\.?$/.exec(c);
      if (tm && !e.text && list.slice(0, list.indexOf(e)).some(x => x && (x.op === 'mill' || x.op === 'draw'))) c = tm[1]; }
    // Masticore: "sacrifice this creature unless you discard a card" filed as a "may discard" AND a branch "unless you discard a
    // card": the branch's unless pays it (runList); this one does nothing of its own
    const nx = list[list.indexOf(e) + 1];
    if (nx && nx.condition && /^unless you discard\b/i.test(String(nx.condition.text || '').trim()) && /\bunless you discard\b/.test(at) && !/\bdiscard/.test(lc(e.text).replace(/^you may discard a card to keep\b.*/, ''))) { e.rd = { key: keyOf(e, a), form: 'by', by: 'unless', words: lc(e.text) }; continue; }
    read(e, a, def, c);
  }
}

function parse(def) {
  def.rdDisc = undefined; oppDiscardOf(def);
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}

// "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield [with two +1/+1
// counters on it] instead of putting it into your graveyard" (Wilt-Leaf Liege, Obstinate Baloth, Loxodon Smiter, Dodecapod,
// Nullhide Ferox): read once from the card's own lines (def.rdDisc); Game#discard applies it. null when the card has none.
const OPP_DISCARD = /^if a spell or ability an opponent controls causes you to discard (?:this card|~|[a-z ,'-]+?), put it onto the battlefield( with (a|one|two|three) \+1\/\+1 counters? on it)? instead of putting it into your graveyard\.?$/;
function oppDiscardLine(text) { const m = OPP_DISCARD.exec(lc(text)); return m ? { toBf: true, counters: m[1] ? { '+1/+1': num(m[2]) } : null } : null; }
// e2 (Library of Leng): "If an effect causes you to discard a card, discard it, but you may put it on top of your library instead
// of into your graveyard": a discard an effect makes (not a cost, not the cleanup's, 514.1) may go on top of the library; the card
// is still discarded (its "whenever you discard" triggers see it). Game#discard (opts.effect) asks lengOf of each permanent.
const LENG = /^if an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard\.?$/;
// e2 (Nephalia Academy): "If a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it
// on top of your library instead of putting it anywhere else": that discard does not happen (614.1a); Game#discard asks nephOf.
const NEPH = /^if a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else\.?$/;
function nephOf(def) {
  if (!def) return false;
  if (def.rdNeph !== undefined) return def.rdNeph;
  const out = (def.replacements || []).some(r => NEPH.test(lc(String((r.a && r.a.text) || '')).trim()));
  try { def.rdNeph = out; } catch (_) { /* frozen */ }
  return out;
}
function lengOf(def) {
  if (!def) return false;
  if (def.rdLeng !== undefined) return def.rdLeng;
  const out = (def.replacements || []).some(r => LENG.test(lc(String((r.a && r.a.text) || '')).trim()));
  try { def.rdLeng = out; } catch (_) { /* frozen */ }
  return out;
}
function oppDiscardOf(def) {
  if (!def) return null;
  if (def.rdDisc !== undefined) return def.rdDisc;
  let out = null;
  for (const line of String(def.faceText || def.text || '').replace(/\([^)]*\)/g, '').split('\n')) { const r = oppDiscardLine(line.trim()); if (r) out = r; }
  for (const r of def.replacements || []) { const x = oppDiscardLine(String((r.a && r.a.text) || '').trim()); if (x) out = x; }
  try { def.rdDisc = out; } catch (_) { /* a frozen def: read again next time */ }
  return out;
}

/** At run time, an effect parse never saw (an ability a copy grants: Copycrook's "it connives"): read its whole ability as
 *  parse would, then this effect's reading. */
function readIn(e, a, def) {
  if (a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) { try { walkAbility(a, def); } catch (err) { /* read alone below */ } }
  return e.rd && e.rd.form ? e.rd : read(e, a, def);
}

// "that attacking player [may discard a card. If the player does, they draw a card]" (Curse of Chaos): the player whose
// creatures attack, not the enchanted player (effects.js thatSeat, rd.thatIs 'attacker')
function markAttacker(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) {
    const a = r && (r.a || r);
    if (!a || !/\bthat attacking player\b/i.test(String(a.text || ''))) continue;
    const walk = es => { for (const e of [].concat(es || [])) { if (!e || typeof e !== 'object') continue; if (e.op === 'discard' && e.rd && ['that_player', 'that'].includes(e.rd.who)) e.rd.thatIs = 'attacker'; walk(e.sub); walk(e.then); walk(e.else); } };
    walk(a.effects);
  }
}
const parse0 = parse;
module.exports = { readIn,  parse: def => { const r = parse0(def); markAttacker(def); return r; }, read, clausesOf, cardKind, fits, oppDiscardOf, oppDiscardLine, lengOf, LENG, nephOf, NEPH };
