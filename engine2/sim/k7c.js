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
  if (kw.has('backup')) backupParse(def);
  // Partner with [name] (702.124j): "When this permanent enters, target player may put [name] into their hand from their
  // library, then shuffle." (The deck-building half does nothing in play.)
  if (kw.has('partner with')) {
    const nm = (String(kw.get('partner with') || '').trim() || printedLine(def, 'partner with') || '').replace(/\.$/, '').trim();
    strip(def, kwOwn('partner with'));
    def.statics = def.statics.filter(r => !/^partner with\b/i.test(String(r.a.text || '').trim()));
    if (nm) def.partnerWith = /^itself$/i.test(nm) ? (def.frontName || def.name) : nm;
    else def.k7cUnread = (def.k7cUnread || []).concat('partner with: name not read');
  }
  // Outlast [cost] (702.107a): "[Cost], {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery." Built here;
  // "Whenever you activate this creature's outlast ability" (Herald of Anafenza) is the event 'outlast' (Game#activate).
  if (kw.has('outlast')) {
    const raw = String(kw.get('outlast') || '').trim() || printedLine(def, 'outlast') || '';
    const cost = /^((?:\{[^}]+\})+)$/.exec(raw.replace(/\s+/g, ''));
    strip(def, kwOwn('outlast'));
    if (!cost) def.k7cUnread = (def.k7cUnread || []).concat('outlast: cost not read: ' + raw);
    else def.activated.push({ a: { kind: 'activated', cost: { mana: cost[1].toUpperCase(), tap: true }, activation_limit: 'sorcery_only',
      effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { or_self: true } }, text: 'Put a +1/+1 counter on this creature' }],
      text: `Outlast ${cost[1]} (${cost[1]}, {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery.)` }, idx: 'outlast', outlast: true });
    for (const r of def.triggers) if (/^whenever you activate this creature'?s outlast ability\b/i.test(String(r.a.text || '').trim())) r.a = Object.assign({}, r.a, { trigger: { event: 'outlast', subject: { or_self: true }, controller_scope: 'you' } });
  }
  // A granted outlast ("Other Sliver creatures you control have outlast {2}"): not modelled.
  if (/\b(?:have|has) outlast\b/i.test(String(def.text || ''))) def.k7cUnread = (def.k7cUnread || []).concat('granted outlast ("… have outlast"): not modelled');
  for (const k of ['offspring', 'squad']) {
    if (!kw.has(k)) continue;
    // "create that many tokens that are copies of it" / "create a 1/1 token copy of it": the trigger is the keyword's own.
    const own = new RegExp('^\\s*' + k + '\\b|^when this creature enters, (?:if its offspring cost was paid, )?create (?:a 1/1 token copy of it|that many tokens that are copies of it)', 'i');
    strip(def, own);
  }
}

const normLine = t => String(t || '').replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
/**
 * Backup N (702.165a): "When this creature enters, put N +1/+1 counters on target creature. If that's another creature, it
 * also gains the non-backup abilities of this creature printed below this one until end of turn." Read from the printed
 * text: each line below the backup line is a keyword line (each word a keyword of the card), or one of the card's own
 * triggered or activated abilities (its record in the card data). Anything else (a static ability) is not granted by the
 * kernel: the card is flagged. Several instances on one line (Conclave Sledge-Captain) each grant the lines below.
 */
