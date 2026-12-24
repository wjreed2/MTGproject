'use strict';
// K7c keyword abilities, implemented from the Comprehensive Rules rather than from the card data's spelled-out copies:
//   fabricate (702.123), mobilize (702.181), offspring (702.175), squad (702.157).
// cards.js `parse(def)` reads the keyword's number or cost and removes the card data's own records of it; Game#_entered and
// Game#combatPhase queue the triggers below (one per instance); Game#castable / #cast / the live driver handle the costs.
// `audit(def)` returns the reasons a card stays flagged: a wording not read, or a card no kernel scenario has played
// sentence by sentence yet (VERIFIED, scripts/sim-playtest-k7c-test.js).

const RK = require('./read/keyword');
/** Drop the card data's own records of keyword `k` (read/keyword.js ownCopy decides which those are). */
function strip(def, k) {
  const own = t => RK.ownCopy(k, t);
  for (const z of ['triggers', 'statics', 'activated', 'replacements']) def[z] = (def[z] || []).filter(r => r.keyword || !own((r.a && r.a.text) || ''));
  def.additional = (def.additional || []).filter(ac => !own(ac.text || ''));
  // T3: the lock is told the dropped data records are covered by the keyword (Marionette Master's 'Fabricate 3' filed as modes)
  if (RK.kw(def, k)) (def.abilities || []).forEach((a, i) => { if (a && a.kind !== 'static' && own((a && a.text) || '')) (def.rdKwSwap || (def.rdKwSwap = new Map())).set(i, null); });
}
const unread = (def, k) => { const r = def.rdKw && def.rdKw[k]; def.k7cUnread = (def.k7cUnread || []).concat(k + ': not read: ' + String((r && r.unread) || '').slice(0, 90)); };

/** cards.js castOptions → here (def.opt exists). Every wording is read/keyword.js's (P40): fields only here. */
function parse(def) {
  const kw = def.keywords;
  if (kw.has('fabricate')) { const r = RK.kw(def, 'fabricate'); if (r) def.fabricate = r.param; else unread(def, 'fabricate'); strip(def, 'fabricate'); }
  if (kw.has('mobilize')) {
    const r = RK.kw(def, 'mobilize');
    if (r) def.mobilize = r.param === 'X' ? { formula: r.formula } : { n: r.param }; else unread(def, 'mobilize');
    strip(def, 'mobilize');
  }
  if (kw.has('backup')) {
    const r = RK.kw(def, 'backup');
    strip(def, 'backup');
    if (r) def.backup = { ns: r.ns, grants: r.grants }; else unread(def, 'backup');
  }
  // Partner with [name] (702.124j): "When this permanent enters, target player may put [name] into their hand from their
  // library, then shuffle." (The deck-building half does nothing in play.)
  if (kw.has('partner with')) {
    const r = RK.kw(def, 'partner with');
    strip(def, 'partner with');
    if (r) def.partnerWith = r.name; else unread(def, 'partner with');
  }
  // Outlast [cost] (702.107a): "[Cost], {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery." Built here;
  // "Whenever you activate this creature's outlast ability" (Herald of Anafenza) is the event 'outlast' (Game#activate).
  if (kw.has('outlast')) {
    const r = RK.kw(def, 'outlast');
    strip(def, 'outlast');
    if (!r) unread(def, 'outlast');
    else def.activated.push({ a: { kind: 'activated', cost: { mana: r.cost, tap: true }, activation_limit: 'sorcery_only',
      effects: [{ op: 'put_counter', counter_kind: '+1/+1', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { or_self: true } }, text: 'Put a +1/+1 counter on this creature' }],
      text: `Outlast ${r.cost} (${r.cost}, {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery.)` }, idx: 'outlast', outlast: true });
    for (const t of def.triggers) if (RK.isOutlastTrigger(t.a.text)) t.a = Object.assign({}, t.a, { trigger: { event: 'outlast', subject: { or_self: true }, controller_scope: 'you' } });
  }
  // A granted outlast ("Other Sliver creatures you control have outlast {2}"): read/grant_keyword.js + Game#grantedAbilities.
  for (const k of ['offspring', 'squad']) if (kw.has(k)) strip(def, k);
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
    for (const o of made) o.endSac = true;   // the pilot may spend a token that is sacrificed at the end step anyway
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
    const make = () => { for (let i = 0; i < k; i++) if (!g.createToken(td, {})) break; require('./effects').plusTokens(g, 1); };   // T209: together (603.6a)
    if (g.enterTogether) g.enterTogether(make); else make();
    g.note(`    offspring: a 1/1 token copy of ${base.name}`);
  } };

