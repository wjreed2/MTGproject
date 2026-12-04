'use strict';
// engine2/sim — the default goldfish pilot. A deliberately simple, deterministic policy:
// hit land drops, ramp early, land the commander, then spend mana on the best things in
// hand, use abilities, and attack with everything.
//
// It never makes a sacrifice-for-value play, never holds mana, and treats interaction
// (removal, counters, sweepers) as dead cards — see docs/27-goldfish-sim.md for the full
// list of what it does not do. The kernel calls only the functions exported in `makePilot`,
// so a smarter policy (or a human at a table UI) can replace it wholesale.

const effects = require('./effects');
const F = require('./filter');
const { parseCost } = require('./mana');

const ENGINE_ROLES = ['card_draw', 'token_maker', 'wincon', 'anthem', 'tribal_lord', 'cost_reducer', 'extra_combat', 'copy', 'tutor'];
const RAMP_ROLES = ['ramp', 'mana_rock', 'mana_dork'];

function makePilot(options) {
  const opt = Object.assign({ interaction: 'hold', planLinks: null }, options);
  const fire = opt.interaction === 'fire';

  const landsInPlay = g => g.bf.filter(o => o.def.isLand).length;

  // What a card does for a goldfish, computed once per card.
  function profile(g, def) {
    if (def._prof) return def._prof;
    const p = { ramp: false, value: 0, sweeper: false, engine: false };
    if (def.isLand) return (def._prof = p);
    p.ramp = RAMP_ROLES.some(r => def.roles.has(r)) || def.axes.has('mana.ramp_land') || (def.isPermanent && def.manaAbilities.length > 0);
    p.engine = ENGINE_ROLES.some(r => def.roles.has(r));
    let v = 0;
    if (def.isPermanent) {
      for (const rec of def.triggers) v += Math.max(0, effects.estimate(g, rec.a.effects, {}));
      for (const rec of def.activated) v += Math.max(0, effects.estimate(g, rec.a.effects, {})) / 2;
      for (const rec of def.statics) for (const e of rec.a.effects || []) if (e.op === 'pump' || e.op === 'grant_keyword' || e.op === 'cost_reduction') v += 1;
      if (def.isCreature) v += 1 + Math.max(0, def.basePower || 0) / 2;
      if (def.manaAbilities.length) v += 2;
    } else {
      const phantomList = def.statics.some(rec => (rec.a.effects || []).some(effects.isPhantom));
      for (const rec of def.statics) v += effects.estimate(g, rec.a.effects, { phantomList });
      if (v < -10) p.sweeper = true;
      // A spell that must target something only an opponent could own has no legal target.
      else if (phantomList) { p.needsOpposingTarget = true; v = 0; }
      p.draws = def.statics.some(rec => (rec.a.effects || []).some(e => e.op === 'draw' || e.op === 'mill'));
    }
    p.value = v;
    return (def._prof = p);
  }

  // Draw-on-cast / draw-on-enter engines in play (enchantress, Archmage Emeritus…).
  function drawTriggers(g) {
    let n = 0;
    for (const src of g.bf) for (const rec of src.def.triggers) {
      const ev = rec.a.trigger.event;
      if ((ev === 'cast_spell' || ev === 'etb' || ev === 'landfall') && (rec.a.effects || []).some(e => e.op === 'draw')) n++;
    }
    return n;
  }

  function castTriggers(g, obj) {
    for (const src of g.bf) for (const rec of src.def.triggers) {
      if (rec.a.trigger.event !== 'cast_spell' || rec.a.trigger.controller_scope === 'opponent') continue;
      if (!rec.a.trigger.subject || F.matches(g, rec.a.trigger.subject, obj, src, obj)) return true;
    }
    return false;
  }

  /** Higher = cast sooner. <= 0 = do not cast. */
  function priority(g, obj) {
    const d = obj.def, p = profile(g, d);
    if (d.isLand) return 0;
    if (p.sweeper) return -1;
    if (p.draws && g.you.library.length <= 10) return -1;        // do not deck yourself
    if (g.you.library.length <= 14 && g.you.library.length <= 4 + 2 * drawTriggers(g)) return -1;
    if (d.isAura && wantsHost(d) && !g.bf.some(o => g.isCreature(o))) return -1;
    let s;
    if (obj.isCommander) s = 95;
    else if (p.ramp && d.isPermanent) s = (g.turn <= 6 || landsInPlay(g) < 6) ? 90 - d.mv : 30;
    else if (p.ramp) s = (g.turn <= 6 || landsInPlay(g) < 6) ? 85 - d.mv : 25;
    else if (d.isPermanent) {
      if (p.value <= 0) s = 2;                                   // stax / hate pieces: only with mana to burn
      else s = 50 + (p.engine ? 15 : 0) + Math.min(d.mv, 8) + Math.min(10, p.value);
    } else if (p.value > 0) s = 40 + Math.min(d.mv, 8) + Math.min(10, p.value);
    else s = fire && p.needsOpposingTarget && castTriggers(g, obj) ? 5 : -1;   // interaction: dead in a goldfish
    const links = opt.planLinks && opt.planLinks.get(d.name);
    if (s > 0 && links) { if (links.has('amplifier')) s += 10; if (links.has('converter')) s += 8; if (links.has('fuel')) s += 4; if (links.has('critical')) s += 6; }
    return s;
  }
  const wantsHost = d => { const en = d.keywords.get('enchant') || ''; return /creature/i.test(en) && !d.roles.has('spot_removal') && !d.roles.has('stax'); };

  // How much we want to keep / fetch a card (hand management, tutors, scry).
  function keepValue(g, obj) {
    const d = obj.def;
    const lands = landsInPlay(g), handLands = g.you.hand.filter(o => o.def.isLand && o !== obj).length;
    if (d.isLand) return lands + handLands < 5 ? 70 : lands + handLands < 8 ? 20 : 3;
    const pr = priority(g, obj);
    if (pr <= 0) return 1;
    return pr - Math.max(0, d.mv - (lands + 2)) * 6;            // cards we cannot cast soon are worth less
  }

  function playLand(g) {
    if (g.you.landsPlayed >= g.you.landPlays) return false;
    const lands = g.you.hand.filter(o => o.def.isLand)
      .concat(g.you.exile.filter(o => o.def.isLand && o.playableUntil >= g.turnSeq));
    if (!lands.length) return false;
    // Would an untapped land let us cast something this turn that we otherwise could not?
    const avail = g.available();
    const needNow = g.you.hand.some(o => !o.def.isLand && priority(g, o) > 0 && o.def.mv === avail + 1)
      || (g.commander && g.commander.zone === 'command' && g.commander.def.mv + 2 * g.you.commanderCasts === avail + 1);
    const tapped = o => o.def.restrictions.some(r => r.kind === 'enters_tapped');
    const colours = o => new Set(o.def.intrinsicMana.concat(o.def.manaAbilities.map(r => (r.a.effects[0] && r.a.effects[0].mana) || '')).join('')).size;
    lands.sort((a, b) => (needNow ? tapped(a) - tapped(b) : tapped(b) - tapped(a)) || colours(b) - colours(a));
    g.playLand(lands[0]);
    return true;
  }

  function castOptions(g) {
    const out = [];
    const add = (obj, mode) => { const pr = priority(g, obj); if (pr <= 0) return; const info = g.castable(obj, mode); if (info) out.push({ obj, info, pr }); };
    for (const o of g.you.hand) if (!o.def.isLand) add(o, 'hand');
    if (g.commander && g.commander.zone === 'command') add(g.commander, 'command');
    for (const o of g.you.graveyard) if (o.def.alternative.some(a => a.name === 'flashback')) add(o, 'flashback');
    for (const o of g.you.exile) if (!o.def.isLand && o.playableUntil >= g.turnSeq) add(o, 'exile');
    return out;
  }

  function abilityOptions(g) {
    const out = [];
    for (const obj of g.bf.slice()) {
      if (!obj.def.activated.length) continue;
      for (const rec of obj.def.activated) {
        const a = rec.a, c = a.cost || {};
        const effs = a.effects || [];
        // Never sacrifice other permanents for value, never cash in a permanent for a card.
        if (c.sacrifice) continue;
        if (c.discard || c.life) continue;
        const isAttach = effs.some(e => e.op === 'attach');
        if (isAttach && obj.attachedTo) continue;
        if (isAttach && !g.bf.some(o => g.isCreature(o) && o !== obj)) continue;
        if (!effs.length) continue;
        const untapOnly = effs.every(e => e.op === 'untap');
        if (untapOnly) {
          // Worth it only to re-use a tapped creature's tap ability (Krenko + Thousand-Year Elixir).
          const f = effs[0].target && effs[0].target.object;
          if (!f || !(f.types || []).some(t => /creature|permanent/.test(t))) continue;
          if (!g.bf.some(o => o !== obj && o.tapped && g.isCreature(o) && hasTapAbility(g, o) && F.matches(g, f, o, obj))) continue;
        }
        let v = isAttach ? 2 : effects.estimate(g, effs, { src: obj });
        if (v <= 0) continue;
        // Team pumps are only worth mana before attackers are declared.
        if (g.phase !== 'main1' && effs.every(e => e.op === 'pump' || e.op === 'grant_keyword')) continue;
        if (effs.every(e => e.op === 'pump' || e.op === 'grant_keyword') && !g.bf.some(o => g.isCreature(o) && canAttack(g, o))) continue;
        const info = g.activatable(obj, rec);
        if (!info) continue;
        const mana = info.cost.generic + info.cost.pips.length;
        out.push({ obj, rec, info, v: v / (1 + mana) + (c.tap && !mana ? 1 : 0) });
      }
    }
    return out;
  }
  const hasTapAbility = (g, o) => o.def.activated.some(r => r.a.cost && r.a.cost.tap && effects.estimate(g, r.a.effects, { src: o }) > 0);
  const canAttack = (g, o) => !o.tapped && (!o.sick || g.hasKw(o, 'haste')) && !g.hasKw(o, 'defender') && !o.def.cantAttack;

  function cycleOption(g) {
    for (const o of g.you.hand) {
      const cyc = o.def.keywords.get('cycling');
      if (!cyc) continue;
      const dead = o.def.isLand ? landsInPlay(g) >= 6 : (priority(g, o) <= 0 || o.def.mv > landsInPlay(g) + 3);
      if (!dead) continue;
      const cost = parseCost(cyc);
      const plan = g.planPay(cost);
      if (plan) return { obj: o, cost, plan };
    }
    return null;
  }

  function mainPhase(g) {
    for (let guard = 0; guard < 200 && !g.over; guard++) {
      if (playLand(g)) continue;
      const casts = castOptions(g);
      if (casts.length) {
        casts.sort((a, b) => b.pr - a.pr || b.obj.def.mv - a.obj.def.mv);
        g.cast(casts[0].obj, casts[0].info);
        continue;
      }
      const acts = abilityOptions(g);
      if (acts.length) {
        acts.sort((a, b) => b.v - a.v);
        g.activate(acts[0].obj, acts[0].rec, acts[0].info);
        continue;
      }
      const cyc = cycleOption(g);
      if (cyc) { g.cycle(cyc.obj, cyc.cost, cyc.plan); continue; }
      break;
    }
  }

  return {
    mainPhase,
    keepHand(g, hand, mulligans) {
      const lands = hand.filter(o => o.def.isLand).length;
      if (mulligans >= 3) return true;
      return lands >= 2 && lands <= 5;
    },
    chooseBottom(g, n) { return g.you.hand.slice().sort((a, b) => keepValue(g, a) - keepValue(g, b)).slice(0, n); },
    chooseDiscard(g, n, except) {
      return g.you.hand.filter(o => o !== except).sort((a, b) => keepValue(g, a) - keepValue(g, b) || b.def.mv - a.def.mv).slice(0, n);
    },
    chooseSacrifice(g, cands, n, src) {
      const worth = o => (o === src ? 1000 : 0) + (o.isCommander ? 500 : 0) + (o.isToken ? 0 : 50) + o.def.mv * 5 + (g.isCreature(o) ? g.chars(o).power : 0);
      return cands.slice().sort((a, b) => worth(a) - worth(b)).slice(0, n);
    },
    chooseCards(g, cands, n, to) {
      const score = o => (o.def.isLand ? (to === 'battlefield' ? 75 : keepValue(g, o)) : keepValue(g, o) + (to === 'battlefield' ? o.def.mv * 3 : 0));
      return cands.slice().sort((a, b) => score(b) - score(a)).slice(0, n);
    },
    chooseCreatures(g, cands, n, purpose) {
      const score = o => {
        if (purpose === 'copy') return o.def.triggers.reduce((s, r) => s + (r.a.trigger.event === 'etb' ? effects.estimate(g, r.a.effects, {}) * 3 : 0), 0) + profile(g, o.def).value;
        return (canAttack(g, o) ? 100 : 0) + (o.isCommander ? 20 : 0) + g.chars(o).power + (o.isToken ? 0 : 2);
      };
      return cands.slice().sort((a, b) => score(b) - score(a)).slice(0, n);
    },
    chooseUntap(g, cands, n) {
      const score = o => (g.isCreature(o) && hasTapAbility(g, o) ? 30 : 0) + (o.def.manaAbilities.length || o.def.intrinsicMana.length ? 10 : 0) + (g.isCreature(o) ? 1 : 0);
      return cands.slice().sort((a, b) => score(b) - score(a)).slice(0, n);
    },
    chooseModes(g, e, ctx) {
      const opts = e.modes.options.map((o, i) => ({ i, v: effects.estimate(g, o, ctx) })).sort((a, b) => b.v - a.v);
      const picks = opts.filter(o => o.v > 0).slice(0, Math.max(1, e.modes.choose || 1));
      return (picks.length ? picks : opts.slice(0, 1)).map(o => o.i);
    },
    chooseAuraHost(g, aura) {
      if (!wantsHost(aura.def)) return null;
      const cands = g.bf.filter(o => g.isCreature(o));
      return cands.sort((a, b) => (b.isCommander ? 50 : 0) + g.chars(b).power - (a.isCommander ? 50 : 0) - g.chars(a).power)[0] || null;
    },
    keepOnTop(g, obj) {
      if (obj.def.isLand) return landsInPlay(g) + g.you.hand.filter(o => o.def.isLand).length < 5;
      return priority(g, obj) > 0 && obj.def.mv <= landsInPlay(g) + 2;
    },
    chooseAttackers(g) {
      return g.bf.filter(o => g.isCreature(o) && canAttack(g, o)).sort((a, b) => g.chars(b).power - g.chars(a).power);
    },
    /** Point an attacker at an opponent: finish someone off with the least waste, else pile onto the weakest. */
    chooseDefender(g, attacker, dmg) {
      const alive = g.livingOpps();
      if (!alive.length) return null;
      const killable = alive.filter(o => o.life <= dmg);
      if (killable.length) return killable.sort((a, b) => b.life - a.life)[0];
      return alive.sort((a, b) => a.life - b.life)[0];
    },
    priority,
  };
}

module.exports = { makePilot };
