'use strict';
// K7c keyword abilities, implemented from the Comprehensive Rules rather than from the card data's spelled-out copies:
//   fabricate (702.123), mobilize (702.181), offspring (702.175), squad (702.157).
// cards.js `parse(def)` reads the keyword's number or cost and removes the card data's own records of it; Game#_entered and
// Game#combatPhase queue the triggers below (one per instance); Game#castable / #cast / the live driver handle the costs.
// `audit(def)` returns the reasons a card stays flagged: a wording not read, or a card no kernel scenario has played
// sentence by sentence yet (VERIFIED, scripts/sim-playtest-k7c-test.js).

const kwOwn = k => new RegExp('^\\s*' + k + '\\b', 'i');
/** Drop the card data's own records of keyword `k` (any record whose text starts with it). */
function strip(def, re) {
  for (const k of ['triggers', 'statics', 'activated', 'replacements']) def[k] = (def[k] || []).filter(r => r.keyword || !re.test(String((r.a && r.a.text) || '').trim()));
  def.additional = (def.additional || []).filter(ac => !re.test(String(ac.text || '').trim()));
}
const num = v => { const s = String(v == null ? '' : v).trim(); return /^\d+$/.test(s) ? +s : null; };
/** The keyword's printed line ("Mobilize X, where X is …"), its reminder text removed. */
function printedLine(def, k) {
  const m = new RegExp('(?:^|\\n)\\s*' + k + '\\b([^\\n]*)', 'i').exec(String(def.faceText || def.text || ''));
  return m ? m[1].replace(/\s*\([^)]*\)?/g, '').trim() : null;
}

/** cards.js castOptions → here (def.opt exists). */
function parse(def) {
  const kw = def.keywords;
  if (kw.has('fabricate')) {
    const n = num(kw.get('fabricate')) != null ? num(kw.get('fabricate')) : num(printedLine(def, 'fabricate'));
    if (n != null) def.fabricate = n; else def.k7cUnread = (def.k7cUnread || []).concat('fabricate: number not read');
    strip(def, kwOwn('fabricate'));
  }
  if (kw.has('mobilize')) {
    const line = printedLine(def, 'mobilize') || String(kw.get('mobilize') || '');
    const n = num(kw.get('mobilize')) != null ? num(kw.get('mobilize')) : num(line);
    const xm = /^x,\s*where x is (.+?)\.?$/i.exec(line);
    if (n != null) def.mobilize = { n };
    else if (xm) def.mobilize = { formula: xm[1] };
    else def.k7cUnread = (def.k7cUnread || []).concat('mobilize: number not read');
    strip(def, kwOwn('mobilize'));
  }
  for (const k of ['offspring', 'squad']) {
    if (!kw.has(k)) continue;
    // "create that many tokens that are copies of it" / "create a 1/1 token copy of it": the trigger is the keyword's own.
    const own = new RegExp('^\\s*' + k + '\\b|^when this creature enters, (?:if its offspring cost was paid, )?create (?:a 1/1 token copy of it|that many tokens that are copies of it)', 'i');
    strip(def, own);
  }
}

/** The person / AI choice for fabricate: 'counters' or 'tokens'. */
function servoEffect(n) {
  return { op: 'create_token', n: { kind: 'fixed', value: n }, token: { name: 'Servo', types: 'Artifact Creature — Servo', pt: '1/1', colors: [] },
    target: { who: 'you' }, text: `create ${n} 1/1 colorless Servo artifact creature token${n === 1 ? '' : 's'}` };
}
function warriorEffect(n) {
  return { op: 'create_token', n: { kind: 'fixed', value: n }, token: { name: 'Warrior', types: 'Creature — Warrior', pt: '1/1', colors: ['R'] },
    target: { who: 'you' }, text: `create ${n} tapped and attacking 1/1 red Warrior creature token${n === 1 ? '' : 's'}` };
}
const onSame = (src, evt) => !!src && src.zone === 'battlefield' && (src.bfEntries || 0) === (evt.entries || 0);