// Squad [cost] (702.157a): "When this creature enters, if its squad cost was paid, create a token that's a copy of it for
// each time its squad cost was paid."
const SQUAD_REC = { a: { kind: 'triggered', trigger: { event: 'etb', controller_scope: 'you' }, effects: [], text: 'Squad — create a token copy of it for each time its squad cost was paid' }, idx: 'squad', keyword: true,
  run: (g, ctx) => {
    const s = ctx.src, { copyFace } = require('./cards'), n = ctx.evt.n;
    const td = copyFace(s.frontDef || require('./layers').own(s));
    const k = Math.min(n * g.tokenMultFor(td), 40);
    // T209: one event (603.6a): the copies enter together and each sees the others enter (Game#enterTogether)
    const make = () => { for (let i = 0; i < k; i++) if (!g.createToken(td, {})) break; require('./effects').plusTokens(g, n); };
    if (g.enterTogether) g.enterTogether(make); else make();
    g.note(`    squad: ${n} token cop${n === 1 ? 'y' : 'ies'} of ${td.name}`);
  } };

/** Game#_entered: the "when this enters" keyword triggers (Torpor Orb's lock checked by the caller). */
function entered(g, obj) {
  const d = obj.def, evt = n => ({ obj, controller: 'you', event: 'etb', entries: obj.bfEntries || 0, n });
  if (d.fabricate && !obj.neutered && g.hasKw(obj, 'fabricate')) g.queue.push({ src: obj, rec: FABRICATE_REC, evt: evt(d.fabricate) });
  // T37: granted fabricate instances (Cayth, Famed Mechanist's 'Other nontoken creatures you control have fabricate 1'): one trigger each (702.123b)
  if (!obj.neutered) for (const v of ((g.chars(obj).kwParam || {}).fabricate || [])) { if (typeof v === 'number' && v > 0) g.queue.push({ src: obj, rec: FABRICATE_REC, evt: evt(v) }); else g.skip(d.name, 'granted fabricate: its number not read'); }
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
  if (d.mobilize && !o.neutered && g.hasKw(o, 'mobilize')) g.atkKw({ src: o, rec: MOBILIZE_REC, evt: { obj: o, controller: 'you', event: 'attack', mobilize: d.mobilize } });
  // granted instances (Infantry Shield's "mobilize X, where X is its power": read/grant_keyword.js rd.mobilize), one trigger each
  if (g.hasKw(o, 'mobilize')) for (const v of ((g.chars(o).kwParam || {}).mobilize || [])) {   // (statics' rd.mobilize and grant mods' n)
    const m = v === 'power' ? { formula: 'its power' } : { n: v };
    g.atkKw({ src: o, rec: MOBILIZE_REC, evt: { obj: o, controller: 'you', event: 'attack', mobilize: m } });
  }
}

