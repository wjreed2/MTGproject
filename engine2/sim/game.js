'use strict';
// engine2/sim — the goldfish kernel: one player ("you") against three silent opponents.
//
// Runs entirely from CardIR (no oracle-text regex on cards; the only text read is the
// IR's own anchored residue via filter.js). There is no stack: with no opposing actions,
// triggers resolve FIFO as soon as the current action finishes. Anything the kernel
// cannot execute is skipped and recorded in `game.skips` — never guessed.
//
// The kernel makes no decisions. Every choice goes through `pilot` (see pilot.js), and
// every state change is narrated through `note()` — the seam a future tabletop UI or a
// human pilot plugs into.

const { parseCost, cloneCost, parseProduced, planPayment } = require('./mana');
const { tokenDef, KEYWORDS_MODELLED, KEYWORDS_MOOT } = require('./cards');
const F = require('./filter');
const effects = require('./effects');

const START_LIFE = 40, OPPONENTS = 3, MAX_HAND = 7;
const MAX_PERMANENTS = 4000, MAX_TRIGGERS_PER_FLUSH = 20000;
const STATIC_OPS = new Set(['pump', 'grant_keyword', 'set_pt', 'cost_reduction']);
// Static ops that cannot change a goldfish result (they only constrain or inform).
const STATIC_MOOT = new Set(['restriction', 'cost_increase', 'reveal', 'look_at']);

class Game {
  constructor(deck, opts) {
    this.opts = Object.assign({ maxTurns: 20, interaction: 'hold', trace: false }, opts);
    this.rng = this.opts.rng || Math.random;
    this.pilot = this.opts.pilot;
    this.identity = deck.identity || 'C';
    this.chosenType = deck.chosenType || null;
    this.uid = 0; this.epoch = 0; this._cache = { epoch: -1 };
    this.turn = 0; this.phase = 'setup'; this.over = false; this.won = false; this.winTurn = null; this.winReason = null;
    this.skips = new Map(); this.audited = new Set(); this.log = [];
    this.queue = []; this.endStep = []; this.extraCombats = 0; this.combat = null;
    this.stats = { damageByTurn: [], castByTurn: [], manaSpentByTurn: [], mulligans: 0, commanderTurn: null };
    this.you = { life: START_LIFE, library: [], hand: [], battlefield: [], graveyard: [], exile: [], command: [],
      pool: [], landsPlayed: 0, landPlays: 1, commanderCasts: 0, extraTurns: 0, noMaxHand: false, spellsThisTurn: 0 };
    this.opps = [];
    for (let i = 0; i < OPPONENTS; i++) this.opps.push({ i, life: START_LIFE, poison: 0, cmdDmg: 0, library: 99 - 7, dead: false });
    for (const def of deck.defs) this.you.library.push(this.newObj(def, 'library'));
    this.commander = deck.commander ? this.newObj(deck.commander, 'command') : null;
    if (this.commander) { this.commander.isCommander = true; this.you.command.push(this.commander); }
  }

