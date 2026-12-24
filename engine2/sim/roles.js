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

/**
 * The Role a create_token effect makes and the creature it goes on: read/create_token.js rd.role (P40b; the words are read
 * there, by read/keyword.js roleSentence), or null. An engine-built effect with no reading is read on the spot.
 */
function roleOf(e, ctx) {
  if (!e || !e.token) return null;
  let rd = e.rd && e.rd.key != null ? e.rd : null;
  if (!rd) { const a = ctx && ctx.rec && ctx.rec.a; rd = require('./read/create_token').read(e, a || (ctx && ctx.abilityText ? { text: ctx.abilityText } : null), ctx && ctx.src && ctx.src.def, null, null, null, ctx && ctx.next ? [e, ctx.next] : [e]); }
  return (rd && rd.role) || null;
}
const kindOf = e => { const r = roleOf(e, null); return r ? r.kind : null; };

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

/**
 * Make the Role of create_token effect `e` (its reading `role`: rd.role). While announcing: choose the target creature (the
 * effect's own target, or the split-off attach effect's: role.via) and return false. On resolution: create the token
 * attached to each creature still legal. host 'that': the creature the ability acted on or is about.
 */
function create(g, e, ctx, role, E) {
  const kind = role.kind;
  const next = ctx.next && ctx.next.op === 'attach' ? ctx.next : null;
  if (next) (ctx.roleAttach = ctx.roleAttach || new Set()).add(next);
  if (role.unread) { if (!ctx.announcing) g.skip(E.cardName(ctx), 'Role token: not read: ' + role.unread); return false; }
  if (role.host === 'each') { if (!ctx.announcing) g.skip(E.cardName(ctx), 'Role token: one for each, outside its repeat'); return false; }   // T222: made by effects.js runList (roles_each) only
  const te = role.host === 'target' ? (role.via === 'next' ? next : e) : null;
  if (role.host === 'target' && !te) { if (!ctx.announcing) g.skip(E.cardName(ctx), 'Role token: the attach clause with the target is missing'); return false; }
  if (te) {
    // e2 (Giant Inheritance): the data's "; token attached to it" is a note on the Role, read above, not words of the host's filter
    const f0 = te.target.object, f = f0 && /; token attached to it$/.test(f0.text || '') ? Object.assign({}, f0, { text: f0.text.replace(/; token attached to it$/, '') }) : f0;
    const harm = kind === 'cursed';
    const hosts = E.chosen(g, te, ctx, () => {
      const T = g.table, all = T ? T.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf;
      const cands = all.filter(o => canHost(o) && (!role.attacking || !!o.attacking) && E.legalTarget(g, o, ctx) && (!f || require('./filter').matches(g, f, o, ctx.src, ctx.evt && ctx.evt.obj)));
      if (!cands.length) return [];
      // The person is offered every legal creature. The AI puts a Cursed Role on an opponent's best creature (on its own
      // weakest when the card says "you control"), the others on its own best creature (an opponent's when it must).
      if (g.isHuman && g.live && g.live.choose) {
        const nm = roleDef(kind).name, src = ctx.src ? ctx.src.def.name + ': c' : 'C', up = !!role.upTo;
        const mine = cands.filter(o => (o.home || g) === g), dflt = (harm ? cands.filter(o => (o.home || g) !== g) : mine).slice(0, 1);
        return g.live.choose({ what: 'targets', purpose: 'role', text: `${src}hoose ${up ? 'up to one creature' : 'a creature'} to get the ${nm} Role`, cands, min: up ? 0 : Math.min(1, cands.length), max: 1, dflt: dflt.length || up ? dflt : cands.slice(0, 1), source: ctx.src }) || [];
      }
      if (g.isHuman) return g.pilot.chooseCreatures(g, cands, 1, 'role', ctx).slice(0, 1);
      const foe = cands.filter(o => (o.home || g) !== g), mine = cands.filter(o => (o.home || g) === g);
      if (harm && foe.length) return g.pilot.chooseEnemyTargets(g, foe, 1, 'cursed', () => foe).slice(0, 1);
      if (harm) return mine.slice().sort((a, b) => g.chars(a).power - g.chars(b).power).slice(0, 1);
      if (mine.length) return g.pilot.chooseCreatures(g, mine, 1, 'role', ctx).slice(0, 1);
      // a creature this same spell or ability takes control of (Twisted Fealty) is the AI's own by the time the Role is made
      { const taking = ctx.picked ? [...ctx.picked].filter(([k]) => k && k.op === 'gain_control').flatMap(([, v]) => [].concat(v || [])).filter(o => foe.includes(o)) : [];
        if (!harm && taking.length) return taking.slice(0, 1); }
      if (role.upTo) return [];
      return foe.slice().sort((a, b) => (a.home || g).chars(a).power - (b.home || g).chars(b).power).slice(0, 1);
    });
    if (ctx.announcing) return false;
    return make(g, hosts, kind, ctx);
  }
  if (ctx.announcing) return false;
  // "…attached to it / that creature": the creature the clause before acted on, the trigger's creature, the source.
  const evtObj = ctx.evt && ctx.evt.obj;
  let host = [ctx.aimed && ctx.aimed[ctx.aimed.length - 1], (ctx.last || []).find(canHost), evtObj, ctx.src].find(canHost) || null;
  if (ctx.trigger && canHost(evtObj) && evtObj !== ctx.src && !ctx.aimed) host = evtObj;
  if (!host) { g.note(`    no ${kind} Role is created (nothing to attach it to)`); ctx.roleMade = false; return false; }   // 303.4i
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

// ── the deck check: the sentences that make Roles are read by read/keyword.js (rdKw['role token']); an unread one is
// recorded by Game#audit (unreadOf) and gives the card words:keyword:role in the card lock. Nothing more here.
function audit() { return []; }

const anyMade = () => TS > 0;
module.exports = { ROLES, KINDS, kindOf, roleOf, roleDef, create, make, sba, rolesOn, audit, anyMade };