function backupParse(def) {
  const lines = String(def.faceText || def.text || '').split('\n');
  const i = lines.findIndex(l => /^\s*backup \d+/i.test(l));
  strip(def, kwOwn('backup'));
  if (i < 0) { def.k7cUnread = (def.k7cUnread || []).concat('backup: line not read'); return; }
  const ns = [...lines[i].replace(/\([^)]*\)/g, '').matchAll(/\bbackup (\d+)/gi)].map(m => +m[1]);
  const grants = { kws: [], trig: [], acts: [] }, unread = [];
  for (const raw of lines.slice(i + 1)) {
    const line = normLine(raw);
    if (!line) continue;
    const words = line.split(/,\s*/);
    if (words.every(w => def.keywords.has(w))) { grants.kws.push(...words); continue; }
    const same = r => { const t = normLine(r.a && r.a.text); return t === line || t.replace(/^[a-z' -]+ — /, '') === line.replace(/^[a-z' -]+ — /, ''); };
    const tr = def.triggers.find(same), ac = def.activated.find(same);
    if (tr) grants.trig.push(tr); else if (ac) grants.acts.push(ac); else unread.push(raw.replace(/\s*\([^)]*\)/g, '').trim());
  }
  def.backup = { ns, grants };
  if (unread.length) def.k7cUnread = (def.k7cUnread || []).concat('backup: granting this ability is not modelled: ' + unread.join(' / ').slice(0, 90));
}
function backupRec(def, n) {
  return { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [{ op: 'backup', n, grants: def.backup.grants, text: `put ${n} +1/+1 counter${n === 1 ? '' : 's'} on target creature` }],
    text: `Backup ${n} — put ${n} +1/+1 counter${n === 1 ? '' : 's'} on target creature; if that's another creature, it gains the abilities below until end of turn` }, idx: 'backup', keyword: true,
    check: g => { const { legalTarget } = require('./effects'); return g.bf.concat(g.foreignBf()).some(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && legalTarget(g, o)); } };
}
/** effects.js OPS.backup (announced: the target is chosen as the trigger goes on the stack). */
function backupOp(g, e, ctx, chosen, legalTarget) {
  const src = ctx.src;
  const cands = () => g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && (o.home || g).isCreature(o) && legalTarget(g, o));
  const picks = chosen(g, e, ctx, () => { const c = cands(); return c.length ? g.pilot.chooseCreatures(g, c, 1, 'backup', ctx) : []; });
  if (ctx.announcing) return false;
  const o = picks[0];
  if (!o || o.zone !== 'battlefield') return false;
  const h = o.home || g;
  h.addCounter(o, '+1/+1', e.n);
  g.note(`    backup ${e.n}: ${e.n} +1/+1 counter${e.n === 1 ? '' : 's'} on ${o.def.name}`);
  if (o === src) return true;
  const G = e.grants, now = g.table ? g.table.turnId() : g.turnKey, entry = o.bfEntries || 0, got = [];
  for (const k of G.kws) { h.addMod(o, { kw: k, until: 'eot' }); got.push(k); }
  for (const r of G.trig) { (o.gained = o.gained || []).push({ event: r.a.trigger.event, rec: Object.assign({}, r, { granted: true }), until: now, entry, by: g }); got.push('"' + String(r.a.text || '').slice(0, 50) + '"'); }
  for (const r of G.acts) { o.gainedActs = (o.gainedActs || []).concat([Object.assign({}, r, { granted: true, until: now, entry, idx: 'backup:' + r.idx })]); got.push('"' + String(r.a.text || '').slice(0, 50) + '"'); }
  h.dirty();
  if (got.length) g.note(`    ${o.def.name} gains ${got.join(', ')} until end of turn`);
  return true;
}

function partnerRec(name) {
  const text = `target player may put ${name} into their hand from their library, then shuffle`;
  return { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [{ op: 'partner_with', name, target: { who: 'target_player', n_targets: 1 }, text }], text: `Partner with ${name} — ${text}` }, idx: 'partner with', keyword: true };
}
/** effects.js OPS.partner_with: the player chosen as it went on the stack (runList set who / thatOpp) may take the card. */
function partnerOp(g, e, ctx) {
  if (ctx.announcing) return false;
  const p = e.target && e.target.who === 'you' ? g : (g.thatOpp && !g.thatOpp.dead ? g.thatOpp.game : null);
  if (!p || p.eliminated) return false;
  const card = p.you.library.find(o => (o.def.frontName || o.def.name) === e.name || o.def.name === e.name);
  const yes = card && (p.pilot.choosePartnerWith ? p.pilot.choosePartnerWith(p, e.name, card) : true);
  if (yes) { p.move(card, 'hand'); p.note(`    ${p.name} reveals ${e.name} and puts it into their hand`); }
  else p.note(`    ${p.name} ${card ? 'does not take' : 'has no'} ${e.name}${card ? '' : ' in their library'}`);
  p.shuffle(p.you.library);
  return true;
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
    const base = copyFace(s.frontDef || require('./layers').own(s));
    const td = base._offspring1 || (base._offspring1 = Object.assign(Object.create(base), { basePower: 1, baseToughness: 1, hasPT: true }));
    const k = Math.min(g.tokenMultFor(td), 40);
    for (let i = 0; i < k; i++) if (!g.createToken(td, {})) break;
    g.note(`    offspring: a 1/1 token copy of ${base.name}`);
  } };

