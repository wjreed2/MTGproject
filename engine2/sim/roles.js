'use strict';
/**
 * Role tokens (CR 111.10j–r; 303.4i; 704.5y). A Role is a colorless Aura Role enchantment token with enchant creature,
 * created attached to a creature ("create a Monster Role token attached to target creature you control").
 *
 * - `kindOf(e)`: the Role a create_token effect makes ('cursed', 'monster', 'royal', 'sorcerer', 'virtuous', 'wicked',
 *   'young hero'), else null. effects.js wraps OPS.create_token: a Role is made by `create(g, e, ctx, kind)`.
 * - What each Role does comes from hand-written card data (`roleDef`), the CR's own text: Monster/Royal/Sorcerer/Wicked/
 *   Virtuous pumps and keyword grants are "enchanted creature" statics (Royal's ward {1} is read by ward.js); Sorcerer's and
 *   Young Hero's "Whenever this creature attacks" are granted triggers of the creature (`def.roleGrant`, Game#rules and
 *   Game#_emit, any seat's Role); Cursed sets base power and toughness 1/1 (`def.roleBase`, Game#_chars, layer 7b);
 *   Wicked's "When this token is put into a graveyard from the battlefield, each opponent loses 1 life" is its own trigger.
 * - The creature: the effect's own target, or the target of the "attach" clause the card data split off ("…attached to
 *   another target creature you control"), chosen as the spell or ability goes on the stack; or the creature "it" / "that
 *   creature" names (the trigger's creature, what the clause before targeted, what was just returned or made).
 * - 303.4i: with no creature to be attached to, the token is not created. 704.5y (`sba`): of the Roles one player controls
 *   attached to one permanent, only the newest stays; the others go to the graveyard.
 */
const ROLES = {
  cursed: 'Enchanted creature has base power and toughness 1/1.',
  monster: 'Enchanted creature gets +1/+1 and has trample.',
  royal: 'Enchanted creature gets +1/+1 and has ward {1}.',
  sorcerer: 'Enchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1."',
  virtuous: 'Enchanted creature gets +1/+1 for each enchantment you control.',
  wicked: 'Enchanted creature gets +1/+1.\nWhen this token is put into a graveyard from the battlefield, each opponent loses 1 life.',
  'young hero': 'Enchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."',
};
const KINDS = Object.keys(ROLES);
const ENCH = { text: 'enchanted creature' };
const PUMP = { op: 'pump', pump: { p: 1, t: 1 }, duration: 'permanent' };

/** The Role a create_token effect makes, or null. */
function kindOf(e) {
  const tk = e && e.token;
  if (!tk) return null;
  const nm = String(tk.name || '').toLowerCase().replace(/\s+role$/, '').trim(), ty = String(tk.types || '');
  if (KINDS.includes(nm) && (/\brole\b/i.test(ty) || /\brole\b/i.test(String(tk.name || '')) || /\brole token\b/i.test(e.text || ''))) return nm;
  const m = /\bcreate an? (cursed|monster|royal|sorcerer|virtuous|wicked|young hero) role token\b/i.exec(e.text || '');
  return m ? m[1].toLowerCase() : null;
}