// Fabricate N (702.123a): "When this permanent enters, you may put N +1/+1 counters on it. If you don't, create N 1/1
// colorless Servo artifact creature tokens." Chosen as it resolves; if the permanent has left (or is a new object) no
// counters can be put on it, so the tokens are made (702.123a ruling).
const FABRICATE_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Fabricate — when this permanent enters, put N +1/+1 counters on it or create N 1/1 Servos' }, idx: 'fabricate', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, n = ctx.evt.n, on = onSame(s, ctx.evt);
    const pick = on ? (g.pilot.chooseFabricate ? g.pilot.chooseFabricate(g, s, n) : 'counters') : 'tokens';
    if (pick === 'counters') { (s.home || g).addCounter(s, '+1/+1', n); g.note(`    fabricate ${n}: ${n} +1/+1 counter${n === 1 ? '' : 's'} on ${s.def.name}`); return; }
    g.note(`    fabricate ${n}: ${n} Servo${n === 1 ? '' : 's'}${on ? '' : ` (${s.def.name} is gone)`}`);
    require('./effects').run(g, [servoEffect(n)], { src: s, evt: ctx.evt });
  } };

// Mobilize N (702.181a): "Whenever this creature attacks, create N tapped and attacking 1/1 red Warrior creature tokens.
// Sacrifice them at the beginning of the next end step." Mobilize X: X counted as it resolves. Each token attacks the
// player its controller chooses (508.4; pilot.chooseTokenDefender, the person is asked when more than one is alive).
const MOBILIZE_REC = { a: { kind: 'triggered', trigger: { event: 'attack', controller_scope: 'you' }, effects: [], text: 'Mobilize — create N tapped and attacking 1/1 red Warriors; sacrifice them at the next end step' }, idx: 'mobilize', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, m = ctx.evt.mobilize;
    let n = m.n;
    if (n == null) { n = require('./filter').quantity(g, { kind: 'variable', formula: m.formula }, { src: s }, null); if (n == null) { g.skip(s.def.name, 'mobilize X not read: ' + m.formula); return; } }
    if (!(n > 0) || !g.combat) return;
    const E = require('./effects'), c = { src: s, evt: ctx.evt };
    E.run(g, [warriorEffect(n)], c);
    const made = (c.last || []).filter(o => o.zone === 'battlefield');
    const living = g.livingOpps ? g.livingOpps() : [];
    for (const o of made) {
      if (!g.attackPlan || living.length < 2) continue;
      const dflt = g.attackPlan.get(o) || g.attackPlan.get(s) || living[0];
      const p = g.pilot.chooseTokenDefender ? g.pilot.chooseTokenDefender(g, o, living, dflt) : dflt;
      if (p && !p.dead && p !== g.attackPlan.get(o)) { g.attackPlan.set(o, p); if (g.noteDefending) g.noteDefending(o); }
    }
    if (!made.length) return;
    E.later(g, { src: s }, 'end', () => { for (const o of made) if (o.zone === 'battlefield' && (o.home || g) === g) g.sacrifice(o); else if (o.zone === 'battlefield') (o.home).sacrifice(o); });
  } };

// Offspring [cost] (702.175a): "When this permanent enters, if its offspring cost was paid, create a token that's a copy of
// it, except it's 1/1." The copy uses its copiable values as it last existed on the battlefield (707.2, 608.2h).
const OFFSPRING_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Offspring — create a 1/1 token copy of it' }, idx: 'offspring', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, { copyFace } = require('./cards');
    const base = copyFace(s.frontDef || s.def);
    const td = base._offspring1 || (base._offspring1 = Object.assign(Object.create(base), { basePower: 1, baseToughness: 1, hasPT: true }));
    const k = Math.min(g.rules().tokenMult, 40);
    for (let i = 0; i < k; i++) if (!g.createToken(td, {})) break;
    g.note(`    offspring: a 1/1 token copy of ${base.name}`);
  } };