  // ── bookkeeping ───────────────────────────────────────────────────────────
  get bf() { return this.you.battlefield; }
  newObj(def, zone) {
    return { id: ++this.uid, def, zone, tapped: false, sick: false, counters: null, damage: 0, mods: null,
      attachedTo: null, isToken: !!def.isToken, isCommander: false, attacking: false, used: null, playableUntil: 0 };
  }
  dirty() { this.epoch++; }
  note(text) { if (this.opts.trace) this.log.push({ turn: this.turn, phase: this.phase, text }); }
  skip(name, reason) {
    let s = this.skips.get(name);
    if (!s) this.skips.set(name, (s = new Set()));
    s.add(reason);
  }
  shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }

  // ── characteristics (continuous effects) ──────────────────────────────────
  _refresh() {
    if (this._cache.epoch === this.epoch) return this._cache;
    const c = this._cache = { epoch: this.epoch, chars: new Map(), cont: null, sources: null, trig: null, statics: null };
    c.trig = this.bf.filter(o => o.def.triggers.length);
    c.statics = this.bf.filter(o => o.def.statics.length);
    return c;
  }
  continuous() {
    const c = this._refresh();
    if (c.cont) return c.cont;
    const out = c.cont = [];
    for (const src of c.statics) for (const rec of src.def.statics) {
      const a = rec.a;
      for (const e of a.effects || []) {
        if (e.op !== 'pump' && e.op !== 'grant_keyword' && e.op !== 'set_pt') continue;
        const filter = a.applies_to || (e.target && e.target.object) || null;
        // "this creature gets…" with no filter: applies to the source itself.
        out.push({ src, e, filter, self: !filter });
      }
    }
    return out;
  }
  chars(obj) {
    const c = this._refresh();
    let ch = c.chars.get(obj.id);
    if (ch) return ch;
    const d = obj.def;
    ch = { power: d.basePower || 0, toughness: d.baseToughness || 0, keywords: new Set(d.keywords.keys()) };
    c.chars.set(obj.id, ch);                                   // set early: guards recursion from count-based statics
    if (obj.zone !== 'battlefield') return ch;
    const plus = obj.counters ? (obj.counters['+1/+1'] || 0) - (obj.counters['-1/-1'] || 0) : 0;
    const ctx = { src: null };
    for (const ce of this.continuous()) {
      const { src, e } = ce;
      if (ce.self ? src !== obj : !F.matches(this, ce.filter, obj, src, null, { basePT: true })) continue;
      if (e.condition) { ctx.src = src; if (F.condition(this, e.condition, ctx) !== true) continue; }
      ctx.src = src;
      if (e.op === 'grant_keyword') { if (e.keyword) ch.keywords.add(String(e.keyword).toLowerCase()); continue; }
      if (e.op === 'set_pt') {
        if (src !== obj || !e.n) continue;
        const v = F.quantity(this, e.n, ctx, null);
        if (v == null) continue;
        const defines = (d.ir && d.ir.faces[0].cdf && d.ir.faces[0].cdf.defines) || 'power and toughness';
        if (/power/i.test(defines) && d.basePower == null) ch.power = v;
        if (/toughness/i.test(defines) && d.baseToughness == null) ch.toughness = v;
        continue;
      }
      if (!e.pump) continue;
      let k = 1;
      if (e.n) { k = F.quantity(this, e.n, ctx, 1); if (k == null || !Number.isFinite(k)) continue; }
      ch.power += e.pump.p * k; ch.toughness += e.pump.t * k;
    }
    ch.power += plus; ch.toughness += plus;
    if (obj.mods) for (const m of obj.mods) { ch.power += m.p || 0; ch.toughness += m.t || 0; if (m.kw) ch.keywords.add(m.kw); }
    return ch;
  }
  hasKw(obj, kw) { return this.chars(obj).keywords.has(kw); }
  /** Is this object a creature right now? (Gods are not until their devotion is met.) */
  isCreature(obj) {
    const d = obj.def;
    if (!d.isCreature) return false;
    if (d.notCreatureWhile && obj.zone === 'battlefield') return F.condition(this, d.notCreatureWhile, { src: obj }) === false;
    return true;
  }

  // Record everything on a card the kernel does not model, once per game.
  audit(obj) {
    const d = obj.def;
    if (this.audited.has(d.name)) return;
    this.audited.add(d.name);
    if (d.isToken) { if (d.unmodelledText) this.skip(d.name + ' token', 'token ability: ' + d.unmodelledText); return; }
    if (d.noIR) { this.skip(d.name, 'no card semantics — played as a blank card'); return; }
    for (const k of d.keywords.keys()) if (!KEYWORDS_MODELLED.has(k) && !KEYWORDS_MOOT.has(k)) this.skip(d.name, 'keyword: ' + k);
    if (d.otherFaces.length) this.skip(d.name, 'other face(s) not played');
    if (d.types.has('planeswalker')) this.skip(d.name, 'planeswalker loyalty abilities');
    if (d.subtypes.includes('Saga')) this.skip(d.name, 'saga chapters');
    if (d.subtypes.includes('Vehicle')) this.skip(d.name, 'vehicle (never crewed)');
    for (const rec of d.replacements) if (!this._simpleReplacement(rec) && !(d.isLand && /enters? (the battlefield )?tapped/i.test(rec.a.text || ''))) this.skip(d.name, 'replacement effect: ' + (rec.a.text || '').slice(0, 80));
    for (const r of d.restrictions) if (r.kind === 'cast_only_if') this.skip(d.name, 'cast restriction: ' + r.text);
    if (!d.isPermanent) return;
    for (const rec of d.statics) {
      for (const e of rec.a.effects || []) {
        if (/no maximum hand size/i.test((e.text || '') + (rec.a.text || ''))) continue;
        if (STATIC_MOOT.has(e.op) || (e.op === 'restriction' && d.notCreatureWhile)) continue;
        if (e.condition && F.condition(this, e.condition, { src: obj }) === null) { this.skip(d.name, 'static condition: ' + e.condition.text); continue; }
        if (!STATIC_OPS.has(e.op)) this.skip(d.name, 'static ' + e.op + ': ' + (e.text || rec.a.text || '').slice(0, 80));
        else if (e.op === 'pump' && !e.pump) this.skip(d.name, 'static pump with a formula: ' + (e.text || rec.a.text || '').slice(0, 80));
        else if (e.op === 'pump' && e.n && e.n.kind === 'variable' && F.quantity(this, e.n, { src: obj }, null) == null) this.skip(d.name, 'static pump with a formula: ' + (e.n.formula || '').slice(0, 80));
      }
    }
  }
  _simpleReplacement(rec) {
    const ev = String((rec.a.replaces && rec.a.replaces.event) || '').toLowerCase();
    const effs = rec.a.effects || [];
    return /etb|enter/.test(ev) && effs.length > 0 && effs.every(e => (e.op === 'put_counter' && (!e.target || !e.target.object || e.target.object.or_self)) || e.op === 'tap');
  }

  // ── zones ─────────────────────────────────────────────────────────────────
  _remove(obj) {
    const arr = this.you[obj.zone];
    if (arr) { const i = arr.indexOf(obj); if (i >= 0) arr.splice(i, 1); }
  }
  /** Move an object between zones, firing zone-change events. Returns false if it ceased to exist. */
  move(obj, to, opts) {
    opts = opts || {};
    const from = obj.zone;
    if (from === to && to !== 'library') return true;
    // The commander goes back to the command zone instead of a graveyard / exile / hand / library.
    if (obj.isCommander && from !== 'command' && to !== 'battlefield' && to !== 'stack' && to !== 'command') to = 'command';
    this._remove(obj);
    if (from === 'battlefield') {
      for (const o of this.bf) if (o.attachedTo === obj) o.attachedTo = null;
      obj.attachedTo = null; obj.tapped = false; obj.damage = 0; obj.mods = null; obj.counters = null; obj.attacking = false; obj.sick = false; obj.used = null;
      if (this.combat) { const i = this.combat.attackers.indexOf(obj); if (i >= 0) this.combat.attackers.splice(i, 1); }
    }
    this.dirty();
    if (obj.isToken && to !== 'battlefield') {
      obj.zone = 'gone';
      if (from === 'battlefield') { if (to === 'graveyard') this.emit('dies', { obj }); this.emit('ltb', { obj }); }
      return false;
    }
    obj.zone = to;
    if (to === 'stack') return true;
    if (to === 'library') { if (opts.bottom) this.you.library.push(obj); else this.you.library.unshift(obj); }
    else this.you[to].push(obj);
    if (from === 'battlefield') { if (to === 'graveyard') this.emit('dies', { obj }); this.emit('ltb', { obj }); }
    if (to === 'battlefield') this._entered(obj, opts);
    return true;
  }
  _entered(obj, opts) {
    const d = obj.def;
    obj.sick = true; obj.enteredTurn = this.turn; obj.tapped = !!opts.tapped || this._entersTapped(obj);
    for (const rec of d.replacements) if (this._simpleReplacement(rec)) effects.run(this, rec.a.effects, { src: obj });
    if (d.loyalty != null && parseInt(d.loyalty, 10)) (obj.counters = obj.counters || {}).loyalty = parseInt(d.loyalty, 10);
    for (const rec of d.statics) if (/no maximum hand size/i.test(rec.a.text || '') || (rec.a.effects || []).some(e => /no maximum hand size/i.test(e.text || ''))) this.you.noMaxHand = true;
    this.audit(obj);
    if (this.bf.length > MAX_PERMANENTS) this.skip(d.name, 'permanent cap reached');
    this.emit('etb', { obj });
    if (d.isLand) this.emit('landfall', { obj });
    if (obj.isToken) this.emit('token_created', { obj });
  }
  _entersTapped(obj) {
    const texts = obj.def.restrictions.filter(r => r.kind === 'enters_tapped').map(r => r.text);
    if (!texts.length) for (const rec of obj.def.replacements) if (/enters? (the battlefield )?tapped/i.test(rec.a.text || '')) texts.push(rec.a.text);
    for (const text of texts) {
      const t = text.toLowerCase();
      // Shock lands: pay the life while it is cheap.
      const pay = /you may pay (\d+) life/.exec(t);
      if (pay) { if (this.you.life > 10 + (+pay[1])) { this.you.life -= +pay[1]; continue; } return true; }
      let m = /unless you control (?:an? |two or more |three or more )?(?:other )?([a-z]+)/.exec(t);
      if (m) {
        const need = /two or more/.test(t) ? 2 : /three or more/.test(t) ? 3 : 1;
        const sub = m[1].replace(/s$/, '');
        const have = this.bf.filter(o => o !== obj && (o.def.subLc.includes(sub) || (sub === 'land' && o.def.isLand) || (sub === 'basic' && o.def.supertypes.has('basic')))).length;
        if (have >= need) continue;
        return true;
      }
      m = /if you control (two|three|four) or more other lands/.exec(t);
      if (m) { const n = { two: 2, three: 3, four: 4 }[m[1]]; if (this.bf.filter(o => o !== obj && o.def.isLand).length >= n) return true; continue; }
      m = /unless you control (two|three) or fewer other lands/.exec(t);
      if (m) { const n = { two: 2, three: 3 }[m[1]]; if (this.bf.filter(o => o !== obj && o.def.isLand).length <= n) continue; return true; }
      if (/unless|you may|if /.test(t)) { this.skip(obj.def.name, 'conditional enters-tapped (assumed tapped): ' + text.slice(0, 70)); return true; }
      return true;
    }
    return false;
  }
  draw(n, opts) {
    for (let i = 0; i < n; i++) {
      const c = this.you.library[0];
      if (!c) { this.lose('drew from an empty library'); return; }
      this.move(c, 'hand');
      if (!(opts && opts.silent)) this.emit('draw', { obj: c });
    }
  }
  discard(obj) { if (obj.zone !== 'hand') return; this.note(`discard ${obj.def.name}`); this.move(obj, 'graveyard'); this.emit('discard', { obj }); }
  mill(n) { for (let i = 0; i < n; i++) { const c = this.you.library[0]; if (!c) return; this.move(c, 'graveyard'); this.emit('mill', { obj: c }); } }
  sacrifice(obj) { if (obj.zone !== 'battlefield') return false; this.note(`sacrifice ${obj.def.name}`); this.move(obj, 'graveyard'); this.emit('sacrifice', { obj }); return true; }
  destroy(obj) { if (obj.zone !== 'battlefield' || this.hasKw(obj, 'indestructible')) return false; this.move(obj, 'graveyard'); return true; }
  createToken(def, opts) {
    if (this.bf.length >= MAX_PERMANENTS) return null;
    const o = this.newObj(def, 'gone'); o.isToken = true;
    this.you.battlefield.push(o); o.zone = 'battlefield'; this.dirty();
    this._entered(o, opts || {});
    return o;
  }
  addCounter(obj, kind, n) {
    if (obj.zone !== 'battlefield' || !n) return;
    const c = obj.counters = obj.counters || {};
    c[kind] = Math.max(0, (c[kind] || 0) + n);
    this.dirty();
    if (n > 0) this.emit('counter_placed', { obj, kind });
  }
  addMod(obj, mod) { (obj.mods = obj.mods || []).push(mod); this.dirty(); }

  // ── life & winning ────────────────────────────────────────────────────────
  livingOpps() { return this.opps.filter(o => !o.dead); }
  focusOpp() { let best = null; for (const o of this.opps) if (!o.dead && (!best || o.life < best.life)) best = o; return best; }
  damageOpp(opp, n, info) {
    if (!opp || opp.dead || n <= 0) return;
    if (info && info.infect) opp.poison += n; else opp.life -= n;
    if (info && info.commander) opp.cmdDmg += n;
    this.turnDamage += n;
    if (!(info && info.infect)) this.emit('lifeloss', { controller: 'opp', amount: n });
    this.checkOpp(opp);
  }
  checkOpp(opp) {
    if (!opp.dead && (opp.life <= 0 || opp.poison >= 10 || opp.cmdDmg >= 21 || opp.library < 0)) { opp.dead = true; this.note(`opponent ${opp.i + 1} is eliminated`); }
    if (!this.livingOpps().length) this.win('all opponents eliminated');
  }
  loseLifeOpp(opp, n) { this.damageOpp(opp, n, null); }
  gainLife(n) { if (n > 0) { this.you.life += n; this.emit('lifegain', { amount: n }); } }
  loseLife(n) { if (n > 0) { this.you.life -= n; this.emit('lifeloss', { amount: n }); if (this.you.life <= 0) this.lose('life total reached 0'); } }
  win(reason) { if (this.over) return; this.over = true; this.won = true; this.winTurn = this.turn; this.winReason = reason; this.note(`WIN — ${reason}`); }
  lose(reason) { if (this.over) return; this.over = true; this.won = false; this.winReason = reason; this.note(`LOSS — ${reason}`); }

  sba() {
    for (let guard = 0; guard < 50; guard++) {
      let changed = false;
      for (const o of this.bf.slice()) {
        if (!this.isCreature(o) || o.zone !== 'battlefield') continue;
        const ch = this.chars(o);
        if (ch.toughness <= 0) { this.move(o, 'graveyard'); changed = true; }
        else if (o.damage >= ch.toughness && !ch.keywords.has('indestructible')) { this.move(o, 'graveyard'); changed = true; }
      }
      const seen = new Map();
      for (const o of this.bf.slice()) {
        if (!o.def.isLegendary || o.isToken && !o.def.isLegendary) continue;
        if (seen.has(o.def.name)) { this.move(o, 'graveyard'); changed = true; } else seen.set(o.def.name, o);
      }
      for (const o of this.bf.slice()) if (o.def.isAura && !o.attachedTo && o.def.auraNeedsHost) { this.move(o, 'graveyard'); changed = true; }
      if (!changed) break;
    }
  }

  // ── events & triggers ─────────────────────────────────────────────────────
  emit(event, payload) {
    if (this.over && event !== 'dies') return;
    const evt = payload || {};
    evt.event = event; evt.controller = evt.controller || 'you';
    const c = this._refresh();
    const sources = c.trig;
    const extra = evt.obj && evt.obj.def.triggers.length && sources.indexOf(evt.obj) < 0 ? evt.obj : null;
    for (let i = 0; i <= sources.length; i++) {
      const src = i < sources.length ? sources[i] : extra;
      if (!src) continue;
      const onBf = src.zone === 'battlefield';
      for (const rec of src.def.triggers) {
        const tr = rec.a.trigger;
        if (tr.event !== event && !(tr.event === 'deals_damage' && event === 'deal_combat_damage')) continue;
        if (tr.controller_scope === 'you' && evt.controller !== 'you') continue;
        if (tr.controller_scope === 'opponent' && evt.controller !== 'opp') continue;
        const sub = tr.subject;
        const selfOnly = sub && sub.or_self && !sub.types && !sub.sub && !sub.text && !sub.token && !sub.power_cmp;
        if (!onBf && !(sub && sub.or_self && evt.obj === src)) continue;      // off-battlefield: only "when ~ itself…"
        if (evt.obj) {
          if (selfOnly || (!sub && OBJECT_EVENTS.has(event))) { if (evt.obj !== src) continue; }
          else if (sub && !F.matches(this, sub, evt.obj, src, evt.obj)) continue;
        }
        if (tr.once_each_turn) { const k = rec.idx; src.used = src.used || {}; if (src.used['t' + k] === this.turnKey) continue; src.used['t' + k] = this.turnKey; }
        this.queue.push({ src, rec, evt });
      }
    }
  }
  flush() {
    let n = 0;
    while (this.queue.length && !this.over) {
      if (++n > MAX_TRIGGERS_PER_FLUSH) { this.skip('(kernel)', 'trigger cap reached — possible infinite loop'); this.queue.length = 0; break; }
      const { src, rec, evt } = this.queue.shift();
      const ctx = { src, evt, trigger: true, abilityText: rec.a.text || '' };
      const tc = rec.a.trigger.condition;
      if (tc) {
        const r = F.condition(this, tc, ctx);
        if (r === null) { this.skip(src.def.name, 'trigger condition: ' + tc.text); continue; }
        if (!r) continue;
      }
      if (this.opts.trace && !src.isToken) this.note(`  ↳ ${src.def.name} triggers (${rec.a.trigger.event})`);
      effects.run(this, rec.a.effects, ctx);
      this.sba();
    }
    this.sba();
  }

  // ── mana ──────────────────────────────────────────────────────────────────
  canTapForCost(obj) { return !obj.tapped && (!obj.def.isCreature || !obj.sick || this.hasKw(obj, 'haste')); }
  sources() {
    const c = this._refresh();
    if (c.sources) return c.sources;
    const out = c.sources = [];
    for (const obj of this.bf) {
      const d = obj.def;
      if (d.tokenMana) { out.push({ id: obj.id, obj, units: [this.identity], oneShot: true }); continue; }
      if (!d.manaAbilities.length && !d.intrinsicMana.length) continue;
      const options = [];
      let oneShot = false;
      for (const u of d.intrinsicMana) if (!obj.tapped) options.push([u]);
      for (const rec of d.manaAbilities) {
        const cost = rec.a.cost || {};
        if ((cost.mana && parseCost(cost.mana).mv > 0) || cost.other || cost.life || cost.discard || cost.remove_counter || cost.untap_symbol) { this.skip(d.name, 'mana ability with an extra cost (unused)'); continue; }
        const sac = cost.sacrifice;
        if (sac && (sac.types || sac.sub) && !/^this\b/i.test(sac.text || '')) { this.skip(d.name, 'sacrifice-for-mana outlet (unused)'); continue; }
        if (!cost.tap && !sac) { if (!d.isLand) { this.skip(d.name, 'mana ability with no tap cost (unused)'); continue; } }
        if (!this.canTapForCost(obj)) continue;
        let units = [];
        let ok = true;
        for (const e of rec.a.effects) {
          const ctx = { src: obj };
          if (e.condition) { const r = F.condition(this, e.condition, ctx); if (r !== true) { if (r === null) this.skip(d.name, 'mana condition: ' + e.condition.text); ok = false; break; } }
          const n = F.quantity(this, e.n, ctx, 1);
          if (n == null || !Number.isFinite(n)) { this.skip(d.name, 'mana amount: ' + ((e.n && e.n.formula) || e.text || '')); ok = false; break; }
          const u = parseProduced(e.mana, n, this.identity);
          if (!u) { this.skip(d.name, 'mana type: ' + e.mana); ok = false; break; }
          units = units.concat(u);
        }
        if (!ok || !units.length) continue;
        options.push(units);
        if (sac) oneShot = true;
      }
      if (!options.length) continue;
      let units;
      if (options.every(o => o.length === 1)) units = [[...new Set(options.map(o => o[0]).join('').split(''))].join('')];
      else units = options.slice().sort((a, b) => b.length - a.length)[0];
      out.push({ id: obj.id, obj, units, oneShot: oneShot && options.length === 1 });
    }
    return out;
  }
  available() { let n = this.you.pool.length; for (const s of this.sources()) n += s.units.length; return n; }
  planPay(cost) { return planPayment(cost, this.you.pool, this.sources()); }
  pay(plan) {
    const byId = new Map(this.sources().map(s => [s.id, s]));
    for (const id of plan.tap) { const s = byId.get(id); if (!s) continue; if (s.oneShot) this.sacrifice(s.obj); else s.obj.tapped = true; }
    this.you.pool = plan.poolAfter;
    this.dirty();
  }
  emptyPool() { if (this.you.pool.length) { this.you.pool = []; this.dirty(); } }

  // ── casting ───────────────────────────────────────────────────────────────
  spellCost(obj, mode) {
    const d = obj.def;
    let base = d.cost;
    if (mode === 'flashback') { const alt = d.alternative.find(a => a.name === 'flashback'); base = parseCost(alt && alt.cost); }
    const cost = cloneCost(base);
    if (mode === 'command') cost.generic += 2 * this.you.commanderCasts;
    let cut = 0;
    const ctx = { src: null };
    for (const src of this._refresh().statics) for (const rec of src.def.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction' || /this spell costs/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;
      const filter = rec.a.applies_to || (e.target && e.target.object);
      if (e.condition) { ctx.src = src; const r = F.condition(this, e.condition, ctx); if (r !== true) { if (r === null) this.skip(src.def.name, 'cost reduction condition: ' + e.condition.text.slice(0, 80)); continue; } }
      if (!filter) { this.skip(src.def.name, 'cost reduction with no readable scope'); continue; }
      if (!F.matches(this, filter, obj, src)) continue;
      ctx.src = src;
      let amt = e.n ? F.quantity(this, e.n, ctx, 1) : (e.mana ? parseCost(e.mana).generic : 1);
      if (amt == null || !Number.isFinite(amt)) { this.skip(src.def.name, 'cost reduction amount'); continue; }
      cut += amt;
    }
    for (const rec of d.statics) for (const e of rec.a.effects || []) {
      if (e.op !== 'cost_reduction' || !/this spell costs/i.test((e.text || '') + ' ' + (rec.a.text || ''))) continue;
      const amt = F.quantity(this, e.n, { src: obj }, 1);
      if (amt == null || !Number.isFinite(amt)) { this.skip(d.name, 'cost reduction amount'); continue; }
      cut += amt;
    }
    cost.generic = Math.max(0, cost.generic - cut);
    return cost;
  }
  /** Can `obj` be cast now? Returns { cost, plan, x, mode } or null. */
  castable(obj, mode) {
    const d = obj.def;
    if (d.isLand) return null;
    if (d.noCost && mode !== 'flashback') { this.skip(d.name, 'no mana cost (suspend / special cast only) — never cast'); return null; }
    if (d.isPermanent && d.isLegendary && this.bf.some(o => o.def.name === d.name)) return null;
    for (const r of d.restrictions) if (r.kind === 'cast_only_if') return null;
    const cost = this.spellCost(obj, mode);
    if (cost.life && cost.life >= this.you.life) return null;
    for (const ac of d.additional) {
      if (ac.kind === 'kicker' || /you may/i.test(ac.text || '')) continue;
      const n = ac.n || 1;
      if (ac.kind === 'sacrifice') { if (F.select(this, ac.what || {}, obj).filter(o => o !== obj).length < n) return null; }
      else if (ac.kind === 'discard') { if (this.you.hand.filter(o => o !== obj).length < n) return null; }
      else if (ac.kind === 'pay_life') { if (this.you.life <= n) return null; }
      else { this.skip(d.name, 'additional cost not modelled (never cast): ' + (ac.text || ac.kind)); return null; }
    }
    let x = 0;
    if (cost.x) {
      const spare = this.available() - cost.generic - cost.pips.length;
      x = Math.floor(spare / cost.x);
      if (x < 1) return null;
      cost.generic += x * cost.x;
    }
    const plan = this.planPay(cost);
    if (!plan) return null;
    return { cost, plan, x, mode };
  }
  cast(obj, info) {
    const d = obj.def;
    const spent = info.cost.generic + info.cost.pips.length;
    this.pay(info.plan);
    if (info.cost.life) this.loseLife(info.cost.life);
    for (const ac of d.additional) {
      if (ac.kind === 'kicker' || /you may/i.test(ac.text || '')) continue;
      const n = ac.n || 1;
      if (ac.kind === 'sacrifice') for (const o of this.pilot.chooseSacrifice(this, F.select(this, ac.what || {}, obj).filter(o => o !== obj), n)) this.sacrifice(o);
      else if (ac.kind === 'discard') for (const o of this.pilot.chooseDiscard(this, n, obj)) this.discard(o);
      else if (ac.kind === 'pay_life') this.loseLife(n);
    }
    if (info.mode === 'command') { this.you.commanderCasts++; if (this.stats.commanderTurn == null) this.stats.commanderTurn = this.turn; }
    this.note(`cast ${d.name}${info.x ? ' (X=' + info.x + ')' : ''}${info.mode !== 'hand' ? ' from ' + info.mode : ''} for ${spent}`);
    this.turnCasts++; this.turnMana += spent; this.you.spellsThisTurn++;
    this.move(obj, 'stack');
    this.audit(obj);
    this.emit('cast_spell', { obj });
    if (!d.isCreature) for (const o of this.bf) if (o.def.isCreature && this.hasKw(o, 'prowess')) this.addMod(o, { p: 1, t: 1, until: 'eot' });
    this.flush();
    if (this.over) return;
    if (d.isPermanent) {
      this.move(obj, 'battlefield');
      if (d.isAura) { const host = this.pilot.chooseAuraHost(this, obj); if (host) obj.attachedTo = host; }
    } else {
      const ctx = { src: obj, x: info.x, spell: true };
      for (const rec of d.statics) effects.run(this, rec.a.effects, ctx);
      if (obj.zone === 'stack') this.move(obj, info.mode === 'flashback' || info.mode === 'exile' || ctx.selfExile ? 'exile' : 'graveyard');
    }
    this.flush();
  }
  playLand(obj) {
    this.note(`play ${obj.def.name}`);
    this.you.landsPlayed++;
    this.move(obj, 'battlefield');
    this.flush();
  }

  // ── activated abilities ───────────────────────────────────────────────────
  /** Can this ability be activated now? Returns { plan, x } or null. */
  activatable(obj, rec) {
    const a = rec.a, c = a.cost || {};
    if (obj.zone !== 'battlefield') return null;
    if (c.other || c.untap_symbol) { this.skip(obj.def.name, 'ability cost not modelled: ' + (c.other || '{Q}')); return null; }
    const empty = !c.mana && !c.tap && !c.sacrifice && !c.discard && !c.life && !c.remove_counter;
    obj.used = obj.used || {};
    if (a.activation_limit === 'once_each_turn' || empty) { if (obj.used['a' + rec.idx] === this.turnKey) return null; }
    if ((obj.used['n' + rec.idx + ':' + this.turnKey] || 0) >= 40) return null;
    if (c.tap && !this.canTapForCost(obj)) return null;
    if (c.remove_counter && !((obj.counters || {})[c.remove_counter] > 0)) return null;
    if (c.discard && this.you.hand.length < c.discard) return null;
    if (c.life && this.you.life <= c.life) return null;
    let sac = null;
    if (c.sacrifice) {
      const f = c.sacrifice;
      const selfOnly = (f.or_self || /^this\b/i.test(f.text || '')) && !f.types && !f.sub;
      if (selfOnly) sac = [obj];
      else { const cands = F.select(this, f, obj); if (!cands.length) return null; sac = cands; }
    }
    const cost = parseCost(c.mana);
    let x = 0;
    if (cost.x) { x = Math.floor((this.available() - cost.generic - cost.pips.length - (c.tap && this.sources().some(s => s.obj === obj) ? 1 : 0)) / cost.x); if (x < 1) return null; cost.generic += x * cost.x; }
    // Tapping the source for its own ability removes it as a mana source.
    const srcs = c.tap ? this.sources().filter(s => s.obj !== obj) : this.sources();
    const plan = planPayment(cost, this.you.pool, srcs);
    if (!plan) return null;
    return { plan, x, sac, cost, selfSac: sac && sac.length === 1 && sac[0] === obj && !(c.sacrifice.types || c.sacrifice.sub) };
  }
  activate(obj, rec, info) {
    const a = rec.a, c = a.cost || {};
    obj.used['a' + rec.idx] = this.turnKey;
    const nk = 'n' + rec.idx + ':' + this.turnKey; obj.used[nk] = (obj.used[nk] || 0) + 1;
    const spent = info.cost.generic + info.cost.pips.length;
    this.note(`activate ${obj.def.name}: ${(a.text || '').slice(0, 90)}`);
    this.pay(info.plan);
    this.turnMana += spent;
    if (c.tap) { obj.tapped = true; this.dirty(); }
    if (c.life) this.loseLife(c.life);
    if (c.discard) for (const o of this.pilot.chooseDiscard(this, c.discard)) this.discard(o);
    if (c.remove_counter) this.addCounter(obj, c.remove_counter, -1);
    if (info.sac) for (const o of (info.selfSac ? [obj] : this.pilot.chooseSacrifice(this, info.sac, 1, obj))) this.sacrifice(o);
    effects.run(this, a.effects, { src: obj, x: info.x, activated: true });
    this.flush();
  }
  /** Cycling: pay, discard this card, draw. */
  cycle(obj, cost, plan) {
    this.note(`cycle ${obj.def.name}`);
    this.pay(plan); this.turnMana += cost.generic + cost.pips.length;
    this.discard(obj);
    this.draw(1);
    this.flush();
  }

  // ── turn structure ────────────────────────────────────────────────────────
  setup() {
    this.shuffle(this.you.library);
    let mull = 0;
    for (;;) {
      this.draw(7, { silent: true });
      if (mull >= 3 || this.pilot.keepHand(this, this.you.hand, mull)) break;
      mull++;
      for (const c of this.you.hand.slice()) this.move(c, 'library');
      this.shuffle(this.you.library);
    }
    // London mulligan; the first one is free in multiplayer.
    const bottom = Math.max(0, mull - 1);
    if (bottom) for (const c of this.pilot.chooseBottom(this, bottom)) this.move(c, 'library', { bottom: true });
    this.stats.mulligans = mull;
    this.note(`keep ${this.you.hand.length} (${mull} mulligan${mull === 1 ? '' : 's'}): ${this.you.hand.map(c => c.def.name).join(', ')}`);
  }
  play() {
    this.setup();
    for (this.turn = 1; this.turn <= this.opts.maxTurns && !this.over; this.turn++) {
      this.yourTurn(false);
      while (this.you.extraTurns > 0 && !this.over) { this.you.extraTurns--; this.yourTurn(true); }
      for (const opp of this.opps) { if (this.over) break; if (!opp.dead) this.oppTurn(opp); }
      if (this.over) break;
    }
    if (!this.over) this.turn = this.opts.maxTurns;
    return this;
  }
  _phase(p) { this.emptyPool(); this.phase = p; }
  yourTurn(extra) {
    this.turnSeq = (this.turnSeq || 0) + 1; this.turnKey = 'y' + this.turnSeq;
    this.turnDamage = 0; this.turnCasts = 0; this.turnMana = 0;
    this._phase('untap');
    this.note(`── Turn ${this.turn}${extra ? ' (extra turn)' : ''} ──`);
    this.you.landsPlayed = 0; this.you.spellsThisTurn = 0; this.extraCombats = 0;
    for (const o of this.bf) { o.tapped = false; o.sick = false; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'next_turn'); }
    this.dirty();
    this.emit('turn_begins'); this.flush();
    this._phase('upkeep'); this.emit('upkeep'); this.flush();
    this._phase('draw'); this.emit('draw_step'); this.draw(1); this.flush();
    if (this.over) return this._endTurnStats();
    this._phase('main1'); this.pilot.mainPhase(this); this.flush();
    for (let c = 0; c <= this.extraCombats && c < 6 && !this.over; c++) this.combatPhase(c);
    if (!this.over) { this._phase('main2'); this.pilot.mainPhase(this); this.flush(); }
    if (!this.over) {
      this._phase('end'); this.emit('end_step'); this.flush();
      for (const fn of this.endStep.splice(0)) fn();
      this.flush();
      if (!this.you.noMaxHand && this.you.hand.length > MAX_HAND) for (const o of this.pilot.chooseDiscard(this, this.you.hand.length - MAX_HAND)) this.discard(o);
      for (const o of this.bf) { o.damage = 0; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); }
      for (const o of this.you.exile.slice()) if (o.playableUntil && o.playableUntil <= this.turnSeq) o.playableUntil = 0;
      this.dirty(); this.flush();
    }
    this.emptyPool();
    this._endTurnStats();
  }
  _endTurnStats() {
    const t = this.turn - 1, s = this.stats;
    s.damageByTurn[t] = (s.damageByTurn[t] || 0) + this.turnDamage;
    s.castByTurn[t] = (s.castByTurn[t] || 0) + this.turnCasts;
    s.manaSpentByTurn[t] = (s.manaSpentByTurn[t] || 0) + this.turnMana;
    if (this.opts.trace) this.note(`   end of turn: opponents at ${this.opps.map(o => (o.dead ? 'dead' : o.life)).join(' / ')} · ${this.bf.filter(o => o.def.isCreature).length} creatures · ${this.you.hand.length} in hand`);
  }
  oppTurn(opp) {
    this.turnKey = 'o' + opp.i + ':' + this.turn;
    this._phase('opp');
    this.emit('turn_begins', { controller: 'opp' });
    this.emit('upkeep', { controller: 'opp' });
    this.emit('draw_step', { controller: 'opp' });
    opp.library--; this.checkOpp(opp);
    this.emit('end_step', { controller: 'opp' });
    this.flush();
  }
  combatPhase(index) {
    this._phase('combat');
    this.combat = { attackers: [], index };
    if (index > 0) { for (const o of this.bf) if (o.def.isCreature) o.tapped = false; this.dirty(); }
    this.emit('begin_combat'); this.flush();
    if (this.over) { this.combat = null; return; }
    const attackers = this.pilot.chooseAttackers(this).filter(o => o.zone === 'battlefield');
    if (attackers.length) {
      for (const o of attackers) { o.attacking = true; if (!this.hasKw(o, 'vigilance')) o.tapped = true; }
      this.combat.attackers = attackers.slice();
      this.dirty();
      this.note(`attack with ${summarise(attackers.map(o => o.def.name))}`);
      for (const o of attackers) this.emit('attack', { obj: o });
      this.flush();
      // Damage: no blockers. The pilot points each attacker at an opponent.
      const hits = [];
      for (const o of this.combat.attackers.slice()) {
        if (this.over || o.zone !== 'battlefield') continue;
        const ch = this.chars(o);
        let dmg = Math.max(0, ch.power) * (ch.keywords.has('double strike') ? 2 : 1);
        const toxic = o.def.keywords.get('toxic');
        const opp = this.pilot.chooseDefender(this, o, dmg);
        if (!opp) break;
        if (dmg > 0) {
          this.damageOpp(opp, dmg, { combat: true, commander: o.isCommander, infect: ch.keywords.has('infect') });
          if (toxic && !opp.dead) { opp.poison += parseInt(toxic, 10) || 1; this.checkOpp(opp); }
          if (ch.keywords.has('lifelink')) this.gainLife(dmg);
          hits.push([o, dmg]);
        }
      }
      for (const [o, amount] of hits) this.emit('deal_combat_damage', { obj: o, amount });
      this.flush();
    }
    for (const o of this.bf) o.attacking = false;
    this.combat = null; this.dirty();
  }
}

const OBJECT_EVENTS = new Set(['etb', 'dies', 'ltb', 'attack', 'block', 'becomes_blocked', 'unblocked', 'deal_combat_damage',
  'deals_damage', 'dealt_damage', 'transforms', 'becomes_tapped', 'becomes_untapped', 'becomes_target', 'counter_placed']);

function summarise(names) {
  const m = new Map();
  for (const n of names) m.set(n, (m.get(n) || 0) + 1);
  return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

module.exports = { Game, START_LIFE, OPPONENTS, tokenDef, summarise };
