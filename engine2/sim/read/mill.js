'use strict';
// Reader for the part mill (P46, 10 Dec): every wording decision about an effect the card data files as op `mill` is made
// here, once, when the card is loaded. The handler (effects.js OPS.mill) reads only the fields under `e.rd`:
//
//   form   'mill'      a player mills (701.17a: puts the top N cards of their library into their graveyard; fewer if the
//                      library has fewer, 701.17b). `who` (read/draw.js's vocabulary: 'you' | 'target_player' |
//                      'target_opponent' | 'each_player' | 'each_opponent' | 'that' | 'controller' | 'owner'), `n` 'data'
//                      (the data's amount, filter.js quantity; P35 marks what it cannot work out) or `half` 'up' | 'down'
//                      (half their library), `may` (the milling player decides: "you may mill two cards")
//          'until'     "<who> reveals cards from the top of their library until they reveal a land card, then puts those
//                      cards into their graveyard" (Balustrade Spy, Consuming Aberration): the revealed cards (ctx.revealed,
//                      when the reveal beside it ran) or, when the reveal is the mill's own (read/reveal.js 'by'), those
//                      cards turned over here; `until` 'land'
//          'looked'    the cards an earlier look / reveal of this ability left in the library go to the graveyard:
//                      `which` 'rest' ("put the rest into your graveyard", "and the other into your graveyard", "all other
//                      cards revealed this way") | 'it' ("you may put it / that card into your graveyard": the one card
//                      looked at) | 'pick' (`n` of them, chosen by the looker: "put one of them into your graveyard"),
//                      `may`
//          'exiled'    "put them into their owner's graveyard" about the cards exiled with this permanent (Valakut
//                      Exploration): every card it exiled, wherever, into its owner's graveyard
//          'replace'   a replacement of opponents' mills: `mult` 2 ("they mill twice that many cards instead") or `plus` N
//                      ("that many cards plus four instead"); parse() puts it on def.rdMillRep, Game#mill applies it
//          'unread'    not understood: the handler records a gap and does nothing
//   unread  the words, when not understood
//   key, words   what it was read from

const { lc, num, listOf, assign } = require('./clauses');
const VERB = /\bmills?\b|\bgraveyards?\b/;

// "<subject> mill(s)": the player, in read/draw.js's vocabulary
const SUBJ = [
  [/^(?:you)?$/, 'you'], [/^he|she$/, 'you'], [/^target player$/, 'target_player'], [/^target opponent$/, 'target_opponent'],
  [/^each player$/, 'each_player'], [/^each opponent$/, 'each_opponent'],
  [/^(?:that player|they|that opponent|defending player|enchanted player|the chosen player)$/, 'that'],
  [/^(?:its controller|that (?:creature|spell|permanent|source)'s controller|enchanted creature's controller)$/, 'controller'],
  [/^its owner$/, 'owner'],
];
const AMOUNT = /^(?:a card|(?:\w+|x) cards|that many cards|twice that many cards|twice x cards|\w+ times x cards|cards equal to .+|a card for each .+|(?:\w+|x) cards for each .+|half (?:their|your|his or her) library, rounded (up|down))(?:, where x is .+)?$/;

/** Is `e` inside a branch of the ability (its "if …," is the branch's condition, read by read/branch.js)? */
function underBranch(a, e) {
  const walk = (effs, inB) => { for (const x of [].concat(effs || [])) { if (!x || typeof x !== 'object') continue; if (x === e) return inB; const b = x.op === 'branch' || !!x.condition; for (const k of ['sub', 'then', 'else']) { const r = walk(x[k], inB || b); if (r != null) return r; } if (x.modes && x.modes.options) for (const o of x.modes.options) { const r = walk(o, inB); if (r != null) return r; } } return null; };
  return !!walk(a && a.effects, false);
}

/**
 * The one clause of a sentence that does this part's action: "mill two cards, then you may return …" -> "mill two cards";
 * "target player loses x life and mills x cards" -> "target player mills x cards" (the subject carried over). Strips the glue
 * a branch or a die result leaves ("if you do,", "otherwise,", "10—19 |"), when the effect is in fact under a branch / table.
 * null when there is not exactly one such clause.
 */
