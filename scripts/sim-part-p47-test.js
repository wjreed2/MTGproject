'use strict';
// P47: the double-faced and face-down keywords (keyword:transform, daybound / nightbound, morph / megamorph / disguise,
// manifest / manifest dread / cloak) and the triggers trigger:transforms / trigger:turned_face_up. Table:
// scripts/fixtures/parts/p47.json (each row a real card, a scene kind and the outcome the rules give); cards (row + IR):
// scripts/fixtures/parts/p47-cards.json. Every wording decision is read/keyword.js's and read/trigger_face.js's.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Stream } = require('../engine2/live/stream');
const RKW = require('../engine2/sim/read/keyword');
const fx = require('./fixtures/parts/p47-cards.json').cards;
const TABLE = require('./fixtures/parts/p47.json');
console.info = () => {};

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const c = fx.find(x => x.name === n || x.name.split(' // ')[0] === n); if (!c) throw new Error('no fixture row: ' + n); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })) });
function scene(mine, theirs) {
  const seats = [mine, theirs].map((ns, i) => ({ deck: sim.loadDeck(deckOf(ns.concat(['Llanowar Elves', 'Shock']))), name: ['me', 'op'][i], pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; x.you.drawnThisTurn = 1; }
  t.active = t.games[0];
  const [me, op] = t.games;
  const nameIs = (o, n) => { const nm = (o.faceDown ? o.faceDown.def : o.def).name; return nm === n || nm.split(' // ')[0] === n; };
  const settle = () => { for (let i = 0; i < 6; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } };
  const take = (g, n) => ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => g.you[z].find(x => nameIs(x, n))).find(Boolean);
  const put = (g, n, zone = 'battlefield', mo) => { const ob = take(g, n); if (!ob) throw new Error('not in deck ' + n); g.move(ob, zone, mo); ob.sick = false; g.flush(); settle(); return ob; };
  const mana = (g, n = 12, c = 'WUBRG') => { for (let i = 0; i < n; i++) g.you.pool.push(c); };
  const top = (g, n) => { const c = g.you.library.find(x => nameIs(x, n)); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); return c; };
  const faceDown = (g, n) => { const o = put(g, n, 'hand'); mana(g, 3, 'C'); const info = g.castable(o, 'facedown'); if (!info) { g.you.pool.length = 0; return null; } const was = t.active; t.active = g; g.cast(o, info); g.you.pool.length = 0; settle(); t.active = was; return o; };
  const faceUp = (g, o, keep) => { mana(g); const opt = g.faceUpOptions().find(x => x.obj === o); const r = opt ? g.payFaceUp(opt) : false; settle(); if (keep) keep.push(...g.you.pool); g.you.pool.length = 0; return r; };
  const pt = (g, o) => { const c = g.chars(o); return c.power + '/' + c.toughness; };
  return { t, me, op, put, settle, mana, top, faceDown, faceUp, pt, take, nameIs };
}
const skipsOf = (g, n) => [...((g.skips && g.skips.get(n)) || [])];