/** Cards whose keyword sentences (and every other sentence) a kernel scenario has played: scripts/sim-playtest-k7c-test.js. */
const VERIFIED = new Set([
  "Enduring Sliver",   // c5c34c: scripts/sim-part-c5-test.js (outlast {2} on a Sliver: a +1/+1 counter, tapped)
  // fabricate
  "Visionary Augmenter", "Angel of Invention", "Maulfist Squad", "Ambitious Aetherborn", "Marionette Apprentice", "Peema Outrider", "Weaponcraft Enthusiast", "Glint-Sleeve Artisan", "Iron League Steed", "Propeller Pioneer", "Highspire Artisan", "Accomplished Automaton", "Elegant Edgecrafters",
  "Cayth, Famed Mechanist",   // T37: its own fabricate and the one it grants: scripts/sim-part-t37-test.js
  // squad
  "Imperial Hullbreachers", "Wasteland Raider", "Ruthless Radrat", "Thrill-Kill Disciple", "Ultramarines Honour Guard", "Powder Ganger", "Sicarian Infiltrator",
  // offspring
  "Prosperous Bandit", "Iridescent Vinelasher", "Intrepid Rabbit", "Darkstar Augur", "Steampath Charger", "Agate Instigator",
  // partner with
  "Lore Weaver", "Ley Weaver", "Proud Mentor",
  // mobilize
  "Zurgo, Thunder's Decree",   // e2: scripts/sim-part-e2-test.js (mobilize 2, its end-step Warriors kept)
  // backup
  "Boon-Bringer Valkyrie", "Sigiled Sentinel", "Golden-Scale Aeronaut", "Redcap Heelslasher", "Fearless Skald", "Serpent-Blade Assailant",
  "Consuming Aetherborn", "Saiba Cryptomancer", "Cragsmasher Yeti", "Bola Slinger", "Scorn-Blade Berserker", "Conclave Sledge-Captain",
  // outlast
  "Ainok Bond-Kin", "Abzan Falconer", "Mer-Ek Nightblade", "Abzan Battle Priest", "Tuskguard Captain", "Longshot Squad", "Envoy of the Ancestors",
  "Herald of Anafenza", "Salt Road Patrol", "Disowned Ancestor",
  "Voice of Victory", "Dragonback Lancer", "Shock Brigade", "Dalkovan Packbeasts", "Nightblade Brigade", "Avenger of the Fallen", "Venerated Stormsinger", "Stadium Headliner",
  // T96: scripts/sim-playtest-k7c-test.js (three seats)
  "Alphinaud Leveilleur", "Pippin, Warden of Isengard", "Brallin, Skyshark Rider", "Frodo, Adventurous Hobbit", "Toothy, Imaginary Friend",
  "Coruscation Mage", "Starscape Cleric", "Tender Wildguide", "Zurgo Stormrender", "Bone-Cairn Butcher", "Archpriest of Shadows", "Guardian Scalelord",
  "Galadhrim Brigade", "Marionette Master",
  // T100: scripts/sim-playtest-k7c-test.js (three seats)
  "Space Marine Devastator", "Pawpatch Recruit", "Warren Warleader", "Endless Foot Assault", "Alisaie Leveilleur",
  // T209: squad paid twice, the copies entering together, each token's counters: scripts/sim-part-t209-test.js (three seats)
  "Securitron Squadron",
  // T211: offspring paid, the 1/1 token copy enters and its own enters trigger looks again: scripts/sim-part-t211-test.js (three seats)
  "Thundertrap Trainer",
  // T247: partner with Frodo (its controller searches Frodo into the hand): scripts/sim-part-t247-test.js (three seats)
  "Sam, Loyal Attendant",
  // T305: partner with Haldan (the target player, its controller, searches Haldan into the hand): scripts/sim-part-t305-test.js (three seats)
  "Pako, Arcane Retriever",
  // trip3: backup 1 on another creature (the counter; "can't be blocked by creatures with power 2 or less" / damage by toughness):
  // scripts/sim-part-trip3-test.js
  "Chomping Kavu", "Streetwise Negotiator",
  // trip3: partner with each other, cast from hand on either seat (its controller searches the other into the hand): scripts/sim-part-trip3-test.js
  "Blaring Captain", "Blaring Recruiter", "Finch Formation", "Enduring Bondwarden", "Trynn, Champion of Freedom", "Jenny Flint", "Regna, the Redeemer", "Hangar Scrounger", "Gloomfang Mauler",
  // c5c34c (top 20k leftovers): partner with, cast from hand (the target player, me, searches the partner into the hand; AI and person):
  // scripts/sim-part-c5-test.js (three seats)
  "Merry, Warden of Isengard", "Pir, Imaginative Rascal", "Shabraz, the Skyshark", "Evie Frye", "Okaun, Eye of Chaos", "Virtus the Veiled",
  "Cazur, Ruthless Stalker", "Ukkima, Stalking Shadow", "Kamber, the Plunderer",
  // e3e415: partner with Owen Grady, cast from hand (the target player, me, searches Owen into the hand): scripts/sim-part-trip3-test.js
  "Blue, Loyal Raptor",
  // c5c34c (rescan-0930): offspring paid (Steelburr: vigilance, op's noncreature spell counters; Splash Lasher: each enter trigger
  // taps and stuns its one target), backup onto Hill Giant (Woodwurm: look at 6, a Gray Ogre put; Bright-Palm: counters doubled,
  // the Ogre can't block), fabricate 2 then the attack pump (Cultivator), squad once then a combat-damage draw (Suppressor):
  // scripts/sim-part-c5-test.js
  "Steelburr Champion", "Splash Lasher", "Emergent Woodwurm", "Bright-Palm, Soul Awakener", "Cultivator of Blades", "Vanguard Suppressor",
  // c5c34c: partner with Pako, cast from hand (its controller searches Pako into the hand): scripts/sim-part-c5-test.js (three seats, two seats casting)
  "Haldan, Avid Arcanist",
  // T326: partner with Amy Pond, entering off suspend (its controller searches Amy Pond into the hand): scripts/sim-part-t326-test.js (three seats)
  "Rory Williams",
  // T326: partner with Khorvath Brightflame, cast from hand (its controller searches Khorvath into the hand): scripts/sim-part-t326-test.js (person and AI)
  "Sylvia Brightspear",
  // T326: partner with Sylvia Brightspear, its twin (the same scenario): scripts/sim-part-t326-test.js (person and AI)
  "Khorvath Brightflame",
  // T326: partner with Chakram Slinger (the data's spelled-out reminder dropped: read/keyword.js OWN): scripts/sim-part-t326-test.js (person and AI)
  "Chakram Retriever",
  // T326: partner with Evie Frye, cast from hand (its controller searches Evie into the hand): scripts/sim-part-t326-test.js (person and AI)
  "Jacob Frye",
  // e2: partner with Will Kenrith, a planeswalker cast from hand (its controller searches Will into the hand): scripts/sim-part-e2-test.js (person and AI)
  "Rowan Kenrith",
  // T326: partner with Virtus the Veiled, cast from hand (its controller searches Virtus into the hand): scripts/sim-part-t326-test.js (person and AI)
  "Gorm the Great",
  // T326: squad paid once (the data files its reminder as a kicker, read/cost.js), miracle, flying, vigilance: scripts/sim-part-t326-test.js (person and AI)
  "Zephyrim",
  // c5c34c: partner with Jenny Flint (person and AI), must be blocked, a Clue and a Food for a creature it damaged that dies: scripts/sim-part-c5-test.js
  "Madame Vastra",
  // c5c34c: partner with Nikara (person and AI), exiles another creature until it leaves, its power in +1/+1 counters: scripts/sim-part-c5-test.js
  "Yannik, Scavenging Sentinel",
  // T326: offspring paid (the 1/1 token copy and its own enters trigger), each card's other sentences: scripts/sim-part-t326-test.js (three seats)
  "Bushy Bodyguard", "Manifold Mouse", "Thornplate Intimidator", "Flowerfoot Swordmaster", "Rust-Shield Rampager",
  // T326: backup onto another creature, which gains the abilities below until end of turn and uses them: scripts/sim-part-t326-test.js (three seats)
  "Voldaren Thrillseeker", "Mirror-Style Master", "Death-Greeter's Champion", "Doomskar Warrior",
  // T326: mobilize 1 (the Warrior attacks, sacrificed at the end step); outlast, its own and the granted one: scripts/sim-part-t326-test.js (three seats)
  "Zurgo's Vanguard", "Reigning Victor", "Arcus Acolyte",
  // T326: partner with, cast from hand (person and AI: the partner searched into the hand), each card's other sentences: scripts/sim-part-t326-test.js
  "Rocksteady, Mutant Marauder", "Bebop, Skull & Crossbones", "Timin, Youthful Geist", "Rhoda, Geist Avenger", "Zndrsplt, Eye of Wisdom",
  "Owen Grady, Raptor Trainer", "Laurine, the Diversion", "Will Kenrith", "Nikara, Lair Scavenger", "Amy Pond", "Silvar, Devourer of the Free",
  // T326: squad paid (once / twice: the token copies), each card's other sentences: scripts/sim-part-t326-test.js (three seats)
  "Roadkill Rodney", "Gary Clone", "Arco-Flagellant",
  // T326: partner with Regna (person and AI); {B}, sacrifice X creatures (read/activated.js sac_x from the sacrifice's own text): draws X,
  // gains X, X counters: scripts/sim-part-t326-test.js
  "Krav, the Unredeemed",
]);
const KEYS = ['fabricate', 'mobilize', 'offspring', 'squad', 'backup', 'outlast', 'partner with'];
function audit(def) {
  const out = (def.k7cUnread || []).slice();
  const name = def.frontName || def.name;
  if (KEYS.some(k => def.keywords.has(k)) && !VERIFIED.has(name)) out.push('K7c keyword (' + KEYS.filter(k => def.keywords.has(k)).join(', ') + '): not yet verified by a kernel scenario');
  return out;
}

module.exports = { backupOp, partnerOp, parse, entered, attacks, audit, VERIFIED, FABRICATE_REC, MOBILIZE_REC, OFFSPRING_REC, SQUAD_REC };