// Squad [cost] (702.157a): "When this creature enters, if its squad cost was paid, create a token that's a copy of it for
// each time its squad cost was paid."
const SQUAD_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Squad — create a token copy of it for each time its squad cost was paid' }, idx: 'squad', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, { copyFace } = require('./cards'), n = ctx.evt.n;
    const td = copyFace(s.frontDef || require('./layers').own(s));
    const k = Math.min(n * g.tokenMultFor(td), 40);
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
  if (d.partnerWith && !obj.neutered) g.queue.push({ src: obj, rec: partnerRec(d.partnerWith), evt: evt(0) });
  // Backup: one trigger per instance; 603.3d — with no creature to target it is not put on the stack (the creature itself is one).
  if (d.backup && !obj.neutered) for (const n of d.backup.ns) g.queue.push({ src: obj, rec: backupRec(d, n), evt: evt(n) });
}
/** Game#combatPhase: each declared attacker's "whenever this creature attacks" keyword triggers. */
function attacks(g, o) {
  const d = o.def;
  if (d.mobilize && !o.neutered && g.hasKw(o, 'mobilize')) g.queue.push({ src: o, rec: MOBILIZE_REC, evt: { obj: o, controller: 'you', event: 'attack', mobilize: d.mobilize } });
  // granted instances (Infantry Shield's "mobilize X, where X is its power": read/grant_keyword.js rd.mobilize), one trigger each
  if (g.hasKw(o, 'mobilize')) for (const v of ((g.chars(o).kwParam || {}).mobilize || [])) {   // (statics' rd.mobilize and grant mods' n)
    const m = v === 'power' ? { formula: 'its power' } : { n: v };
    g.queue.push({ src: o, rec: MOBILIZE_REC, evt: { obj: o, controller: 'you', event: 'attack', mobilize: m } });
  }
}

/** Cards whose keyword sentences (and every other sentence) a kernel scenario has played: scripts/sim-playtest-k7c-test.js. */
const VERIFIED = new Set([
  // fabricate
  "Visionary Augmenter", "Angel of Invention", "Maulfist Squad", "Ambitious Aetherborn", "Marionette Apprentice", "Peema Outrider", "Weaponcraft Enthusiast", "Glint-Sleeve Artisan", "Iron League Steed", "Propeller Pioneer", "Highspire Artisan", "Accomplished Automaton", "Elegant Edgecrafters",
  // squad
  "Imperial Hullbreachers", "Wasteland Raider", "Ruthless Radrat", "Thrill-Kill Disciple", "Ultramarines Honour Guard", "Powder Ganger", "Sicarian Infiltrator",
  // offspring
  "Prosperous Bandit", "Iridescent Vinelasher", "Intrepid Rabbit", "Darkstar Augur", "Steampath Charger", "Agate Instigator",
  // partner with
  "Lore Weaver", "Ley Weaver", "Proud Mentor",
  // mobilize
  // backup
  "Boon-Bringer Valkyrie", "Sigiled Sentinel", "Golden-Scale Aeronaut", "Redcap Heelslasher", "Fearless Skald", "Serpent-Blade Assailant",
  "Consuming Aetherborn", "Saiba Cryptomancer", "Cragsmasher Yeti", "Bola Slinger", "Scorn-Blade Berserker", "Conclave Sledge-Captain",
  // outlast
  "Ainok Bond-Kin", "Abzan Falconer", "Mer-Ek Nightblade", "Abzan Battle Priest", "Tuskguard Captain", "Longshot Squad", "Envoy of the Ancestors",
  "Herald of Anafenza", "Salt Road Patrol", "Disowned Ancestor",
  "Voice of Victory", "Dragonback Lancer", "Shock Brigade", "Dalkovan Packbeasts", "Nightblade Brigade", "Avenger of the Fallen", "Venerated Stormsinger", "Stadium Headliner",
]);
const KEYS = ['fabricate', 'mobilize', 'offspring', 'squad', 'backup', 'outlast', 'partner with'];
function audit(def) {
  const out = (def.k7cUnread || []).slice();
  const name = def.frontName || def.name;
  if (KEYS.some(k => def.keywords.has(k)) && !VERIFIED.has(name)) out.push('K7c keyword (' + KEYS.filter(k => def.keywords.has(k)).join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { backupOp, partnerOp, parse, entered, attacks, audit, VERIFIED, FABRICATE_REC, MOBILIZE_REC, OFFSPRING_REC, SQUAD_REC };