const KIND = {
  // 712.18 / 701.28: a transformed permanent is the same object: counters, Auras and damage stay (and its back face's size).
  keeps(r) {
    const s = scene([r.card, 'Pacifism'], []); const { me } = s;
    const o = s.put(me, r.card); me.addCounter(o, '+1/+1', 1); o.damage = 1;
    const pac = s.take(me, 'Pacifism'); me.move(pac, 'battlefield', { attachTo: o }); s.settle();
    const ok = me.transform(o); s.settle();
    check(`${r.card}: transforms into ${r.back}, the same object`, ok && o.def.name === r.back && o.zone === 'battlefield' && me.bf.includes(o), o.def.name);
    check(`${r.card}: keeps its +1/+1 counter, its damage and the Aura on it (712.18)`, o.counters['+1/+1'] === 1 && o.damage === 1 && pac.attachedTo === o && pac.zone === 'battlefield', { c: o.counters, d: o.damage, a: pac.attachedTo && pac.attachedTo.def.name });
    check(`${r.card}: the back face's printed size plus the counter: ${r.pt}`, s.pt(me, o) === r.pt, s.pt(me, o));
  },
  // The back face's characteristics through the layers (LAY.own): size, colour, keywords; its mana value is the front face's (712.8e).
  back(r) {
    const s = scene([r.card], []); const { me } = s;
    const o = s.put(me, r.card); const mv = o.def.mv; me.transform(o); s.settle();
    const ch = me.chars(o);
    check(`${r.card}: back face ${r.back} is ${r.pt}`, o.def.name === r.back && s.pt(me, o) === r.pt, o.def.name + ' ' + s.pt(me, o));
    check(`${r.card}: its colours are ${r.colors.join('') || 'none'}`, JSON.stringify((ch.colors || o.def.colors || []).slice().sort()) === JSON.stringify(r.colors.slice().sort()), ch.colors || o.def.colors);
    if (r.kw) check(`${r.card}: it has ${r.kw.join(', ')}`, r.kw.every(k => ch.keywords.has(k)), [...ch.keywords]);
    check(`${r.card}: its mana value is the front face's (${mv})`, o.def.mv === mv, o.def.mv);
    me.transform(o); s.settle();
    check(`${r.card}: transforms back to ${r.card}`, s.nameIs(o, r.card) && !o.frontDef, o.def.name);
  },
  // "When this creature transforms into <face>" (trigger:transforms) and "enters or transforms into" (back to the front face).
  into(r) {
    const s = scene([r.card], ['Grim Haruspex', 'Llanowar Elves']); const { me, op } = s;
    const gh = s.put(op, 'Grim Haruspex');
    const o = s.put(me, r.card); if (r.flipBackFirst) { me.transform(o); s.settle(); }
    const life = { me: me.you.life, op: op.you.life }, n = me.bf.length;
    me.log.length = 0; me.transform(o); s.settle();
    const ex = r.expect;
    if (ex.opLoses != null) check(`${r.card}: as it transforms into ${o.def.name}, the opponent loses ${ex.opLoses} life`, life.op - op.you.life === ex.opLoses, { was: life.op, now: op.you.life });
    if (ex.gone) check(`${r.card}: the opponent's ${ex.gone} leaves the battlefield`, gh.zone !== 'battlefield', gh.zone);
    if (ex.meGains != null) check(`${r.card}: you gain ${ex.meGains} life`, me.you.life - life.me === ex.meGains, me.you.life);
    if (ex.tokens != null) check(`${r.card}: ${ex.tokens} token(s) made`, me.bf.length - n === ex.tokens, me.bf.map(x => x.def.name));
    check(`${r.card}: no gap recorded`, !skipsOf(me, r.card).filter(x => !(r.knownSkip && x.includes(r.knownSkip))).length, skipsOf(me, r.card));
    // the trigger fires only for its face: transforming the other way does not fire it again
    if (ex.once) { const l = op.you.life; me.transform(o); s.settle(); check(`${r.card}: transforming the other way does not fire it`, op.you.life === l, op.you.life); }
  },
  // "When equipped creature transforms, transform this Equipment."
  equipped(r) {
    const s = scene([r.card, 'Huntmaster of the Fells', 'Delver of Secrets'], []); const { me } = s;
    const host = s.put(me, 'Huntmaster of the Fells'), other = s.put(me, 'Delver of Secrets');
    const eq = s.put(me, r.card); eq.attachedTo = host; s.settle();
    me.transform(other); s.settle();
    check(`${r.card}: another creature transforming does nothing`, s.nameIs(eq, r.card), eq.def.name);
    me.transform(host); s.settle();
    check(`${r.card}: when the equipped creature transforms, it transforms into ${r.back}`, eq.def.name === r.back, eq.def.name);
  },
  // 702.145: day / night. A daybound permanent makes it day; a turn with no spells makes it night (it transforms), two spells day.
  daynight(r) {
    const s = scene([r.card], []); const { me, t } = s;
    t.dayNight = null;
    const o = s.put(me, r.card);
    check(`${r.card}: entering makes it day`, t.dayNight === 'day', t.dayNight);
    me.you.spellsThisTurn = 1; t.dayNightStep(me);
    check(`${r.card}: a turn with one spell leaves it day (front face)`, t.dayNight === 'day' && s.nameIs(o, r.card), [t.dayNight, o.def.name]);
    me.you.spellsThisTurn = 0; t.dayNightStep(me); s.settle();
    check(`${r.card}: a turn with no spells makes it night: it is ${r.back}`, t.dayNight === 'night' && o.def.name === r.back, [t.dayNight, o.def.name]);
    me.you.spellsThisTurn = 1; t.dayNightStep(me);
    check(`${r.card}: one spell at night leaves it night`, t.dayNight === 'night' && o.def.name === r.back, [t.dayNight, o.def.name]);
    me.you.spellsThisTurn = 2; t.dayNightStep(me); s.settle();
    check(`${r.card}: two spells in a turn make it day: it is ${r.card} again`, t.dayNight === 'day' && s.nameIs(o, r.card), [t.dayNight, o.def.name]);
  },
  // 701.28c: a permanent with no back face (a single-faced card, a meld card) does not transform.
  nontf(r) {
    const s = scene([r.card], []); const { me } = s;
    const o = s.put(me, r.card); const before = o.def.name;
    check(`${r.card}: does not transform`, me.transform(o) === false && o.def.name === before && !o.frontDef, o.def.name);
    const rd = o.def.rdKw && o.def.rdKw.transform;
    if (o.def.keywords.has('transform')) check(`${r.card}: read as no back face`, rd && rd.back === null, rd);
  },
  // 702.37 / 708.2: cast face down for {3} as a 2/2 with no name, text, colour, subtypes or mana cost.
  facedown(r) {
    const s = scene([r.card], []); const { me } = s;
    const o = s.put(me, r.card, 'hand'); s.mana(me, 12);
    const info = me.castable(o, 'facedown'); me.you.pool.length = 0;
    check(`${r.card}: may be cast face down for {3}`, !!info && info.cost.generic === 3 && !info.cost.pips.length, info && info.cost);
    const fd = s.faceDown(me, r.card);
    const ch = fd && me.chars(fd);
    check(`${r.card}: face down it is a nameless 2/2 creature with no colour, text, subtypes or mana cost`, !!fd && fd.zone === 'battlefield' && fd.def.name === 'face-down creature' && s.pt(me, fd) === '2/2' && !(ch.colors || fd.def.colors || []).length && fd.def.text === '' && !fd.def.subtypes.length && fd.def.mv === 0, fd && { n: fd.def.name, pt: s.pt(me, fd), c: fd.def.colors, mv: fd.def.mv });
    check(`${r.card}: it is ${r.how} (rdKw cost ${r.cost})`, fd && fd.faceDown.how === r.how && RKW.kw(fd.faceDown.def, r.how).cost === r.cost, fd && [fd.faceDown.how, (RKW.kw(fd.faceDown.def, r.how) || {}).cost]);
    if (r.how === 'disguise') check(`${r.card}: disguised, it has ward {2} (702.168b)`, me.chars(fd).keywords.has('ward'), [...me.chars(fd).keywords]);
    else check(`${r.card}: a morph has no abilities (no ward)`, !me.chars(fd).keywords.has('ward'), [...me.chars(fd).keywords]);
  },
  // Disguise's ward {2} (702.168b): an opponent's spell aimed at the face-down creature is countered unless they pay {2}.
  ward(r) {
    for (const extra of [0, 2]) {
      const s = scene([r.card], ['Murder']); const { me, op, t } = s;
      const fd = s.faceDown(me, r.card);
      const mu = s.put(op, 'Murder', 'hand'); s.mana(op, 3 + extra, 'B');
      op.pilot.chooseEnemyTargets = (g, c) => c.filter(o => o === fd);
      t.active = op; op.cast(mu, op.castable(mu, 'hand')); op.you.pool.length = 0; s.settle(); t.active = me;
      if (!extra) check(`${r.card}: face down, Murder with no {2} to spare for ward is countered`, fd.zone === 'battlefield' && !!fd.faceDown, fd.zone);
      else check(`${r.card}: face down, Murder with {2} paid for ward destroys it (revealed in the graveyard)`, fd.zone === 'graveyard' && s.nameIs(fd, r.card), fd.zone);
    }
  },
  // Turning it face up for its morph / megamorph / disguise cost, any time its controller has priority (a special action,
  // 702.37e), even on another player's turn; "when this is turned face up" triggers.
  faceup(r) {
    const s = scene([r.card, 'Shock'], ['Grim Haruspex']); const { me, op, t } = s;
    if (r.graveyard) s.put(me, r.graveyard, 'graveyard');
    const fd = s.faceDown(me, r.card);
    t.active = op; me.phase = 'combat';
    s.mana(me, 12); const opt = me.faceUpOptions().find(x => x.obj === fd); me.you.pool.length = 0;
    check(`${r.card}: on another player's turn it may be turned face up for ${r.cost}`, !!opt && opt.cost.raw === r.cost, opt && opt.cost.raw);
    const hand = me.you.hand.length;
    const pool = [];
    const ok = s.faceUp(me, fd, pool);
    check(`${r.card}: turned face up it is ${r.card}${r.pt ? ' ' + r.pt : ''}`, ok && s.nameIs(fd, r.card) && !fd.faceDown && (!r.pt || s.pt(me, fd) === r.pt), [fd.def.name, s.pt(me, fd)]);
    if (r.counters) check(`${r.card}: ${JSON.stringify(r.counters)} on it`, Object.entries(r.counters).every(([k, v]) => (fd.counters[k] || 0) === v), fd.counters);
    if (r.hand != null) check(`${r.card}: its face-up trigger returned a card to hand`, me.you.hand.length - hand === r.hand, me.you.hand.map(c => c.def.name));
    if (r.mana) check(`${r.card}: its face-up trigger added ${r.mana}`, r.mana.split('').every(c => pool.includes(c)), pool);
    check(`${r.card}: no gap recorded`, !skipsOf(me, r.card).length, skipsOf(me, r.card));
  },
  // trigger:turned_face_up heads: whose, which permanent, "another", "a face-down permanent you control".
  upTrigger(r) {
    const s = scene([r.card, 'Rattleclaw Mystic', 'Grim Haruspex'], ['Den Protector']); const { me, op, t } = s;
    me.pilot.declineDraw = () => false;   // (the test library is two cards: the AI would rightly decline "you may draw")
    const src = s.put(me, r.card);
    const mine = s.faceDown(me, 'Rattleclaw Mystic');
    t.active = op; const theirs = s.faceDown(op, 'Den Protector'); t.active = me;
    const before = { hand: me.you.hand.length, src: Object.assign({}, src.counters) };
    s.faceUp(me, mine);
    const ex = r.mine;
    if (ex.draw != null) check(`${r.card}: your permanent turned face up: you draw ${ex.draw}`, me.you.hand.length - before.hand === ex.draw, me.you.hand.length - before.hand);
    if (ex.it) check(`${r.card}: the turned-up permanent gets ${JSON.stringify(ex.it)}`, Object.entries(ex.it).every(([k, v]) => (mine.counters[k] || 0) === v), mine.counters);
    if (ex.self) check(`${r.card}: it gets ${JSON.stringify(ex.self)}`, Object.entries(ex.self).every(([k, v]) => (src.counters[k] || 0) === v), src.counters);
    const h2 = me.you.hand.length, c2 = Object.assign({}, src.counters);
    s.faceUp(op, theirs);
    check(`${r.card}: an opponent's permanent turned face up ${r.theirs ? 'triggers it too' : 'does not trigger it'}`, r.theirs ? me.you.hand.length - h2 === r.theirs.draw : me.you.hand.length === h2 && JSON.stringify(src.counters || {}) === JSON.stringify(c2), { hand: me.you.hand.length - h2 });
    check(`${r.card}: no gap recorded`, !skipsOf(me, r.card).length, skipsOf(me, r.card));
  },
  // 701.40 manifest / 701.62 manifest dread / 701.58 cloak.
  manifest(r) {
    const s = scene([r.card, 'Grim Haruspex', 'Llanowar Elves', 'Shock'], ['Delver of Secrets']); const { me, op, t } = s;
    for (const n of (r.top || []).slice().reverse()) s.top(me, n);
    const fd0 = me.bf.filter(o => o.faceDown).length, gy0 = me.you.graveyard.length;
    if (r.how === 'cast') { const o = s.put(me, r.card, 'hand'); s.mana(me); if (r.aim) { const v = s.put(op, r.aim); me.pilot.chooseEnemyTargets = (g, c) => c.filter(x => x === v); } t.active = me; me.cast(o, me.castable(o, 'hand')); me.you.pool.length = 0; s.settle(); }
    else if (r.how === 'etb') s.put(me, r.card);
    else if (r.how === 'dies') { const o = s.put(me, r.card); me.move(o, 'graveyard'); s.settle(); }
    else if (r.how === 'trigger') { const o = s.put(me, r.card); const rec = o.def.triggers[r.trigger || 0]; me.queue.push({ src: o, rec, evt: { controller: r.opp ? 'opp' : 'you', opp: r.opp ? { game: op } : null } }); s.settle(); }
    const where = r.whose === 'op' ? op : me;
    const fds = where.bf.filter(o => o.faceDown);
    check(`${r.card}: ${r.n} face-down 2/2${r.n > 1 ? 's' : ''} ${r.whose === 'op' ? 'for the opponent' : ''} (${(r.top || []).slice(0, r.n).join(', ')})`, fds.length - (r.whose === 'op' ? 0 : fd0) === r.n && fds.every(o => (r.attached || s.pt(where, o) === '2/2') && o.def.name === 'face-down creature'), fds.map(o => o.faceDown.def.name + ' ' + s.pt(where, o)));
    if (r.real) check(`${r.card}: the face-down card is ${r.real}`, fds.some(o => o.faceDown.def.name === r.real), fds.map(o => o.faceDown.def.name));
    if (r.dread) check(`${r.card}: manifest dread: the other card goes to the graveyard`, me.you.graveyard.length - gy0 >= 1 && me.you.graveyard.some(c => (r.top || []).includes(c.def.name)), me.you.graveyard.map(c => c.def.name));
    if (r.attached) { const eq = me.bf.find(o => s.nameIs(o, r.card)); check(`${r.card}: attached to the manifested creature`, !!eq && !!eq.attachedTo && !!eq.attachedTo.faceDown, eq && eq.attachedTo && eq.attachedTo.def.name); }
    if (r.cloak) check(`${r.card}: cloaked, it has ward {2}`, fds.every(o => where.chars(o).keywords.has('ward')), fds.map(o => [...where.chars(o).keywords]));
    check(`${r.card}: no gap recorded`, !skipsOf(me, r.card).length, skipsOf(me, r.card));
  },
  // A manifested creature card is turned face up for its mana cost (701.40b); a manifested noncreature card can't be.
  manifestUp(r) {
    const s = scene([r.card], []); const { me } = s;
    s.top(me, r.card); const o = me.manifest(null, false); s.settle();
    const u = me.faceUpCost(o);
    if (r.cost) {
      check(`manifested ${r.card} is turned face up for ${r.cost}`, !!u && u.cost.raw === r.cost, u && u.cost);
      s.faceUp(me, o);
      check(`…and it is ${r.card} face up`, s.nameIs(o, r.card) && !o.faceDown, o.def.name);
    } else check(`manifested ${r.card} (not a creature card) can't be turned face up`, !u && me.faceUpOptions().every(x => x.obj !== o), u);
  },
  // 708.9: a face-down permanent leaving the battlefield is revealed: the card it really is goes there.
  leaves(r) {
    const s = scene([r.card], ['Murder']); const { me } = s;
    const o = s.faceDown(me, r.card);
    me.move(o, r.to); s.settle();
    check(`face-down ${r.card} put into ${r.to}: it is ${r.card} there, face up`, o.zone === r.to && s.nameIs(o, r.card) && !o.faceDown && o.def.name !== 'face-down creature', [o.zone, o.def.name]);
  },
  // The person's seat sees its own face-down cards (a private line); never an opponent's.
  privacy(r) {
    const s = scene([r.card], [r.theirs]); const { me, op, t } = s;
    const ops = []; const st = new Stream(t, { emit: x => ops.push(x) }, { human: 0 }); st.live = true; st.sync();
    s.faceDown(me, r.card); t.active = op; s.faceDown(op, r.theirs); t.active = me;
    st.sync(); st.flush();
    const pub = ops.filter(x => !x.private), priv = ops.filter(x => x.private);
    const strip = x => JSON.stringify(x, (k, v) => (k === 'real' || k === 'obj' ? undefined : v));
    check(`${r.card}: the person is told privately what their face-down creature is`, priv.some(x => x.type === 'facedown' && x.seat === 0 && x.card.name === r.card), priv.map(x => x.text));
    check(`${r.theirs}: the opponent's face-down card's name is in no line the person gets`, !ops.some(x => strip(x).includes(r.theirs)), ops.filter(x => strip(x).includes(r.theirs)).map(x => x.text));
    check(`${r.card}: and the public lines say only "face-down creature"`, !pub.some(x => strip(x).includes(r.card)), pub.filter(x => strip(x).includes(r.card)).map(x => x.text));
  },
  // "{5}: Transform target Incubator token you control" (P49's tail): the incubate keyword's sentence is read (form 'transform')
  // and the Incubator becomes its Phyrexian artifact creature back face, keeping its counters.
  incubator(r) {
    const s = scene([r.card], []); const { me } = s;
    const o = s.put(me, r.card); const inc = me.bf.find(x => /Incubator/.test(x.def.name));
    const rk = RKW.kw(o.def, 'incubate');
    check(`${r.card}: its incubate sentences are read, with "transform target Incubator token"`, !!rk && rk.forms.includes('transform'), RKW.unreadOf(o.def));
    check(`${r.card}: an Incubator with ${r.n} +1/+1 counters, not a creature`, !!inc && inc.counters['+1/+1'] === r.n && !me.isCreature(inc), inc && inc.counters);
    s.mana(me); const rec = o.def.activated[0], info = me.activatable(o, rec);
    me.pilot.chooseOwnTargets = (g, c) => c.filter(x => x === inc);
    me.activate(o, rec, info); me.you.pool.length = 0; s.settle();
    check(`${r.card}: transformed, it is a ${r.pt} artifact creature`, me.isCreature(inc) && s.pt(me, inc) === r.pt && inc.def.types.has('artifact'), [s.pt(me, inc), [...inc.def.types]]);
  },
  // A wording the reader leaves unread: the keyword is not run (no guess) and the card carries words:keyword:<name>.
  unread(r) {
    const s = scene([r.card], []); const { me } = s;
    const o = s.take(me, r.card);
    const un = RKW.unreadOf(o.def).map(([k]) => k);
    check(`${r.card}: ${r.kw} is left unread`, un.includes(r.kw), un);
    if (r.noFaceDown) { me.move(o, 'hand'); s.mana(me); check(`${r.card}: never cast face down`, !me.castable(o, 'facedown'), true); me.you.pool.length = 0; }
  },
};

for (const r of TABLE.rows) {
  console.log(`${r.card} [${r.variation}]`);
  try { KIND[r.kind](r); } catch (e) { check(`${r.card}: row ran`, false, e.stack.split('\n').slice(0, 3).join(' | ')); }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