const DEFS = new Map();
/** The Role token's def (cached): built by cards.js buildDef from the hand-written card data above. */
function roleDef(kind) {
  if (DEFS.has(kind)) return DEFS.get(kind);
  const { buildDef } = require('./cards');
  const name = kind.split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  const text = ROLES[kind];
  const abilities = [];
  if (kind === 'monster') abilities.push({ kind: 'static', applies_to: ENCH, effects: [PUMP, { op: 'grant_keyword', keyword: 'trample', duration: 'permanent' }], text });
  if (kind === 'royal') abilities.push({ kind: 'static', applies_to: ENCH, effects: [PUMP, { op: 'grant_keyword', keyword: 'ward', keyword_param: '{1}', duration: 'permanent' }], text });
  if (kind === 'sorcerer' || kind === 'wicked') abilities.push({ kind: 'static', applies_to: ENCH, effects: [PUMP], text: text.split('\n')[0] });
  if (kind === 'virtuous') abilities.push({ kind: 'static', applies_to: ENCH, effects: [Object.assign({}, PUMP, { n: { kind: 'count', of: { types: ['enchantment'], controller: 'you' } } })], text });
  if (kind === 'wicked') abilities.push({ kind: 'triggered', trigger: { event: 'put_into_graveyard', subject: { or_self: true }, controller_scope: 'any' }, effects: [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'each_opponent' }, text: 'each opponent loses 1 life' }], text: text.split('\n')[1] });
  const def = buildDef({ name, qty: 1, row: { oracle_text: text, type_line: 'Enchantment — Aura Role' },
    ir: { faces: [{ types: { card: ['Enchantment'], sub: ['Aura', 'Role'], super: [] }, mana_cost: '', colors: [], keywords: [{ name: 'Enchant', param: 'creature' }], abilities }] } });
  Object.assign(def, { isToken: true, layout: 'token', role: kind, roleBase: kind === 'cursed' ? { p: 1, t: 1 } : null, roleGrant: GRANTS[kind] || null });
  DEFS.set(kind, def);
  return def;
}
// The creature's own triggered abilities a Role gives it ("Whenever this creature attacks, …"): Game#rules / #_emit.
const GRANTS = {
  sorcerer: { granted: true, idx: 'role:sorcerer', a: { kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you' }, effects: [{ op: 'scry', n: { kind: 'fixed', value: 1 }, text: 'scry 1' }], text: 'Whenever this creature attacks, scry 1.' } },
  'young hero': { granted: true, idx: 'role:young hero', a: { kind: 'triggered', trigger: { event: 'attack', subject: { or_self: true }, controller_scope: 'you' }, effects: [], text: 'Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it.' },
    // An intervening "if" (603.4): checked as it triggers and again as it resolves.
    check: (g, ctx) => ctx.src.zone === 'battlefield' && (ctx.src.home || g).chars(ctx.src).toughness <= 3,
    run: (g, ctx) => { const o = ctx.src, h = o.home || g; if (o.zone !== 'battlefield' || h.chars(o).toughness > 3) return; h.addCounter(o, '+1/+1', 1); g.note(`    ${o.def.name} gets a +1/+1 counter (Young Hero)`); } },
};

let TS = 0;
/** Is `o` a creature a Role can be attached to (enchant creature; 303.4i)? */
function canHost(o) { return !!o && !o.kind && o.zone === 'battlefield' && !!o.def && (o.home ? o.home.isCreature(o) : true); }
const ANAPHOR = /\battached to (?:it|that creature|each of them|them)\b/i;

/**
 * Make the Role(s) of create_token effect `e`. While announcing: choose the target creature (the effect's own target, or the
 * split-off attach clause's) and return false. On resolution: create the token attached to each creature still legal.
 */
function create(g, e, ctx, kind, E) {
  const next = ctx.next && ctx.next.op === 'attach' ? ctx.next : null;
  if (next) (ctx.roleAttach = ctx.roleAttach || new Set()).add(next);
  const words = String(e.text || '') + ' ' + String((next && next.text) || '');
  const own = e.target && e.target.object && E.isTargeted(e) && !ANAPHOR.test(e.text || '') ? e : null;
  const te = own || (next && next.target && next.target.object && E.isTargeted(next) && !ANAPHOR.test(next.text || '') ? next : null);
  if (te) {
    const f = te.target.object;
    const harm = kind === 'cursed';
    const hosts = E.chosen(g, te, ctx, () => {
      const T = g.table, all = T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf;
      const cands = all.filter(o => canHost(o) && E.legalTarget(g, o, ctx) && (!f || require('./filter').matches(g, f, o, ctx.src, ctx.evt && ctx.evt.obj)));
          if (!cands.length) return [];
      // The person is offered every legal creature. The AI puts a Cursed Role on an opponent's best creature (on its own
      // weakest when the card says "you control"), the others on its own best creature (an opponent's when it must).
      if (g.isHuman && g.live && g.live.choose) {
        const nm = roleDef(kind).name, src = ctx.src ? ctx.src.def.name + ': c' : 'C', up = !!te.target.up_to;
        const mine = cands.filter(o => (o.home || g) === g), dflt = (harm ? cands.filter(o => (o.home || g) !== g) : mine).slice(0, 1);
        return g.live.choose({ what: 'targets', purpose: 'role', text: `${src}hoose ${up ? 'up to one creature' : 'a creature'} to get the ${nm} Role`, cands, min: up ? 0 : Math.min(1, cands.length), max: 1, dflt: dflt.length || up ? dflt : cands.slice(0, 1), source: ctx.src }) || [];
      }
      if (g.isHuman) return g.pilot.chooseCreatures(g, cands, 1, 'role', ctx).slice(0, 1);
      const foe = cands.filter(o => (o.home || g) !== g), mine = cands.filter(o => (o.home || g) === g);
      if (harm && foe.length) return g.pilot.chooseEnemyTargets(g, foe, 1, 'cursed', () => foe).slice(0, 1);
      if (harm) return mine.slice().sort((a, b) => g.chars(a).power - g.chars(b).power).slice(0, 1);
      if (mine.length) return g.pilot.chooseCreatures(g, mine, 1, 'role', ctx).slice(0, 1);
      if (te.target.up_to) return [];
      return foe.slice().sort((a, b) => (a.home || g).chars(a).power - (b.home || g).chars(b).power).slice(0, 1);
    });
    if (ctx.announcing) return false;
    return make(g, hosts, kind, ctx);
  }
  if (ctx.announcing) return false;
  // "…attached to it / that creature": the creature the trigger is about, the one the clause before acted on, the source.
  let host = null;
  if (/\battached to (?:it|that creature)\b/i.test(words) || ANAPHOR.test(words) || (!e.target && next && !next.target)) {
    const evtObj = ctx.evt && ctx.evt.obj;
    host = [ctx.aimed && ctx.aimed[ctx.aimed.length - 1], (ctx.last || []).find(canHost), evtObj, ctx.src].find(canHost) || null;
    if (ctx.trigger && canHost(evtObj) && evtObj !== ctx.src && !ctx.aimed) host = evtObj;
  }
  if (!host) { g.skip(E.cardName(ctx), 'Role token: the creature it is attached to is not read: ' + String(e.text || '').slice(0, 70)); return false; }
  return make(g, [host], kind, ctx);
}
function make(g, hosts, kind, ctx) {
  let any = false;
  for (const host of hosts) {
    if (!canHost(host)) { g.note(`    no ${kind} Role is created (nothing to attach it to)`); continue; }   // 303.4i
    const o = g.createToken(roleDef(kind), {});
    if (!o) continue;
    o.attachedTo = host; o.roleTs = ++TS; g.dirty(); if (host.home && host.home !== g) host.home.dirty();
    g.note(`    create a ${roleDef(kind).name} Role token attached to ${host.home && host.home !== g ? host.home.name + "'s " : ''}${host.def.name}`);
    any = true;
  }
  ctx.roleMade = any;
  return any;
}
/** 704.5y: a permanent with two or more Roles one player controls attached to it: all but the newest go to the graveyard. */
function sba(g) {
  const by = new Map();
  for (const o of g.bf) if (o.def.role && o.attachedTo && o.attachedTo.zone === 'battlefield') { const l = by.get(o.attachedTo) || []; l.push(o); by.set(o.attachedTo, l); }
  let changed = false;
  for (const [host, list] of by) {
    if (list.length < 2) continue;
    const newest = list.reduce((a, b) => ((b.roleTs || 0) > (a.roleTs || 0) ? b : a));
    for (const o of list) if (o !== newest) { g.note(`    ${o.def.name} Role is put into the graveyard (only the newest Role stays on ${host.def.name})`); g.move(o, 'graveyard'); changed = true; }
  }
  return changed;
}
/** The Roles any player controls attached to `o` (for Cursed's base 1/1 and the granted triggers). */
function rolesOn(g, o) {
  const T = g.table, out = [];
  for (const h of T ? T.games : [g]) for (const x of h.bf) if (x.def.role && x.attachedTo === o) out.push(x);
  return out;
}

// ── the deck check ────────────────────────────────────────────────────────────────────────────────────────────────────
// The sentences that make Roles the kernel reads (create(): a target, or "it" / "that creature").
const READ = [
  /^create an? (?:cursed|monster|royal|sorcerer|virtuous|wicked|young hero) role token attached to (?:up to one )?(?:another |other )?target creature(?: you control| an opponent controls| you don't control)?\.?$/i,
  /^create an? (?:cursed|monster|royal|sorcerer|virtuous|wicked|young hero) role token attached to (?:it|that creature)\.?$/i,
];
/** What of this card's Roles is not read: [reason]. */
function audit(def) {
  const out = [];
  for (const d of [def, def.backDef].filter(Boolean)) {
    const text = String(d.faceText || d.text || '').replace(/\([^)]*\)/g, ' ');
    for (const s of text.split(/\n|(?<=\.)\s+(?=[A-Z•])/)) {
      if (!/\brole token\b/i.test(s)) continue;
      const clause = s.replace(/^\s*(?:[IVX]+(?:, [IVX]+)* —|•)\s*/, '').replace(/^[^:"]*?:\s*(?=create\b)/i, '').replace(/^(?:when|whenever|at)\b[^,]*,\s*(?:if [^,]*,\s*)?(?:you may pay \{\d+\}\. if you do, )?/i, '').replace(/^if you do, /i, '').trim();
      if (READ.some(re => re.test(clause))) continue;
      // Not Dead After All: the Role is made by a trigger the creature gains, "attached to it" = that creature, returned.
      if (/^until end of turn, target creature you control gains "when this creature dies, return it to the battlefield tapped under its owner's control, then create an? (?:cursed|monster|royal|sorcerer|virtuous|wicked|young hero) role token attached to it\."\s*$/i.test(s.trim())) continue;
      out.push('Role token: not read: ' + s.trim().slice(0, 90));
    }
  }
  return out;
}

const anyMade = () => TS > 0;
module.exports = { ROLES, KINDS, kindOf, roleDef, create, sba, rolesOn, audit, anyMade };