function clauseOf(w, verb, e, a) {
  let s = w.replace(/\s+/g, ' ').trim().replace(/^\d+(?:[—–-]\d+|\+)? \| /, '');
  const br = e && (e.condition || underBranch(a, e));
  for (let i = 0; i < 3; i++) s = s.replace(/^(?:then|and)\s+/, '').replace(/^(?:otherwise|if [^,]+|then if [^,]+), /, m => (br ? '' : m));
  // a granted ability in quotes ("creatures you control have \"{t}: target player mills x cards …\"", Phenax): the effect is
  // the granted ability's own; its words are the quoted ability's, after its cost
  { const q = /"(?:[^"]*?: )?([^"]+?)\.?"\.?$/.exec(s); if (q && verb.test(q[1])) s = q[1].trim(); }
  if (/"/.test(s)) return null;
  const parts = s.split(/\. |,? then |, and |,? and (?=(?:you|they|that player|he|she|each opponent|each player|target player|target opponent) )| and (?=(?:mills?|scr(?:y|ies)|surveils?|draws?|loses?|gains?|discards?|put)\b)|, (?=(?:draws?|loses?|discards?|mills?|you |target |each |that player ))/).map(x => x.trim()).filter(Boolean);
  const hit = parts.map((x, i) => [x, i]).filter(([x]) => verb.test(x));
  if (hit.length !== 1) return null;
  let [c, i] = hit[0];
  // the trailing "where x is …" of the whole sentence belongs to its amount
  const where = /, where x is .+$/.exec(s); if (where && !c.includes('where x is')) c += where[0];
  if (i > 0 && !/^(?:you|target|each|that|they|its|he|she|defending|enchanted)\b/.test(c) && /^(?:mills?|scr(?:y|ies)|surveils?)\b/.test(c)) {
    const sj = /^(target player|target opponent|each player|each opponent|that player|they|its controller|defending player)\b/.exec(parts[0]);
    if (sj) c = sj[1] + ' ' + c;
  }
  return c;
}

function whoOf(s) { for (const [re, w] of SUBJ) if (re.test(s)) return w; return null; }

/** "target player mills three cards", "you may mill two cards", "you may have target player mill two cards". */
function plain(w) {
  let m = /^(?:(you may have) )?(.*?)\s*\b(may )?mills? (.+)$/.exec(w);
  if (!m) return null;
  // T326 (Veteran Ice Climber): "up to one target player mills …": a target player who may be none (rd.upTo: a person may decline as it
  // resolves, effects.js millOp; the AI always names one)
  const upTo = /^up to one target (?:player|opponent)$/.test(m[2].trim());
  const subj = m[2].trim().replace(/^up to one (?=target )/, ''), amt = m[4].trim(), who = whoOf(subj);
  if (!who) return null;
  const a = AMOUNT.exec(amt);
  if (!a) return null;
  const rd = { form: 'mill', who, n: 'data', may: !!(m[1] || m[3]) || /^you may$/.test(subj) };
  if (m[1]) rd.chooser = 'self';
  if (upTo) rd.upTo = true;
  if (a[1]) { rd.half = a[1]; delete rd.n; }
  return rd;
}

function classify(e, rd, w0, a, def) {
  let w = w0.replace(/\s+/g, ' ').trim().replace(/^[+−–-]?(?:\d+|x): /, ''), m0;   // (a loyalty ability's cost)
  const set = (form, extra) => Object.assign(rd, { form }, extra || {});
  const unread = why => set('unread', { unread: why || w || '(no words)' });
  // T326 (Morality Shift): "Exchange your graveyard and library." filed as a mill and a return: the return does the exchange (read/reanimate.js 'exchange_zones')
  if (/^exchange your (?:hand|graveyard|library) and (?:hand|graveyard|library)\.?$/.test(String(e.text || '').toLowerCase().trim()) && a && (a.effects || []).some(x => x && x !== e && x.op === 'return_from_gy' && /^exchange your\b/i.test(String(x.text || '').trim()))) return set('by', { by: 'exchange_zones' });
  if (!w) return unread('(no words)');
  // T326 (Three Wishes): "At the beginning of your next upkeep, put any of those cards you didn't play into your graveyard." filed as a
  // mill from exile: the cards this ability exiled that are still in exile then (effects.js millOp exiled_later)
  // (the delay itself is the runner's: effects.js runList holds an effect whose condition is "at the beginning of your next upkeep")
  if (/^put any of those cards you didn'?t play into your graveyard$/.test(w) && e.zone_from === 'exile' && (!e.condition || /^at the beginning of your next upkeep$/i.test(String(e.condition.text || '').trim()))) return set('exiled_later', {});
  // the leading glue the data keeps: "then", "and", "if you do,", an "if …," the data holds as the effect's condition
  for (let i = 0; i < 3; i++) w = w.replace(/^(?:then|and|if you do,)\s+/, '').replace(/^if [^,]+, (?=(?:you may )?(?:put|mill))/, m => (e.condition ? '' : m));
  // e2 (Ursine Monstrosity): "mill a card and choose an opponent at random": the choice is the choose effect beside it
  if (/ and choose an opponent at random$/.test(w) && ((a && a.effects) || []).some(x => x && x.op === 'choose' && /^choose an opponent at random\.?$/i.test(String(x.text || '').trim()))) w = w.replace(/ and choose an opponent at random$/, '');
  // T326 (Helm of Obedience): "target opponent mills a card, then repeats this process until a creature card or X cards have been
  // put into their graveyard this way, whichever comes first": one card at a time, at most the data's amount, stopping after
  // one of that type (effects.js millOp rd.untilType)
  { const m = /^(target opponent|target player|each opponent|you) mills? a card, then repeats? this process until an? ([a-z]+) card or x cards have been put into (?:their|your) graveyard this way, whichever comes first$/.exec(w);
    if (m) { const who = whoOf(m[1]); if (who) return set('mill', { who, n: 'data', may: false, untilType: m[2] }); } }
  // e2 (Grenzo, Dungeon Warden): "Put the bottom card of your library into your graveyard." (not a mill, 701.17: the top): the
  // bottom card moved (effects.js millOp rd.bottom; ctx.milled / ctx.last the card, "it" after it)
  if (/^put target (?:creature |artifact )?card with mana value x exiled with (?:it|this (?:permanent|creature|artifact|enchantment|vehicle)|~) into its owner'?s graveyard$/.test(w)) return set('by', { by: 'linked_to_gy' });   // T326 batch K (Gelatinous Cube: effects.js millOp hands it to read/destroy.js 'linked_to_gy')
  if (/^put the bottom card of your library into your graveyard$/.test(w)) return set('mill', { who: 'you', n: 1, may: false, bottom: true });
  // T326 batch K (Cellar Door): "Target player puts the bottom card of their library into their graveyard": the same, that player's
  { const m = /^(target player|target opponent|each opponent|each player) puts? the bottom card of their library into their graveyard$/.exec(w);
    if (m && whoOf(m[1])) return set('mill', { who: whoOf(m[1]), n: 1, may: false, bottom: true }); }
  // a replacement of opponents' mills (Bruvac the Grandiloquent, The Water Crystal): Game#mill reads def.rdMillRep
  if (/^if an opponent would mill one or more cards, they mill twice that many cards instead$/.test(w)) return set('replace', { mult: 2 });
  if ((m0 = /^if an opponent would mill one or more cards, they mill that many cards plus (\w+) instead$/.exec(w)) && num(m0[1]) != null) return set('replace', { plus: num(m0[1]) });
  // "If this spell was kicked, instead each opponent mills half their library" (Maddening Cacophony): this mill only when
  // kicked (parse() marks the plain mill beside it rd.kicked 'not')
  if ((m0 = /^if this spell was kicked, instead (.+)$/.exec(w)) && plain(m0[1])) return set('mill', Object.assign(plain(m0[1]), { kicked: 'only' }));
  // dredge's reminder filed as a mill ("you may mill two cards instead", Moldervine Cloak): the keyword dredge does it (Game#draw)
  if (/^you may mill (?:a card|\w+ cards) instead$/.test(w) && def && def.keywords && def.keywords.has && def.keywords.has('dredge')) return set('by', { by: 'dredge' });
  // "any number of target players each mill …" (Singularity Rupture, Court of Cunning): chosen as it goes on the stack
  // T75: "… each mill a card and lose 1 life" (Tinybones Joins Up): the lose_life after it in the ability is those same players
  // (effects.js lifeSeats follows the mill's picks)
  if ((m0 = /^any number of target players each (mill .+?) and lose (?:\d+|one|two|three) life$/.exec(w)) && plain(m0[1]) && a && Array.isArray(a.effects) && (i => i >= 0 && a.effects[i + 1] && a.effects[i + 1].op === 'lose_life' && !!Object.defineProperty(a.effects[i + 1], 'rdTpOf', { value: e, enumerable: false, configurable: true, writable: true }))(a.effects.indexOf(e))) return set('mill', Object.assign(plain(m0[1]), { who: 'target_players', count: { any: true } }));
  if ((m0 = /^any number of target players each (mill .+)$/.exec(w)) && plain(m0[1])) return set('mill', Object.assign(plain(m0[1]), { who: 'target_players', count: { any: true } }));
  // "reveal the top card of your library. if it's a land card, put it into your graveyard and repeat this process" (Countryside Crusher)
  if (/^put it into your graveyard and repeat this process$/.test(w) && /reveal the top card of your library\. if it'?s a land card, put it into your graveyard and repeat this process/.test(lc(a && a.text))) return set('repeat_land');
  // "you may put a card an opponent owns from exile into that player's graveyard" (Ruin Processor, Blight Herder's kin)
  if ((m0 = /^(you may )?put a card an opponent owns from exile into that player's graveyard$/.exec(w))) return set('exiled_opp', { n: 1, may: !!m0[1] });
  // T326 (Binding Negotiation: "Target opponent reveals their hand. … Otherwise, you may put a face-up exiled card they own into
  // their graveyard."): that opponent's cards in exile, face up only (effects.js millOp exiled_opp whoThat)
  if ((m0 = /^(?:otherwise, )?(you may )?put a face-up exiled card they own into their graveyard$/.exec(w)) && e.target && e.target.who === 'target_opponent') return set('exiled_opp', { n: 1, may: !!m0[1], whoThat: 'target_opponent', faceUp: true });
  // T326 (Blight Herder): "you may put two cards your opponents own from exile into their owners' graveyards. If you do, …": that
  // many or none (effects.js exiled_opp n: fewer there, nothing is put and "if you do" fails)
  if ((m0 = /^(you may )?put (two|three|four) cards your opponents own from exile into their owners' graveyards$/.exec(w))) return set('exiled_opp', { n: num(m0[2]), may: !!m0[1] });
  // "if <condition>, that player mills ten cards instead" with the condition on the effect (Exhibition Tidecaller): runList
  // checks the condition and the "instead" (the plain mill beside it does not happen then)
  if ((e.condition || underBranch(a, e)) && (m0 = /^if [^,]+, (.+?) instead$/.exec(w)) && plain(m0[1])) return set('mill', Object.assign(plain(m0[1]), { instead: true }));
  // T99: "Any number of target players each mill two cards. If you're the monarch, each of those players mills ten cards
  // instead." (Court of Cunning): under the branch, the same target players (effects.js millSeats: the earlier mill's picks);
  // runList skips the first mill when the branch's condition holds (608.2c, RB.insteadOf)
  { const m1 = /^each of those players mills? (.+?) instead$/.exec(w);
    const prev = m1 && underBranch(a, e) && listOf(a.effects, []).find(x => x !== e && x.op === 'mill' && x.rd && x.rd.who === 'target_players');
    const pl = m1 && plain('each player mills ' + m1[1]);
    if (prev && pl) { const r = set('mill', Object.assign(pl, { who: 'those_tp' })); Object.defineProperty(r, 'tpOf', { value: prev, enumerable: false, writable: true, configurable: true }); return r; } }
  // a replacement's "instead" (Court of Cunning's monarch line, the dredge-like riders): not this part's to do
  if (/\binstead\b/.test(w)) return unread(w);
  // "you may mill two cards", "target player mills three cards", "half their library, rounded down"; the one clause of a
  // longer sentence that mills ("mill two cards, then you may return …")
  const c = /\bmills?\b/.test(w) ? clauseOf(w, /\bmills?\b/, e, a) : null;
  const p = plain(w) || (c ? plain(c) : null);
  if (p) return set(p.form, p);
  // "<who> reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard"
  // T50: "until they reveal X / four land cards" (Mind Grind, Mirko Vosk): `lands` is how many land cards end it ('x': the spell's X);
  // "then puts all cards revealed this way into their graveyard" (Mind Grind) is the same mill
  { const um = /^until (?:they|you) reveal (a|x|two|three|four|five) land cards?$/.exec(lc(e.n && e.n.formula)) || (/^(?:then |that player )?puts? all cards revealed this way into (?:their|your) graveyard$/.test(w) ? /\breveals? cards from the top of (?:their|your) library until (?:(?:they|you) reveal (a|x|two|three|four|five) land cards?|(a|x|two|three|four|five) land cards? (?:is|are) revealed)(?:,|\.|$)/.exec(lc(a && a.text)) : null);
    if (um && /^(?:then |that player )?puts? (?:those cards|all cards revealed this way) into (?:their|your) graveyard$/.test(w)) {
      const who = whoOf(lc(revealSubject(a)) || '') || ({ target_player: 'target_player', target_opponent: 'target_opponent', each_opponent: 'each_opponent', each_player: 'each_player', controller: 'controller', you: 'you' })[(e.target && e.target.who) || ''];
      if (!who) return unread(w);
      const un = um[1] || um[2]; const lands = un === 'x' ? 'x' : ({ a: 1, two: 2, three: 3, four: 4, five: 5 })[un];   // e2 (Mind Funeral): "until four land cards are revealed"
      return set('until', lands === 1 ? { who, until: 'land' } : { who, until: 'land', lands });
    } }
  // the looked-at / revealed cards left in the library ("otherwise, you may put it into your graveyard" under its branch)
  if (e.condition || underBranch(a, e)) w = w.replace(/^(?:otherwise|if [^,]+), /, '');
  // T326 (Kellan, Daring Traveler): "If it's a creature card …, put it into your hand. Otherwise, you may put it into your graveyard."
  // filed beside the branch: the card the branch did not move is still the one looked at (effects.js 'looked' it: still in the library)
  else if (/^otherwise, (?:you may )?put it into your graveyard$/.test(w) && a && (a.effects || [])[(a.effects || []).indexOf(e) - 1] && a.effects[a.effects.indexOf(e) - 1].op === 'branch' && a.effects[a.effects.indexOf(e) - 1].condition) w = w.replace(/^otherwise, /, '');
  w = w.replace(/^(?:that player|the player|they) puts /, 'put ').replace(/^puts /, 'put ').replace(/^put (?:one|two|a card|up to (?:one|two)) of (?:them|those cards) into your hand and (?=the rest |the other )/, 'put ');
  let m;
  if ((m = /^(?:(you may) )?(?:put |puts )?(all other cards revealed this way|all cards revealed this way|all cards revealed this way that weren't put onto the battlefield|the revealed cards|the rest(?: of the revealed cards)?|the other(?: pile)?|the others|the rest of them) into (?:your|their|that player's|its owner's|their owners') graveyards?$/.exec(w))) return set('looked', { which: 'rest', may: !!m[1] });
  // T326 (Telemin Performance): "That player puts all noncreature cards revealed this way into their graveyard" right after a
  // reveal-until a creature card: every revealed card but the one found (that one is the next step's)
  if ((m = /^put all non([a-z]+) cards revealed this way into their graveyard$/.exec(w))) { const same = y => y === e || (y && y.op === e.op && y.text === e.text), own = a && listOf(a.effects, []).some(same) ? a : ((def && def.abilities) || []).find(x => x && listOf(x.effects, []).some(same)), L = listOf(own && own.effects, []), p = L[L.findIndex(same) - 1];   // (a spell's step read as it resolves: its ability from the card)
    if (p && p.op === 'reveal' && new RegExp('^(?:target opponent|target player|that player) reveals cards from the top of their library until they reveal an? ' + m[1] + ' card\\.?$').test(lc(p.text).trim())) return set('looked', { which: 'rest_but_hit', may: false }); }
  if ((m = /^(?:(you may) )?put (it|that card|the card|them|those cards) into (?:your|their|that player's|its owner's) graveyard$/.exec(w)) && !(e.zone_from === 'exile')) return set('looked', { which: m[2] === 'it' || m[2] === 'that card' || m[2] === 'the card' ? 'it' : 'rest', may: !!m[1] });   // (e3e415 Shapeshifter's Marrow: "the player puts the card into their graveyard")
  // "put one back and the rest into that player's graveyard" (Dimir Charm): the looker keeps `n` on top, the rest go
  if ((m = /^put (one|two) back and the rest into (?:your|their|that player's) graveyard$/.exec(w))) return set('looked', { which: 'keep', n: num(m[1]), may: false });
  // c5 (Bamboozle): "Target player reveals the top four cards of their library. You choose two of those cards and put them into that
  // player's graveyard.": the caster picks from the revealed cards (effects.js mill looked 'pick' chooser 'you')
  if ((m = /^you choose (one|two|three) of those cards and put (?:it|them) into that player'?s graveyard$/.exec(w)) && /\btarget player reveals the top \w+ cards of their library\b/.test(lc(a && a.text))) return set('looked', { which: 'pick', n: num(m[1]), may: false, chooser: 'you' });
  // T326 (Moment of Truth): "Put one of those cards into your hand, one into your graveyard, and one on the bottom": the elided "put"
  if ((m = /^(one|two) into your graveyard$/.exec(w)) && new RegExp('\\bput (?:one|two) of (?:them|those cards) into your hand, ' + m[1] + ' into your graveyard\\b').test(lc(a && a.text))) return set('looked', { which: 'pick', n: num(m[1]), may: false });
  // T326: "An opponent chooses one of them. Put that card into your graveyard" (Murmurs from Beyond): the opponent picks
  if ((m = /^(?:an|target) opponent chooses (one|two|three) of (?:them|those cards)\. put (?:that card|those cards) into your graveyard$/.exec(w)))   /* (c5c34c Thran Tome: "Target opponent chooses") */
    return set('looked', { which: 'pick', n: num(m[1]), may: false, chooser: 'opp' });
  // e3e415 (Balshan Beguiler): "that player reveals the top two cards of their library. You choose one of those cards and put it into their
  // graveyard": you pick among the cards their owner revealed (effects.js looked pick, chooser 'you')
  if ((m = /^you choose (one|two) of (?:them|those cards) and put (?:it|them) into their graveyard$/.exec(w)) && /\b(?:that player|target player|target opponent|each opponent) reveals the top (?:two|three|four|\w+) cards of their library\b/.test(lc(a && a.text))) return set('looked', { which: 'pick', n: num(m[1]), may: false, chooser: 'you' });
  if ((m = /^(?:(you may) )?put (a|an|one|two|three|\w+) of (?:them|those cards) into (?:your|their|that player's) graveyard$/.exec(w)) && num(m[2]) != null) return set('looked', { which: 'pick', n: num(m[2]), may: !!m[1] });
  // Fact or Fiction: "…Put one pile into your hand and the other into your graveyard" (read/draw.js piles puts the chosen
  // pile in hand; what is left of the revealed cards goes here)
  if (/^an opponent separates those cards into two piles\. put one pile into your hand and the other into your graveyard$/.test(w)) return set('looked', { which: 'rest', may: false });
  // Valakut Exploration: "put them into their owner's graveyard" about the cards exiled with this permanent
  // e3e415 (Duplicity): "When you lose control of this enchantment, put all cards exiled with this enchantment into their owner's graveyard."
  if (/^put all cards exiled with (?:this (?:enchantment|artifact|creature|permanent)|~) into their owners?'?s?'? graveyards?$/.test(w)) return set('exiled');
  if (e.zone_from === 'exile' && /^put (?:them|those cards) into their owners?'?s?'? graveyards?$/.test(w) && /\bexiled with (?:this \w+|~)(?!\w)/.test(lc(a && a.text))) return set('exiled');
  // T74: "put all creature cards revealed this way into your graveyard" after a reveal-until (Old Stickfingers): the cards the
  // reveal stopped on (ctx.revealHits); the rest go where the next effect says
  if (/^put all [a-z ]+? cards revealed this way into your graveyard,?$/.test(w) && listOf(a && a.effects, []).some(x => x.op === 'reveal' && x !== e)) {
    // (ea806f, The Fourteenth Doctor: "reveal the top fourteen cards … Put all Doctor cards revealed this way into your graveyard":
    // no reveal-until stopped on them; one card type or subtype word picks them from what was revealed (effects.js: `kind`))
    const kw = /^put all ([a-z]+) cards revealed/.exec(w), CT = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle'];
    const kind = kw && (CT.includes(kw[1]) ? { type: kw[1] } : require('./filter').isSub(kw[1]) ? { sub: kw[1] } : null);
    return set('looked', Object.assign({ which: 'hits', may: false }, kind ? { kind } : {}));
  }
  // T74: "put a card exiled with this artifact into its owner's graveyard" (Currency Converter): ONE of the cards its own exile
  // marked, its controller choosing; that card is "it" for what follows ("If it's a land card", ctx.last)
  if (/^put a card exiled with (?:this \w+|~) into its owner'?s graveyard$/.test(w)) return set('exiled', { one: true });
  if (/^put each card exiled with (?:this \w+|~) into its owner'?s graveyard$/.test(w)) return set('exiled', { ownQual: true });   // T326 (Pinnacle Starcage): all of them (ctx.toGyWay counts them)
  // T326 (Epic Experiment): "Then put all cards exiled this way that weren't cast into your graveyard" after an exile from the top
  // of your library and a cast from among them: the cards this ability exiled still in exile (a card cast left it)
  if (/^(?:then )?put all cards exiled this way that weren'?t cast into your graveyard$/.test(w) && listOf(a && a.effects, []).some(x => x.op === 'exile' && x !== e) && listOf(a && a.effects, []).some(x => x.op === 'play_from_zone')) return set('exiled_way');
  return unread(w);
}

/** The subject of the "… reveals cards from the top of their library until …" sentence beside a reveal-until mill. */
function revealSubject(a) {
  const m = /(?:^|[.,—:] ?)((?:target|each) (?:player|opponent)|its controller|that player)? ?reveals? cards from the top of (?:their|your) library until/.exec(lc(a && a.text));
  return m ? (m[1] || 'you') : null;
}

const OPP_SPLIT = /\bsearch your library for [^.]*\breveal them\. target opponent chooses (?:one|two|three|four|five)(?: of (?:them|those cards))?\. put (?:the chosen cards?|that card) into your (?:hand|graveyard) and the rest into your (?:hand|graveyard)\./;
function read(e, a, def, cl) {
  if (!e || e.op !== 'mill') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + lc(e.n && e.n.formula) + '|' + lc(e.condition && e.condition.text);
  if (e.rd && e.rd.key === key) return e.rd;
  // T172: the zones of "Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest …"
  // are a search's (read/search_library.js rd.to 'oppSplit'), also for the copy of the effect runList makes (no e.rd)
  // (a copy of the effect has no rdBy and the ability passed with it no effects: the ability's words then)
  if (e.rdBy === 'exile' || e.rdBy === 'reveal') return { key, form: 'by', by: e.rdBy };   // T326 (Abstract Performance: read/exile.js perf_piles)
  if (e.rdBy === 'search_library' || (/^(?:target opponent chooses|(?:and )?the rest into your)\b/.test(own) && OPP_SPLIT.test(lc(a && a.text)))) return { key, form: 'by', by: 'search_library' };
  /* c5c34c (Deep Spawn): "sacrifice this creature unless you mill two cards": the mill is the branch's unless cost (read/branch.js
     unlessPick 'mill'; effects.js runList mills it as the payment) */
  if (/^unless you mill (?:a card|two cards|three cards|four cards)$/.test(own) && (listOf((a && a.effects) || [], []).some(x => x && x.op === 'branch' && x.condition && lc(x.condition.text).trim() === own) || /\bsacrifice (?:this creature|~|it) unless you mill (?:a card|two cards|three cards|four cards)\.?$/.test(lc(a && a.text).trim()))) return { key, form: 'by', by: 'unless' };
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    const m = assign(a, 'mill', /\bmills?\b|\binto (?:your|their|that player's) graveyard\b/);
    const got = m.get(e);
    cl = got ? got.clause : null;
  } else if (cl === undefined && a && a.text) {
    // a copy of the effect (runList clones it, losing e.rd): the ability's one clause with the verb, if there is one
    const cs = require('./clauses').clausesOf(a.text, /\bmills?\b/);
    cl = cs.length === 1 ? cs[0] : null;
  }
  const words = (VERB.test(own) ? own : lc(cl || own)).replace(/\.$/, '').replace(/,$/, '').replace(/^([^"]*)\.?"$/, '$1');   // (mix17: a quoted grant's last clause keeps its closing quote)   // (T326, Flotsam // Jetsam: the data cut the sentence at its comma)
  const rd = { key, words, form: null };
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  // (T326, Binding Negotiation: a copy of the effect with no words of its own (runList clones the branch's sub): its sentence in the ability's text)
  if (!own && !(cl && VERB.test(cl)) && e.zone_from === 'exile' && a && a.text) { const fm = /\b(?:otherwise, )?you may put a face-up exiled card they own into their graveyard\b/.exec(lc(a.text)); if (fm) { rd.words = fm[0]; classify(e, rd, fm[0], a, def); return rd; } }
  // twin a8 (Increasing Confusion: "… If this spell was cast from a graveyard, that player mills twice that many cards instead.", the branch's
  // mill filed with no words): that sentence's clause
  if (!own && !(cl && VERB.test(cl)) && a && a.text && e.n && /^twice that many$/i.test(String(e.n.formula || '').trim())) { const tm = /\b(that player mills twice that many cards) instead\b/.exec(lc(a.text)); if (tm) { rd.words = tm[1]; classify(e, rd, tm[1], a, def); if (/\bmills x cards\b/.test(lc(a.text))) rd.twiceX = true; return rd; } }   // (twiceX: the first mill's X, twice: effects.js millOp)
  if (!own && !(cl && VERB.test(cl))) {
    // no words at all: the data's fields only (an older IR effect): a plain mill of the data's amount by the data's player
    const who = { you: 'you', target_player: 'target_player', target_opponent: 'target_opponent', each_player: 'each_player', each_opponent: 'each_opponent' }[(e.target && e.target.who) || 'you'];
    if (who && e.n && (e.n.kind === 'fixed' || e.n.kind === 'x' || e.n.kind === 'count')) { Object.assign(rd, { form: 'mill', who, n: 'data', fieldsOnly: true }); return rd; }
    Object.assign(rd, { form: 'unread', unread: '(no words)' }); return rd;
  }
  classify(e, rd, words, a, def);
  // b35 (Broken Ambitions "If you win, that spell's controller mills four cards."): a branch's sub whose clause still starts with the
  // branch's own condition (read/branch.js reads it): read again without it, when not read with it
  { const pm = rd.form === 'unread' && /^(if [^,]+), (?!instead\b)(.+)$/.exec(words);
    if (pm && !/\binstead$/.test(pm[2]) && (underBranch(a, e) || (!own && !(a && a.effects)) || listOf((a && a.effects) || [], []).some(x => x && x.op === 'branch' && x.condition && lc(x.condition.text).trim() === pm[1]))) {
      for (const k of Object.keys(rd)) if (k !== 'key') delete rd[k]; rd.words = pm[2]; rd.form = null; classify(e, rd, pm[2], a, def); } }
  return rd;
}

function parse(def) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const es = listOf(a.effects, []).filter(e => e.op === 'mill');
    for (const e of es) { const rd = read(e, a, def); if (rd && rd.form === 'replace') def.rdMillRep = { mult: rd.mult || null, plus: rd.plus || null }; }
    if (es.some(e => e.rd && e.rd.kicked === 'only')) for (const e of es) if (e.rd && e.rd.form === 'mill' && !e.rd.kicked) e.rd.kicked = 'not';
    // T326 (The Tale of Tamiyo): "Mill two cards. If two cards that share a card type were milled this way, draw a card and repeat
    // this process.": the mill repeats while the two it milled share a card type, a draw each time (effects.js millOp repeatShare);
    // the branch is this mill's (rdBy)
    for (const e of es) {
      const l = Array.isArray(a.effects) ? a.effects : [], i = l.indexOf(e), nx = i >= 0 ? l[i + 1] : null;
      if (!e.rd || e.rd.form !== 'mill' || e.rd.who !== 'you' || !/^mill two cards$/.test(e.rd.words || '') || !nx || nx.op !== 'branch') continue;
      if (!/^if two cards that share a card type were milled this way$/i.test(String((nx.condition && nx.condition.text) || '').trim())) continue;
      if (!/, draw a card and repeat this process\.?$/i.test(String(nx.text || '')) || (nx.sub || []).length !== 1 || nx.sub[0].op !== 'draw') continue;
      e.rd.repeatShare = true;
      Object.defineProperty(nx, 'rdBy', { value: 'mill', enumerable: false, configurable: true, writable: true });
    }
  }
  // the replacement line the data keeps as words only (Bruvac the Grandiloquent, The Water Crystal: no effect of their own)
  if (!def.rdMillRep) for (const l of lc(def.text).split(/\n|(?<=\.) /)) {
    const t = l.replace(/\.$/, '').trim(); let m;
    if (/^if an opponent would mill one or more cards, they mill twice that many cards instead$/.test(t)) def.rdMillRep = { mult: 2, plus: null };
    else if ((m = /^if an opponent would mill one or more cards, they mill that many cards plus (\w+) instead$/.exec(t)) && num(m[1]) != null) def.rdMillRep = { mult: null, plus: num(m[1]) };
  }
  return def;
}

// ---------------------------------------------------------------------------------------------------------------------
// The triggers the data files under event 'mill' (Game#_emit reads these fields only, P46):
//   hear   'mill' (a player mills: Game#mill's 'mill' events) | 'to_graveyard' (any card put into a graveyard from a library:
//          a mill, a surveil, "the rest into your graveyard" all are; Game#move's 'to_graveyard' with from 'library')
//   whose  'you' | 'opp' | 'any'   whose graveyard / who milled
//   kind   null | 'creature' | 'land' | 'nonland' | 'permanent' | 'noncreature'   what kind of card
//   some   true: "one or more …": once per event (603.2c; the cards of one action share a batch), not once per card
//   unread the words, when not understood
// null when the head is not one of these (the event is the data's for another head: the old path reads it).
const KIND = '(creature|land|nonland|permanent|noncreature)';
const WHOSE = { your: 'you', "an opponent's": 'opp', "a player's": 'any', 'a': 'any', you: 'you', 'an opponent': 'opp', 'a player': 'any' };
function trigger(rec, def) {
  const a = rec && (rec.a || rec); if (!a) return null;
  if (a._rdMillT !== undefined) return a._rdMillT;
  const head = lc(a.text).replace(/^[^—]*— /, '').split(',')[0].trim();
  let m, r = null;
  if ((m = new RegExp("^whenever one or more (?:" + KIND + " )?cards are put into (your|an opponent's|a player's|a) graveyards? from (?:your|their|a) library$").exec(head))) r = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: m[1] || null, some: true };
  else if ((m = new RegExp("^whenever an? (?:" + KIND + " )?card is put into (your|an opponent's|a player's|a) graveyard from (?:your|their|a) library$").exec(head))) r = { hear: 'to_graveyard', whose: WHOSE[m[2]], kind: m[1] || null, some: false };
  else if ((m = new RegExp("^whenever (you|an opponent|a player) mills? one or more (?:" + KIND + " )?cards$").exec(head))) r = { hear: 'mill', whose: WHOSE[m[1]], kind: m[2] || null, some: true };
  else if ((m = new RegExp("^whenever (you|an opponent|a player) mills? an? (?:" + KIND + " )?card$").exec(head))) r = { hear: 'mill', whose: WHOSE[m[1]], kind: m[2] || null, some: false };
  Object.defineProperty(a, '_rdMillT', { value: r, enumerable: false, writable: true, configurable: true });
  return r;
}
/** Does card `o` fit the trigger's kind? */
function kindFits(kind, o) {
  const d = o && o.def; if (!d) return false;
  if (!kind) return true;
  if (kind === 'creature') return !!d.isCreature;
  if (kind === 'noncreature') return !d.isCreature;
  if (kind === 'land') return !!d.isLand;
  if (kind === 'nonland') return !d.isLand;
  if (kind === 'permanent') return !!d.isPermanent;
  return false;
}

// T71: "each mill cards equal to the number of cards in their graveyard" (Riverchurn Monument): each milling player's own graveyard.
// House B1 (Keening Stone: "Target player mills X cards, where X is the number of cards in that player's graveyard"): the same count,
// filed as a formula.
function theirGy(e, words) {
  const n = e && e.n; if (!n) return false;
  if (/\bequal to the number of cards in their graveyards?\b/.test(words || '') && n.kind === 'count' && n.of && n.of.zone === 'graveyard') return true;
  return n.kind === 'variable' && /^the number of cards in (?:that player'?s|their) graveyards?$/i.test(String(n.formula || '').trim());
}
module.exports = { read, parse, plain, whoOf, clauseOf, underBranch, trigger, kindFits, theirGy };