// Squad [cost] (702.157a): "When this creature enters, if its squad cost was paid, create a token that's a copy of it for
// each time its squad cost was paid."
const SQUAD_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Squad — create a token copy of it for each time its squad cost was paid' }, idx: 'squad', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, { copyFace } = require('./cards'), n = ctx.evt.n;
    const td = copyFace(s.frontDef || s.def);
    const k = Math.min(n * g.rules().tokenMult, 40);
    for (let i = 0; i < k; i++) if (!g.createToken(td, {})) break;
    g.note(`    squad: ${n} token cop${n === 1 ? 'y' : 'ies'} of ${td.name}`);
  } };

/** Game#_entered: the "when this enters" keyword triggers (Torpor Orb's lock checked by the caller). */
function entered(g, obj) {
  const d = obj.def, evt = n => ({ obj, controller: 'you', event: 'etb', entries: obj.bfEntries || 0, n });
  if (d.fabricate && !obj.neutered && g.hasKw(obj, 'fabricate')) g.queue.push({ src: obj, rec: FABRICATE_REC, evt: evt(d.fabricate) });
  // 702.175a / 702.157a: an intervening "if" — paid as this object was cast (a later blink is a new object: nothing paid).
  if (obj.offspringPaid && !obj.neutered) g.queue.push({ src: obj, rec: OFFSPRING_REC, evt: evt(1) });
  if (obj.squadPaid > 0 && !obj.neutered) g.queue.push({ src: obj, rec: SQUAD_REC, evt: evt(obj.squadPaid) });
  obj.offspringPaid = false; obj.squadPaid = 0;
}
/** Game#combatPhase: each declared attacker's "whenever this creature attacks" keyword triggers. */
function attacks(g, o) {
  const d = o.def;
  if (d.mobilize && !o.neutered && g.hasKw(o, 'mobilize')) g.queue.push({ src: o, rec: MOBILIZE_REC, evt: { obj: o, controller: 'you', event: 'attack', mobilize: d.mobilize } });
}

/** Cards whose keyword sentences (and every other sentence) a kernel scenario has played: scripts/sim-playtest-k7c-test.js. */
const VERIFIED = new Set([
  // fabricate
  "Visionary Augmenter", "Angel of Invention", "Maulfist Squad", "Ambitious Aetherborn", "Marionette Apprentice", "Peema Outrider", "Weaponcraft Enthusiast", "Glint-Sleeve Artisan", "Iron League Steed", "Propeller Pioneer", "Highspire Artisan", "Accomplished Automaton", "Elegant Edgecrafters",
  // squad
  "Imperial Hullbreachers", "Wasteland Raider", "Ruthless Radrat", "Thrill-Kill Disciple", "Ultramarines Honour Guard", "Powder Ganger", "Sicarian Infiltrator",
  // offspring
  "Prosperous Bandit", "Iridescent Vinelasher", "Intrepid Rabbit", "Darkstar Augur", "Steampath Charger", "Agate Instigator",
  // mobilize
  "Voice of Victory", "Dragonback Lancer", "Shock Brigade", "Dalkovan Packbeasts", "Nightblade Brigade", "Avenger of the Fallen", "Venerated Stormsinger",
]);
const KEYS = ['fabricate', 'mobilize', 'offspring', 'squad'];
function audit(def) {
  const out = (def.k7cUnread || []).slice();
  const name = def.frontName || def.name;
  if (KEYS.some(k => def.keywords.has(k)) && !VERIFIED.has(name)) out.push('K7c keyword (' + KEYS.filter(k => def.keywords.has(k)).join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { parse, entered, attacks, audit, VERIFIED, FABRICATE_REC, MOBILIZE_REC, OFFSPRING_REC, SQUAD_REC };
