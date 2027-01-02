'use strict';
// Reader for the part create_token (P5, 9 Dec): every wording decision about "create <N> <token>", token copies, keyword
// actions that make a token (incubate, populate, squad, offspring), emblems, and the replacements that change what is
// created (Doubling Season, Academy Manufactor, Chatterfang, Draconic Visitor …) is made here, once, when the card is
// loaded. The handler (effects.js OPS.create_token), runList's create_token cases and rules.js classifyReplacement read only
// the fields written under `e.rd`:
//
//   key        the words it was read from (an effect copied with other words is read again)
//   form       'make'        tokens of `e.token` (characteristics from the data: name, types, P/T, colours, quoted text)
//              'copy'        tokens that are copies of something (707.2 copiable values): `copy` (below)
//              'incubate'    one Incubator token with N +1/+1 counters (701.53a)
//              'populate'    a copy of a creature token you control (701.36a; not a target)
//              'modify_until' such a replacement for a while (Kaya, Geist Hunter −2): `mod`, `until` 'eot'
//              'manifest'    manifest / manifest dread / cloak filed as a token (a face-down 2/2; play_from_zone's path)
//              'emblem'      an emblem (114) with the token's text
//              'modify'      a replacement that changes what is created (616): `mod` (below)
//              'none'        nothing of its own (the copy "those tokens" with nothing copied; a record only naming the
//                            Army the amass keyword action makes, which runList does)
//   tapped     the tokens enter tapped
//   attacking  'src' (attacking whom the source attacks, or the attacked player of the event) | 'each_opp' (one for
//              each opponent, attacking that player) | null
//   offer      "Each opponent may create …" (tempting offer): each opponent chooses; runList asks them (ctx.tempted)
//   sameForAttackers  Curse of Opulence's "Each opponent attacking that player does the same"
//   pt         the P/T when the data's is "X/X" or not a number: { x: 'x' } (the spell's X), { x: 'x_many' } (X tokens, each
//              X/X), { x: 'hand' } (cards in your hand), { x: 'where', what } (X read as it resolves), { half: true } (half
//              the copied creature's, Saw in Half: in `copy.except`)
//   die        "a number of tokens equal to the result" of a d<N> roll: N
//   everyBasic { name }: a colourless land token with every basic land type (Overlord of the Hauntwoods)
//   copy       { of, except, n } — of: 'target' (a target permanent/card, chosen on the stack), 'self' (this permanent),
//              'it_left' (this card after it left: "dies, create a token that's a copy of it"), 'evt' (the permanent the
//              trigger is about: "that creature", "it"), 'last' (what the effect before it moved/exiled: "copy of it",
//              eternalize/embalm's card), 'equipped' / 'enchanted' (the host of this Equipment / Aura), 'exiled_with'
//              (a card exiled with this permanent, Mimic Vat), 'sacrificed' (the sacrificed creature), 'copy_of' (the
//              permanent repeat_for_each is on, Second Harvest), 'those' (more of the copies just made, Rite of
//              Replication kicked), 'chosen' (the creature the ability's first copy copied: "each opponent may create a
//              token that's a copy of that creature", Tempt with Reflections), 'opp_choice' (one creature each opponent
//              controls, chosen as it resolves; one of them is copied, Benthic Anomaly)
//              except: null | { pt [p,t], colors, subs (instead of its creature types), addTypes, addSubs (in addition),
//              notLegendary, legendary, noManaCost, half (Saw in Half), sumPT (the chosen creatures' total P/T), haste,
//              abilities (quoted text added), unread }; eternalize / embalm with no reminder text get the rules' except
//              leave: as `leave` below, for the copies
//   leave      { act: 'sacrifice'|'exile', when: 'end'|'combat', unless: null|'blessing' }: "Sacrifice / exile it (them) at
//              the beginning of the next end step / at end of combat" — a delayed trigger for the tokens made (603.7)
//   perOpp     "For each opponent, create … attacking that player" (Adeline): YOU create one per opponent
//   who        'exiled_owner': the owner of the card exiled with this permanent creates them (Skyclave Apparition); 'enchanted': the player
//              this Aura enchants (Overencumbered)
//   n          the amount when the data's is wrong: "X, the number of …" (the prefix dropped); incubate N / X
//   mod        { kind: 'mult', k, creatures, scope: 'you'|'any' } | { kind: 'extra', token, per|n } (those plus more) |
//              { kind: 'replace', type, token } (tokens of that type become this one) | { kind: 'set', only, tokens, plus }
//              ("one of each" / "plus an additional")
//   unread     the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily by the handler for effects built at run time.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const CARD_TYPES = new Set(['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'kindred', 'tribal']);
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);

// The "copy" clause: "token(s) that's/that are (a) cop(y|ies) of <what>[, except <…>]"
const COPY = /\b(?:tokens?|token copy|tokens? copies) (?:that'?s|that is|that are|which is)? ?(?:a |an )?(?:tapped |tapped and attacking )?(?:cop(?:y|ies)) of (.+?)(?:(?:,| —)? except (.+?))?(?:\.(?:\s|$)|$)|\btoken cop(?:y|ies) of (.+?)(?:(?:,| —)? except (.+?))?(?:\.(?:\s|$)|$)/;

/** What a copy is a copy of, from the words after "copy of". */
function copyOf(w, e, where, self) {
  w = w.replace(/^(?:a|an|one) /, '').trim();
  if (self && (w === self || w.startsWith(self + ' ') || w.startsWith(self + ','))) return 'self';
  if (self && self.includes(',') && w === self.split(',')[0] && w.length >= 3) return 'self';   // (e2 Jace, Mirror Mage: "a copy of Jace": the short name)
  if (/^(?:another )?target\b/.test(w) || (e.target && e.target.n_targets && !/^(it|that|this|equipped|enchanted|the sacrificed|a card exiled|the exiled)\b/.test(w))) return 'target';   // (T29: "a copy of the exiled card" names no target: Mardu Siegebreaker)
  if (/^(this creature|this permanent|this artifact|this enchantment|this land|this card|this token|this vehicle|this equipment)\b/.test(w)) return 'self';
  if (/^(equipped creature)\b/.test(w)) return 'equipped';
  if (/^(enchanted creature|enchanted permanent|enchanted artifact|enchanted land|enchanted enchantment)\b/.test(w)) return 'enchanted';   // (T11: Mechanized Production's artifact)
  if (/^(?:(?:a|the) )?(?:creature )?card (?:you )?exiled with (?:this|cards named)\b|^the exiled card\b|^the exiled creature card\b/.test(w)) return 'exiled_with';
  if (/^the sacrificed creature\b/.test(w)) return 'sacrificed';
  if (/^the blighted creature\b/.test(w)) return 'blighted';   // trip3 (Grub, Notorious Auntie): the creature the blight before it put the counters on (effects.js ctx.blighted)
  if (/^that permanent\b|^that token\b/.test(w)) return 'copy_of';
  if (/^(it|that creature|that card|that artifact|that permanent|that enchantment|that land|the creature|them)\b/.test(w)) return where === 'it_left' ? 'self' : 'evt';
  return null;
}

/** "except …" → the exception's fields (707.9b), or { unread } when not understood. */
function exceptOf(x) {
  const out = {};
  const Q = [];
  let t = norm(x).replace(/\s*\([^)]*\)/g, '').replace(/"[^"]*"/g, m => { Q.push(m.slice(1, -1).replace(/[.,]$/, '') + '.'); return '\u0001' + (Q.length - 1) + '\u0001'; }).toLowerCase().replace(/\.$/, '');
  const parts = t.split(/,? and (?=it |its |the token |their |they |it'?s |this token |has |have |is |are |loses )|, (?=it |its |the token |their |they |it'?s |is |has |loses )|,? and it /);
  const quoted = s => s.replace(/\u0001(\d+)\u0001/g, (_, i) => '"' + Q[+i] + '"');
  for (let p of parts) {
    p = p.trim().replace(/^(?:the token|this token|they|each of them|those tokens|the tokens) /, 'it ').replace(/^(has|have|is|are|loses) /, 'it $1 ').replace(/^it have /, 'it has ').replace(/^it are /, 'it is ').replace(/^it aren'?t /, "it isn't ").replace(/^they(?:'re| are) /, "it's ").replace(/^it'?s not /, "it isn't ");
    let m;
    if (/^it (?:isn'?t|is not) legendary$|^it'?s not legendary$/.test(p)) { out.notLegendary = true; continue; }   // (e2 Jace, Mirror Mage: "it's not legendary")
    // e2 (Jace, Mirror Mage): "its starting loyalty is 1" (707.9b, 306.5b): the copy enters with that loyalty
    if ((m = /^its starting loyalty is (\d+)$/.exec(p))) { out.loyalty = +m[1]; continue; }
    if (/^(?:it'?s|it is) legendary$/.test(p)) { out.legendary = true; continue; }
    if (/^(?:it )?has no mana cost$/.test(p)) { out.noManaCost = true; continue; }
    if (/^it loses all other card types(?: and creature types)?$|^it loses all other card types and creature types$/.test(p)) { out.onlyTypes = true; continue; }
    if ((m = /^its name is ([a-z' ,-]+)$/.exec(p))) { out.name = m[1].replace(/\b\w/g, c => c.toUpperCase()).replace(/'S\b/g, "'s"); continue; }
    if (/^(?:their|its) power is half that creature'?s power$|^(?:their|its) toughness is half that creature'?s toughness$|^round up each time$/.test(p)) { out.half = true; continue; }
    // (T326: "except it has haste and loses soulbond" (Mirage Phalanx): a keyword the copy does not have, 707.9b)
    if ((m = /^it loses ([a-z]+)$/.exec(p)) && m[1] !== 'all') { out.loseKw = (out.loseKw || []).concat([m[1]]); continue; }
    if ((m = /^it (?:has|gains) (.+)$/.exec(p))) {
      const q = []; const rest = m[1].replace(/\u0001(\d+)\u0001/g, (_, i) => { q.push(Q[+i]); return ''; }).replace(/,? and\s*$|^\s*and |,\s*$/g, '').trim();
      const kws = rest ? rest.split(/,? and |, /).map(y => y.trim()).filter(Boolean) : [];
      if (kws.some(k => !/^[a-z]+(?: [a-z]+)?(?: \d+)?$/.test(k))) { out.unread = 'except: ' + quoted(p).slice(0, 100); return out; }
      if (kws.length) out.kw = (out.kw || []).concat(kws); if (q.length) out.abilities = (out.abilities || []).concat(q); continue; }
    if ((m = /^(?:it'?s|it is) (?:an? )?(.+)$/.exec(p))) {
      let w = m[1];
      let addition = false, loses = false;
      { const am = / in addition to (?:its|their) other (?:types|colors and types|creature types)$/.exec(w); if (am) { addition = true; w = w.slice(0, am.index); } }
      { const lm = / and loses all other card types(?: and creature types)?$/.exec(w); if (lm) { loses = true; w = w.slice(0, lm.index); } }
      let withPart = null; { const wm = / with (.+)$/.exec(w); if (wm) { withPart = wm[1]; w = w.slice(0, wm.index); } }
      const pm = /^(\d+)\/(\d+)\s*/.exec(w); if (pm) { out.pt = [+pm[1], +pm[2]]; w = w.slice(pm[0].length); }
      // (T326: "a legendary 4/4 Human Villain creature" (Absorbing Man): the size after the supertype)
      else { const lm = /^legendary (\d+)\/(\d+)\s+/.exec(w); if (lm) { out.pt = [+lm[1], +lm[2]]; w = 'legendary ' + w.slice(lm[0].length); } }
      const ws = w.split(/[\s,]+/).filter(y => y && y !== 'and');
      const cols = [], types = [], subs = [];
      for (const y of ws) { if (COL[y]) cols.push(COL[y]); else if (y === 'colorless') cols.push('C'); else if (CARD_TYPES.has(y.replace(/s$/, ''))) types.push(y.replace(/s$/, '')); else if (/^[a-z][a-z'-]*$/.test(y)) subs.push(y); else { out.unread = 'except: ' + quoted(p).slice(0, 100); return out; } }
      if (withPart) {
        if (withPart === 'no mana cost') out.noManaCost = true;
        else {
          const q = []; const rest = withPart.replace(/\u0001(\d+)\u0001/g, (_, i) => { q.push(Q[+i]); return ''; }).replace(/,? and\s*$|,\s*$/g, '').trim();
          const kws = rest ? rest.split(/,? and |, /).map(y => y.trim()).filter(Boolean) : [];
          if (kws.some(k => !/^[a-z]+(?: [a-z]+)?(?: \d+)?$/.test(k))) { out.unread = 'except: ' + quoted(p).slice(0, 100); return out; }
          if (kws.length) out.kw = (out.kw || []).concat(kws); if (q.length) out.abilities = (out.abilities || []).concat(q);
        }
      }
      if (addition) { if (cols.length) out.addColors = cols.filter(c => c !== 'C'); if (types.length) out.addTypes = types; if (subs.length) out.addSubs = subs; }
      else { if (cols.length) out.colors = cols.filter(c => c !== 'C'); if (types.length) out.types = types; if (subs.length) out.subs = subs; if (loses) out.onlyTypes = true; }
      if (!pm && !cols.length && !types.length && !subs.length && !withPart) { out.unread = 'except: ' + quoted(p).slice(0, 100); return out; }
      continue;
    }
    out.unread = 'except: ' + quoted(p).slice(0, 100); return out;
  }
  // mix9 (Hofri Ghostforge): 'it has "When this token leaves the battlefield, return the exiled card to its owner's graveyard."': the
  // card it was copied from goes back as the token leaves (effects.js token copy: Game#move exileUntil, to the graveyard)
  if (out.abilities) { const keep = out.abilities.filter(t => !/^when this token leaves the battlefield, return the exiled card to its owner'?s graveyard\.?$/i.test(String(t).trim())); if (keep.length < out.abilities.length) { out.leaveReturnExiled = true; if (keep.length) out.abilities = keep; else delete out.abilities; } }
  return out;
}

/**
 * "Sacrifice / exile it (them, that token) at the beginning of the next end step / at end of combat" after the create → leave
 * {act, when}, or null when a later exile effect of the ability says it in its own words (the exile handler does it then).
 * A later effect with no words of its own (only a condition, Elemental Mastery's "Exile them …") or a later "Sacrifice it …"
 * with no target (sacrifice_forced reads that as an opponent's edict, Feldon) leaves it here.
 */
function leaveOf(e, aw, effs) {
  const lm = /\b(exile|sacrifice) (?:it|that token|those tokens|them|the token|the tokens|that creature)? ?(at end of combat|at the beginning of the next end step)\b|\bat (end of combat|the beginning of the next end step), (exile|sacrifice) (?:it|that token|those tokens|them|the token)\b/.exec(aw.slice(Math.max(0, aw.search(/\bcop|\bcreate/))));
  if (!lm) return null;
  // "… exile those tokens unless you have the city's blessing" (Tilonalli's Summoner): checked when it would happen
  const rest = aw.slice(aw.indexOf(lm[0]) + lm[0].length);
  // T326 (Sauron, the Necromancer): "… exile that token unless Sauron is your Ring-bearer": checked when it would happen (701.54)
  const unless = /^,? unless you have the city'?s blessing\b/.test(rest) ? 'blessing' : /^,? unless (?:~|this creature|[a-z][a-z' -]*?) is your ring-bearer\.?$/.test(rest) ? 'ringbearer' : /^,? unless\b/.test(rest) ? 'other' : null;
  // (the data's own exile effect of that sentence is this one's: claimed, effects.js runList skips it)
  if (unless === 'ringbearer') for (const x of (effs || []).slice((effs || []).indexOf(e) + 1)) if (x && x.op === 'exile' && /^at the beginning of the next end step, exile (?:that token|it) unless [a-z][a-z' -]*? is your ring-bearer\.?$/.test(lc(x.text).trim())) { try { Object.defineProperty(x, 'rdBy', { value: 'create_token', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
  // "At the beginning of the next end step, sacrifice that token unless you pay an amount of {E} equal to its mana value"
  // (Satya): a later effect of the ability carries that as its own condition, and the flow does it (effects.js run, flow 21)
  if (unless === 'other' && /^,? unless you pay an amount of \{e\} equal to its mana value\b/.test(rest)
      && (effs || []).slice((effs || []).indexOf(e) + 1).some(x => x && x.condition && /unless you pay an amount of \{e\} equal to its mana value/i.test(JSON.stringify(x.condition)))) return null;
  if (unless === 'other') return { unread: 'leaves unless: ' + rest.slice(0, 60) };
  const later = (effs || []).slice((effs || []).indexOf(e) + 1).some(x => x && x.op === 'exile' && /^exile (?:that token|those tokens|the tokens?|it|them|that creature) at the beginning of the next end step/.test(lc(x.text)));
  return later ? null : { act: lm[1] || lm[4], when: /combat/.test(lm[2] || lm[3]) ? 'combat' : 'end', unless };
}

/** A replacement that changes what is created (616) → mod, or null. */
function modOf(e, a, effs) {
  const at = lc(a && a.text), head = at.split('instead')[0];
  const formula = lc(e.n && e.n.formula), scope = (a && a.applies_to) || (e.target && e.target.object) || null;
  // "If one or more artifact tokens would be created under your control, that many 5/5 red Dragon creature tokens with
  // flying are created instead" (Draconic Visitor) / "If you would create a Fish token, create a 3/3 … Shark … instead".
  { const m = /^if one or more ([a-z]+) tokens would be created under your control, that many .+ are created instead\.?$/.exec(at) || /^if you would create an? ([a-z]+) token, create an? .+ token instead\.?$/.exec(at);
    if (m && effs.length === 1 && e.token) return { kind: 'replace', type: m[1], token: e.token }; }
  // "If you would create a Treasure, instead create those tokens plus an additional Treasure" / "one of each".
  if (effs.every(x => x.op === 'create_token' && x.token && (!x.n || x.n.kind === 'fixed'))) {
    const would = /if you would create (.+?\btokens?\b|[^,]+),/.exec(head);     // "a Clue, Food, or Treasure token," (a list)
    const named = would ? effs.map(x => lc(x.token.name)).filter(n => new RegExp('\\b' + n + '\\b').test(would[1])) : [];
    const subScope = ((scope && scope.sub) || []).map(lc);
    const only = named.length ? named : subScope;
    if (only.length && (effs.length > 1 || /plus an? additional|instead create/.test(at))) return { kind: 'set', only, tokens: effs.map(x => x.token), plus: /plus an? additional/.test(at) };
  }
  if (!/\bwould be created\b|\bwould create\b/.test(at)) return null;
  // "If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token" (Jolene)
  // / "If one or more tokens would be created under your control, those tokens plus a Mutagen token are created instead"
  { const pm = /\bthose tokens plus (?:an additional|an?|one) ([a-z]+) token\b/.exec(at);
    if (pm && e.token) {
      const would = /^if you would create (?:one or more |an? )?([a-z]+) tokens?\b/.exec(at);
      if (would && would[1] !== 'tokens') return { kind: 'set', only: [would[1].replace(/s$/, '')], tokens: [e.token], plus: true };
      if (/^if one or more tokens would be created under your control\b/.test(at)) return { kind: 'extra', token: e.token, n: 1 };
    } }
  const k = /three times that many/.test(formula + ' ' + at) ? 3 : /twice that many|double/.test(formula + ' ' + at) ? 2 : null;
  const creatures = /one or more creature tokens\b/.test(head);
  const scopeAny = /^if (?:one or more )?(?:creature )?tokens? would be created(?:,|\s*$)/.test(head.trim()) && !/under your control/.test(head);
  if (k && !e.token) return { kind: 'mult', k, creatures, scope: scopeAny ? 'any' : 'you' };
  if (k && e.token && !/plus/.test(at)) return { kind: 'mult', k, creatures, scope: scopeAny ? 'any' : 'you' };
  if (e.token && /^that many$/.test(formula.trim())) return { kind: 'extra', token: e.token, per: true };
  if (e.token && e.n && e.n.kind === 'fixed' && /plus an? additional|plus a /.test(at)) return { kind: 'extra', token: e.token, n: e.n.value || 1 };
  return null;
}

function walk(effs, a, def, where, ptext) {
  let prev = null;
  for (const e of effs || []) {
    if (!e) continue;
    if (e.op === 'create_token') read(e, a, def, where, ptext, prev, effs);
    prev = e;
    const pt = e.text || ptext;
    walk(e.sub, a, def, where, pt); walk([].concat(e.then || []), a, def, where, pt); walk([].concat(e.else || []), a, def, where, pt);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def, where);
  }
}

function parse(def) {
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'activated' };
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, def, W[k]); }
  for (const a of def.abilities || []) if (a && a.effects) walk(a.effects, a, def, a.kind === 'replacement' ? 'replacement' : a.kind === 'triggered' ? 'triggered' : a.kind);
}

/**
 * P40b: a Role token effect's reading, or null when the effect makes no Role.
 *   { kind, host: 'target', via: 'own' | 'next', upTo, other, whose }  the Role's creature is a target, chosen as the spell or
 *        ability goes on the stack: the effect's own target, or (via 'next') the "attach" effect the data split off after it
 *   { kind, host: 'that' }  "attached to it / that creature" (roles.js: the creature the ability acted on or is about)
 *   { kind, unread }        the sentence (from the effect's words, else the ability's) is not read
 */
function roleOf(e, tok, t, aw, effs) {
  const RK = require('./keyword');
  const kind = RK.roleKindOf(tok, t || aw);
  if (!kind) return null;
  const sens = [t].concat(String(aw || '').split(/(?<=[.!"])\s+/)).filter(Boolean);
  let r = null;
  for (const s of sens) { const x = RK.roleSentence(s); if (x && x.kind === kind) { r = x; break; } }
  if (!r) return { kind, unread: 'the sentence that makes it: ' + (t || aw).slice(0, 100) };
  if (r.unread || r.host !== 'target') return r;
  const tgt = x => !!(x && x.target && x.target.object && x.target.n_targets);
  if (tgt(e)) return Object.assign({ via: 'own' }, r);
  const list = effs || [], nx = list[list.indexOf(e) + 1];
  if (nx && nx.op === 'attach' && tgt(nx)) return Object.assign({ via: 'next' }, r);
  return { kind, unread: 'the target creature is not in the card data: ' + (t || aw).slice(0, 100) };
}

function read(e, a, def, where, ptext, prev, effs) {
  if (!e || e.op !== 'create_token') return null;
  const text = norm(e.text), at = norm(a && a.text);
  const key = text + '|' + JSON.stringify(e.token || null) + '|' + JSON.stringify(e.n || null) + '|' + ((e.target && e.target.who) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = e.rd = { key, form: 'make', tapped: false, attacking: null };
  const t = lc(text).replace(/^(?:then |and |, )/, '').replace(/\.$/, '');
  const aw = lc(at), pw = lc(ptext);
  const tok = e.token || null, name = lc(tok && tok.name), ab = lc(tok && tok.abilities_text);
  // trip3 (The Book of Vile Darkness): "Create Vecna, a legendary 8/8 black Zombie God creature token with indestructible and all triggered
  // abilities of the exiled cards.": the subtypes the data drops, and the abilities of the cards its cost exiled (effects.js create_token
  // rd.exiledTrigs: ctx.exiledWay)
  { const vm = tok && ab === 'indestructible and all triggered abilities of the exiled cards' && /^create [a-z ,']+, a legendary \d+\/\d+ [a-z]+ ((?:[a-z]+ )+)creature token with indestructible and all triggered abilities of the exiled cards$/.exec(t);
    if (vm) { rd.token = Object.assign({}, tok, { types: 'Legendary Creature — ' + vm[1].trim().split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' '), abilities_text: 'Indestructible' }); rd.exiledTrigs = true; return rd; } }
  // trip3 (Liege of the Hollows): "each player may pay any amount of mana. Then each player creates a number of 1/1 green Squirrel creature
  // tokens equal to the amount of mana they paid this way": each player in turn pays, then makes that many (effects.js each_pay_make)
  if (tok && /\beach player may pay any amount of mana\. then each player creates a number of [0-9a-z\/ ]+ creature tokens equal to the amount of mana they paid this way\.?$/.test(aw)) { rd.form = 'each_pay_make'; return rd; }
  /* c5c34c (Development): "Create a 3/1 red Elemental creature token unless any opponent has you draw a card. Repeat this process two more
     times.": three times, each opponent in turn may have you draw a card instead (effects.js devPunish); the draw and the repeat are its words */
  { const DEV = /\bcreate a 3\/1 red elemental creature token unless any opponent has you draw a card\. repeat this process two more times\.?(?:$|\n| \/\/)/;
    if (tok && e.condition && /^unless any opponent has you draw a card$/i.test(String(e.condition.text || '').trim()) && (DEV.test(aw) || DEV.test(lc((def && def.text) || '')))) {
      for (const x of (a && a.effects) || effs || []) if (x && x !== e && (x.op === 'draw' || x.op === 'repeat_for_each')) { try { Object.defineProperty(x, 'rdBy', { value: 'create_token', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
      rd.devPunish = 3; rd.condRead = true; return rd; } }
  where = where || (a && a.kind === 'replacement' ? 'replacement' : '');
  // the sentence of the ability this effect is ("create …"), when the effect has no words of its own
  const own = t || (() => { const ss = aw.split(/(?<=[.!])\s+/); const hit = ss.filter(s => /\bcreates?\b|\bincubate\b|\bpopulate\b|\binvestigate\b|\bamass\b/.test(s)); return hit.length === 1 ? hit[0].replace(/\.$/, '') : ''; })();

  // ── a Role token (111.10j-r; P40b): which Role, and the creature it is created attached to (read/keyword.js roleSentence) ──
  { const role = roleOf(e, tok, t, aw, effs); if (role) { rd.role = role; if (role.unread) rd.unread = 'Role token: ' + role.unread; return rd; } }
  // ── T326: an Aura token "named X attached to [another | up to one] target creature / land [you control]" (The Rani, Preston
  //    Garvey): the host is the effect's own target, chosen as it goes on the stack; the token is created attached to it
  //    (effects.js create_token auraHost; 303.4f: not cast, no enchant check against a target of its own) ──
  if (tok && /\baura\b/i.test(String(tok.types || '')) && !/\brole\b/i.test(String(tok.types || '') + ' ' + name) && e.target && e.target.object && e.target.n_targets === 1) {
    const hm = /\battached to (another |up to one )?target (creature|land|permanent)( you control| an opponent controls)?(?=[.,]|$| that\b| it\b)/.exec(t + ' ' + aw);   // (c5: permanent, Estrid, the Masked's Mask)
    const ty = hm && (e.target.object.types || []);
    if (hm && ty.length === 1 && ty[0] === hm[2] && !!hm[1] === !!(e.target.object.other || e.target.up_to) && (!hm[3] || e.target.object.controller === (hm[3] === ' you control' ? 'you' : 'opp'))) rd.auraHost = { kind: hm[2], other: hm[1] === 'another ', upTo: hm[1] === 'up to one ', whose: hm[3] === ' you control' ? 'you' : hm[3] ? 'opp' : null };
  }
  // e2 (Smoke Spirits' Aid): "For each of up to X target creatures, create a red Aura enchantment token named Smoke Blessing attached to
  // that creature.": one token on each target chosen as it goes on the stack, up to the amount (effects.js create_token auraHost each)
  if (tok && /\baura\b/i.test(String(tok.types || '')) && !rd.auraHost && e.target && e.target.object && e.target.up_to && (e.target.object.types || []).length === 1) {
    const em = /^for each of up to (x|one|two|three|four|five) target (creature|land)s?, create [^.]*?\battached to that (creature|land)\b/.exec(t + ' ' + aw) || /^for each of up to (x|one|two|three|four|five) target (creature|land)s?, create [^.]*?\battached to that (creature|land)\b/.exec(aw);
    if (em && em[2] === e.target.object.types[0] && em[3] === em[2]) rd.auraHost = { kind: em[2], other: false, upTo: true, whose: null, each: true };
  }
  // ── replacements that change what is created (616) ──
  if (where === 'replacement' || (a && a.kind === 'replacement')) {
    const mod = modOf(e, a, (effs || [e]).filter(x => x && x.op === 'create_token'));
    if (mod) { rd.form = 'modify'; rd.mod = mod; return rd; }
    if (/\bwould (?:be )?creat/.test(aw)) { rd.unread = 'token replacement: ' + aw.slice(0, 120); return rd; }
  }
  // ── an ability that makes such a replacement for a while (Kaya, Geist Hunter −2: "Until end of turn, if one or more
  //    tokens would be created under your control, twice that many …") ──
  if (!tok && /^if one or more (?:creature )?tokens would be created\b/.test(t)) {
    const mod = modOf(e, { text: text, kind: 'replacement' }, [e]);
    if (mod && mod.kind === 'mult') { rd.form = 'modify_until'; rd.mod = mod; rd.until = e.duration === 'eot' || /^until end of turn\b/.test(aw.replace(/^[^:]*:\s*/, '')) ? 'eot' : null; if (!rd.until) rd.unread = 'token replacement duration: ' + aw.slice(0, 80); return rd; }
  }
  // ── manifest / manifest dread / cloak filed as a token: a face-down 2/2 (701.40, 701.58) — play_from_zone's keyword path ──
  if (!tok && /^(?:then )?(?:you )?(?:manifest dread|manifest|cloak)\b|^(?:the exiled card'?s owner |its controller |that player )?(?:manifests dread|manifests|cloaks)\b/.test(t)) { rd.form = 'manifest';
    // T202: "the exiled card's owner manifests dread" (Unidentified Hovership): that owner's library and battlefield (effects.js
    // the linked exile's owner), manifest dread itself (701.62: two looked at, one manifested, the other to the graveyard)
    if (/^the exiled card'?s owner manifests dread\b/.test(t)) { rd.who = 'exiled_owner'; rd.dread = true; }
    return rd; }
  // trip3 (Cloudform, Lightform): "When this enchantment enters, it becomes an Aura with enchant creature. Manifest the top card of your
  // library and attach this enchantment to it.": the data files the manifest as a "Manifested creature" token; it is the manifest
  // (701.40), and becoming an Aura is the attach's own (read/attach.js asAura: Game#attach makes it an Aura with enchant creature)
  if (tok && /^manifested creature$/.test(name) && /^it becomes an aura with enchant creature\. manifest the top card of your library$/.test(t)
    && a && a.kind === 'triggered' && ((a.effects || []).some(x => x && x.op === 'attach' && /^attach this enchantment to it\.?$/i.test(String(x.text || '').trim())))) { rd.form = 'manifest'; return rd; }
  // ── Attractions (Unfinity, 701.51a, 717): opening puts the top card of the player's Attraction deck onto the battlefield.
  // No deck here has an Attraction deck (a Commander deck has none), so it does nothing (form 'attraction': the handler notes it)
  if (/^open an attraction\b/.test(t)) { rd.form = 'attraction'; return rd; }
  // ── a predefined token the words name when the data gives none (Gyome: "create a number of Food tokens …") ──
  if (!tok) { const m = /\bcreate (?:a|an|one|two|three|x|that many|a number of)? ?(tapped )?(treasure|food|clue|blood|map) tokens?\b/.exec(t);
    if (m) rd.token = { name: cap(m[2]), types: 'Artifact — ' + cap(m[2]), predefined: true }; }
  // ── emblems (114) ──
  if (/^emblem$/.test(lc(tok && (tok.types || tok.name)))) { rd.form = 'emblem'; return rd; }
  // ── keyword actions ──
  if (/^incubator$/.test(name) || /\bincubates?\b/.test(t)) {
    rd.form = 'incubate';
    // "incubate X, where X is …" / "incubate 3" (the data often keeps a fixed 1 from the reminder's "an Incubator token")
    const m = /\bincubates? (x|\d+)\b(?: (?:twice|three times))?(?:, where x is ([^.]+))?/.exec(t) || /\bincubates? (x|\d+)\b(?: (?:twice|three times))?(?:, where x is ([^.]+))?/.exec(aw);   // (T326: "Incubate X twice, where X is …", Glistening Dawn)
    if (m) rd.n = m[1] === 'x' ? (m[2] ? { kind: 'variable', formula: m[2] } : { kind: 'x' }) : { kind: 'fixed', value: +m[1] };
    return rd;
  }
  if (/^populate\b/.test(t) || /^populate copy$/.test(name) || (!t && /^(?:then )?populate\.?$/.test(aw))) { rd.form = 'populate'; return rd; }
  // ── tempting offer / Curse of Opulence (who makes them is decided in runList) ──
  if ((e.target && e.target.who) === 'each_opponent' && /^each opponent may create\b/.test(t)) rd.offer = true;
  // T5: the offer's sentence is its own condition (Tempt with Vengeance): runList asks each opponent, never the condition
  if (rd.offer && e.condition && /^each opponent may create\b/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  if (/^each opponent attacking that player does the same\b/.test(aw)) rd.sameForAttackers = true;
  // T5 (Curse of Disturbance): a player-curse's "Whenever enchanted player is attacked, create …" with no subject is the curse's
  // controller's (the data files it as 'controller', which on an opponent's attack would be the attacked player); the rider
  // "Each opponent attacking that player does the same." is its own condition (runList: rd.sameForAttackers)
  if ((e.target && e.target.who) === 'controller' && /^create\b/.test(t) && /^whenever enchanted player is attacked\b/.test(aw)) rd.youMake = true;
  // a3636 (Selenia, the Cursed Heart: "create a legendary black Aura Curse enchantment token named Selenia's Curse attached to target
  // opponent"): you make it; it enchants that opponent (effects.js create_token rd.attachOpp)
  if ((e.target && e.target.who) === 'target_opponent' && /\btokens? (?:named [^.]+? )?attached to target opponent\b/.test(t || aw) && !/\b(?:target|each) opponent creates\b/.test(t || aw)) { rd.youMake = true; rd.attachOpp = true; }
  // T22: "Create a number of … tokens equal to the number of creatures target player controls" (Will of the Mardu): the target
  // player is the amount's (effects.js handCountKey); you create them
  if (/^target_(?:player|opponent)$/.test((e.target && e.target.who) || '') && /^create\b/.test(t) && /\bequal to the number of [a-z ]+ target (?:player|opponent) controls\b/.test(t)) rd.youMake = true;
  // (a404 g33, Selenia, the Cursed Heart: "create a legendary black Aura Curse enchantment token named Selenia's Curse attached to target
  // opponent"): you make it; it enters attached to the target player (effects.js create_token rd.auraTp)
  if (/^target_(?:player|opponent)$/.test((e.target && e.target.who) || '') && tok && /\baura\b/i.test(String(tok.types || '')) && /(?:^|[,.] )create [^.]*?\btoken named [^.]*? attached to target (?:player|opponent)\b/.test(t || aw)) rd.youMake = rd.auraTp = true;
  // T79/T95: "Choose target opponent. You create X … tokens, where X is the number of <noun> that player controls" (Curious Herd:
  // the opponent got them, X counted every opponent's): you make them, X counted on the target player's battlefield
  // (effects.js create_token: rd.tpAmount sets ctx.tpNow to the announced player); any other amount wording stays unread
  if (/^target_(?:player|opponent)$/.test((e.target && e.target.who) || '') && /^choose target (?:player|opponent)\. you create\b/.test(t)) {
    if (!/^choose target (?:player|opponent)\. you create x [^.]*?tokens?, where x is the number of [a-z ]+ that player controls\.?$/.test(t)) { rd.unread = 'you create, counted for the target player: ' + t.slice(0, 80); return rd; }
    rd.youMake = rd.tpAmount = true;
  }
  // T184: strive (207.2c) "Choose any number of target opponents. Create X … tokens, where X is the number of <noun> those
  //    opponents control" (Call the Coppercoats): as many opponents as were paid for (effects.js announceTargetPlayers, ctx.tpMulti);
  //    you make them; X is the sum of each still-legal opponent's count (rd.n read per player as "that player controls")
  { const sm = /^target_opponent$/.test((e.target && e.target.who) || '') && e.target.up_to && e.target.n_targets == null && def && require('./ability_word').striveOf(def)
      && /(?:^|\. )choose any number of target opponents\b/.test(aw) && /^create x [^.]*?tokens?, where x is the number of ([a-z ]+) those opponents control\.?$/.exec(t);
    if (sm) { rd.youMake = rd.tpStrive = true; rd.n = { kind: 'variable', formula: 'the number of ' + sm[1] + ' that player controls' }; } }
  // c5c34c (Officious Interrogation): "This spell costs {W}{U} more to cast for each target beyond the first. Choose any number of target
  //    players. Investigate X times, where X is the total number of creatures those players control.": the same strive count over
  //    players (you too: rd.tpAll), X the sum of each still-legal player's creatures, that many Clues
  { const sm = (e.target && e.target.who) === 'target_player' && e.target.n_targets == null && def && require('./ability_word').striveOf(def)
      && /^choose any number of target players\. investigate x times, where x is the total number of ([a-z]+) those players control\.?$/.exec(t);
    if (sm) { rd.youMake = rd.tpStrive = rd.tpAll = true; rd.n = { kind: 'variable', formula: 'the number of ' + sm[1] + ' that player controls' }; } }
  if (e.condition && /^each opponent attacking that player does the same\.?$/i.test(String(e.condition.text || '').trim()) && /^whenever enchanted player is attacked\b/.test(aw)) rd.sameForAttackers = rd.condRead = true;
  // T5: "Each player who controls an artifact or enchantment creates …" (Fade from History): only those players (runList
  // checks each seat's battlefield as it resolves); the clause is its own condition
  { const hm = e.condition && (e.target && e.target.who) === 'each_player' && /^each player who controls an? ([a-z]+)(?: or (?:an? )?([a-z]+))?$/i.exec(String(e.condition.text || '').trim());
    if (hm) { rd.holdTypes = [hm[1], hm[2]].filter(Boolean).map(x => x.toLowerCase()); rd.condRead = true; } }
  // e2 (Wernog, Rider's Chaplain): "each opponent may investigate.": each opponent's own yes or no (effects.js create_token
  // eachMay asks them; ctx.madeBy records who did, for "each opponent who doesn't" and "the number of opponents who
  // investigated this way")
  if ((e.target && e.target.who) === 'each_opponent' && /^each opponent may investigate\.?$/i.test(String(e.text || '').trim())) rd.eachMay = 'investigate';
  // trip3 (Zagorka, Mother of Sanctum): "each player may create a tapped land token named Sanctum …. Each opponent who does can't
  // attack you during their next turn": each other player's choice (ctx.madeBy, effects.js restriction 'vow' madeBy), and tapped
  if (/^each player may create a tapped land token named [a-z' ,-]+$/i.test(String(e.text || '').trim())) { rd.eachMay = 'create a ' + String(e.text).trim().replace(/^each player may create a /i, ''); rd.mayTapped = true; }
  // ── tapped / tapped and attacking ──
  // (e2 Season of the Bold: "{P} — Create a tapped Treasure token.": a Season's pawprint mode, its words after the dash)
  const sentence = String(own || pw).replace(/^(?:\{p\})+ — /, '').replace(/^choose target (?:player|opponent)\. /, '').replace(/^when(?:ever)? [^,]+, (?=(?:you )?creates? )/, '');   // (e2 King of the Oathbreakers: the ability's sentence with its trigger head)   // (T326: Wreck Hunter's folded "choose target player.", effects.js handCountKey)
  if (/\btapped and attacking\b/.test(sentence + ' ' + ab)) { rd.tapped = true; rd.attacking = /\bfor each opponent\b/.test(sentence) ? 'each_opp' : 'src'; }
  else if (/^(?:then )?(?:you )?creates? (?:an? |\w+ |a number of |that many |x )?tapped\b|\btokens? (?:that are|that'?s) tapped\b/.test(sentence) || /^(?:then )?(?:target opponent|each opponent|each player|its controller|that player|they) creates? (?:an? |\w+ )?tapped\b/.test(sentence)) rd.tapped = true;
  else if (tok && tok.tapped) rd.tapped = true;
  else if (rd.mayTapped) rd.tapped = true;
  else if (/^(?:enters )?tapped\.?$/.test(String(ab || '').trim())) rd.tapped = true;
  // T139: "tapped" held only in the amount's words ("Create a tapped Powerstone token." on its own line, Gix's Caress: n.formula
  // 'a tapped Powerstone token', no sentence of its own): it entered untapped
  else if (e.n && e.n.kind === 'variable' && /^(?:a|an|one|two|three|four|five|x|\d+) tapped (?!and attacking\b)[a-z][a-z' -]* tokens?$/i.test(String(e.n.formula || '').trim())) rd.tapped = true;   // T87: the data's token words say it ("enters tapped": From Under the Floorboards' madness tokens)
  // c5c34c (Gemini Engine): "… token named Twin that's attacking": attacking (whom the source attacks), untapped
  if (!rd.attacking && /\btoken (?:named [a-z' -]+ )?that'?s attacking\b/.test(lc(sentence))) rd.attacking = 'src';
  // ── copies (707.2) ──
  // "If this spell was kicked, create five of those tokens instead" (Rite of Replication): more of the copies just made
  if (/\bthose tokens\b/.test(t) && /^copy$/.test(name)) { rd.form = 'copy'; rd.copy = { of: 'those', except: null }; return rd; }
  const selfName = def && def.name ? lc(String(def.name).split(' // ')[0]) : '';
  // eternalize / embalm / encore / unearth-style "exile this card from your graveyard: create a token that's a copy of it":
  // the card itself (in exile now)
  const ownCard = /\b(?:eternalize|embalm|encore)\b/.test(aw) || /\bexile this card from your graveyard\b/.test(aw);
  // (a4 Soul Separator: "Create a token that's a copy of that card, except …. Create a black Zombie creature token with power equal to …":
  // a create_token with no words of its own, a token of its own and a copy_permanent beside it, is the other sentence; it was read as a
  // second copy)
  // (tw a1482 game 7, Chief Magistrate of Mercadia: "create a 2/1 red Goblin creature token with haste. Then if you're the monarch, for
  // each creature token you control, create a token that's a copy of it": the copy a repeat's own step beside it)
  const copyBeside = !t && tok && tok.pt && tok.types && ((a && a.effects) || effs || []).some(x => x && x !== e && (x.op === 'copy_permanent' || (x.op === 'repeat_for_each' && (x.sub || []).some(y => y && y.op === 'copy_permanent'))));
  const cw = COPY.exec(t) || (copyBeside ? null : !t || /^(copy|token copy|legendary copy|half-sized copy)$/.test(name) || /^copy of\b/.test(name) || /\bcopy of\b/.test(ab) || /^copy of\b/.test(lc(tok && tok.types)) || (selfName && tok && lc(tok.name).startsWith(selfName)) ? COPY.exec(own) || COPY.exec(aw) : null);
  // "create a token copy that attacks that opponent" / a token named as the card with "Copy of this card …" (encore, embalm)
  const bare = !cw && (/\btoken copy\b(?! of)/.test(t || own) || (ownCard && tok && selfName && lc(tok.name).startsWith(selfName)) || /^(?:a )?(?:token )?copy of (?:this card|this creature|it)\b/.test(ab));
  if (cw || bare || (tok && /^(copy|token copy)$/.test(name) && !tok.pt)) {
    if (!cw && !bare) { if (e.target && e.target.object) { rd.form = 'copy'; rd.copy = { of: 'target', except: null }; return rd; } rd.unread = 'copy of what: ' + (t || aw).slice(0, 100); return rd; }
    rd.form = 'copy';
    let what = cw ? cw[1] || cw[3] : 'this card', ex = cw ? cw[2] || cw[4] : null;
    if (!cw) { const m = /\bexcept (.+?)(?:\.(?:\s|$)|$)/.exec(own || aw) || /\bexcept (.+?)(?:\.(?:\s|$)|$)/.exec(ab); if (m) ex = m[1]; }
    // T326 (Shredder, Shadow Master): "a copy of ~ tapped and attacking that player": the words after the name are the token's
    // entering state (eachOpp 'attacking' below), not what it copies
    if (what && / tapped and attacking that (?:player|opponent)$/.test(what) && /\bfor each other opponent\b/.test(aw)) what = what.replace(/ tapped and attacking that (?:player|opponent)$/, '');
    // the keyword with its reminder text left out of the data ("Eternalize {2}{G}{G}"): the rules' own except (702.128a
    // eternalize: a 4/4 black Zombie and its other creature types, no mana cost; 702.127a embalm: white Zombie, no mana cost)
    if (!ex && ownCard) { const kw = /^(eternalize|embalm)\b/.exec(aw); const subs = ((def && def.subLc) || []).filter(x => x !== 'zombie').join(' ');
      if (kw) ex = (kw[1] === 'eternalize' ? "it's a 4/4 black zombie " : "it's a white zombie ") + subs + ' with no mana cost'; }
    const left = where === 'triggered' && /^when (?:this creature|this permanent|this artifact|[a-z ,'-]+) (?:dies|is put into a graveyard|leaves the battlefield)\b/.test(aw) && /^(it|this creature|this permanent)\b/.test(what) ? 'it_left' : '';
    let of = ownCard && /^(it|this card|this creature)\b/.test(what) ? 'self' : copyOf(what, e, left, selfName);
    // T240: "Whenever another nontoken Wizard you control enters, … create a token that's a copy of that Wizard" (Inalla): "that
    // <subtype>" names the trigger's own permanent when the trigger's subject is of that subtype
    if (!of && where === 'triggered') { const sm = /^that ([a-z][a-z-]*)$/.exec(what.trim()), subj = a && a.trigger && a.trigger.subject;
      if (sm && subj && (subj.sub || []).some(x => lc(x) === sm[1])) of = 'evt'; }
    // "Exile target creature card from a graveyard. Create a token that's a copy of it" / "exile it. If you do, create …": the
    // card the ability exiled before the copy (only words BEFORE the copy count: Molten Echoes exiles the token later)
    const before = aw.slice(0, Math.max(0, aw.indexOf('cop')));
    if (of === 'evt' && ((/\bexile (?:this|target|up to one target)? ?[^.]*card from (?:your|a) graveyard\b/.test(before) || /\bexiled? (?:it|that card|target [a-z ]*card|target nonland permanent card)\b/.test(before) || /\bexile target nonland permanent\b/.test(before)) || (prev && /^(exile|reanimate)$/.test(prev.op)))) of = 'last';
    // "When this creature enters / evolves …, create tokens that are copies of it": the trigger's own permanent
    if (of === 'evt' && /^(it|them)\b/.test(what) && /^(?:[^—]*— )?(?:when|whenever|at the beginning of [^,]*, if) this (?:creature|permanent|artifact|enchantment)\b/.test(aw) && !/\b(?:another|other)\b/.test(aw.split(',')[0])) of = 'self';
    // e2 (Calamity, Galloping Inferno): "choose a nonlegendary creature that saddled it this turn and create … a copy of it": one of the
    // creatures that saddled the source this turn (702.171b, obj.saddledBy), chosen now (effects.js copy of 'saddler')
    if (/\bchoose an? (nonlegendary )?creature that saddled (?:it|~|this creature) this turn and create [^.]*\bcopy of it\b/.test(aw)) of = 'saddler';
    // "Choose target creature you control. Create a token that's a copy of that creature. Each opponent may create a token
    // that's a copy of that creature …" (Tempt with Reflections): the one effect with the target copies it; the others copy
    // the creature the first one copied ('chosen': ctx.copyOrig)
    if (/\bchoose target\b/.test(aw) && /^(?:that creature|the chosen creature)\b/.test(what)) of = e.target && e.target.n_targets ? 'target' : 'chosen';
    // (a846 game 21, Rebuild the City: "Choose target land. Create three tokens that are copies of it, except …", "nothing to copy"): the
    // effect's own words choose the target that "it" then names
    if (of === 'evt' && /^it$/.test(what.trim()) && /^choose target [a-z -]+\. create\b/.test(t || '') && e.target && e.target.n_targets) of = 'target';
    // "For each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures,
    // except its power is equal to the total power of those creatures, its toughness … total toughness …" (Benthic Anomaly):
    // the choices are made as it resolves (not targets); one of them is copied, with the summed P/T ('opp_choice', sumPT)
    let sumPT = false;
    if (!of && /^one of those creatures\b/.test(what) && /\bfor each opponent, choose a creature that player controls\b/.test(t || aw)) {
      of = 'opp_choice';
      const sm = ex && /\bits power is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures,? (?:and )?/.exec(ex);
      if (sm) { ex = ex.replace(sm[0], '').trim(); sumPT = true; }
    }
    // T40: "a copy of a non-Saga token you control" (Summon: Good King Mog XII): one of your tokens, chosen as it resolves
    // ('your_token'; `not`: a type or subtype it must not have)
    let notW = null;
    if (!of) { const m = /^(?:an? )?(?:non-?([a-z]+) )?token you control$/.exec(what.trim()); if (m) { of = 'your_token'; notW = m[1] || null; } }
    if (!of) { rd.unread = 'copy of: ' + what.slice(0, 80); return rd; }
    rd.copy = { of, except: ex ? exceptOf(ex) : null };
    if (of === 'saddler' && /\bchoose a nonlegendary creature that saddled\b/.test(aw)) rd.copy.saddlerNonLeg = true;   // (e2 Calamity)
    if (notW) rd.copy.not = notW;
    // (T326: "Choose target nontoken creature you control that doesn't have the same name as a token you control. Create a token
    // that's a copy of it" (The Apprentice's Folly): the target's own restriction, which the data's target filter leaves out)
    if ((of === 'target' || of === 'evt') && /\btarget [a-z ]*creature you control that doesn'?t have the same name as a token you control\b/.test(aw)) rd.copy.notTokenName = true;
    if (sumPT) rd.copy.except = Object.assign(rd.copy.except || {}, { sumPT: true });
    if (rd.copy.except && rd.copy.except.unread) { rd.unread = rd.copy.except.unread; return rd; }
    if (tok && /^half/.test(lc(tok.pt))) rd.copy.except = Object.assign(rd.copy.except || {}, { half: true });
    // "Sacrifice / exile it at the beginning of the next end step / at end of combat" when no later exile effect of the ability
    // does it (a later "Sacrifice it …" with no target reads as an opponent's edict in sacrifice_forced: the copy keeps it, Feldon)
    { const lv = leaveOf(e, aw, effs); if (lv && lv.unread) { rd.unread = lv.unread; return rd; } if (lv) rd.copy.leave = lv; }
    // encore (702.141a): for each opponent, a copy that attacks that opponent this turn if able; haste; sacrificed at end step
    if (/\bfor each opponent\b/.test(own || aw) && /\battacks? that (?:opponent|player)\b/.test(own || aw)) rd.copy.eachOpp = /\btapped and attacking\b/.test(own || aw) ? 'attacking' : 'must_attack';
    // T29: "for each opponent, create a tapped token that's a copy of the exiled card attacking that opponent" (Mardu
    // Siegebreaker): tapped and attacking, one per opponent (the repeat around it runs once: read/repeat_for_each.js)
    if (!rd.copy.eachOpp && /\bfor each opponent, create a tapped token that'?s a copy of [^.]+? attacking that (?:opponent|player)\b/.test(aw)) { rd.copy.eachOpp = 'attacking'; rd.tapped = true; }
    if (/\bother than defending player\b/.test(own || aw)) rd.copy.notDefending = true;
    // T326 (Shredder, Shadow Master): "Whenever ~ attacks a player, for each other opponent, create a token that's a copy of ~ tapped
    // and attacking that player": one per opponent other than the defending player (the repeat around it runs once)
    if (!rd.copy.eachOpp && /\bfor each other opponent, create a token that'?s a copy of [^.]+? tapped and attacking that (?:opponent|player)\b/.test(aw)) { rd.copy.eachOpp = 'attacking'; rd.copy.notDefending = true; rd.tapped = true; }
    return rd;
  }
  if (!rd.token && (!tok || (!tok.name && !tok.types))) { rd.unread = 'token with no description: ' + (t || aw).slice(0, 100); return rd; }
  // ── Everywhere (every basic land type) ──
  { const m = /\bland token named ([a-z' -]+?) that is every basic land type\b/.exec(t || aw); if (m) rd.everyBasic = { name: m[1].replace(/\b\w/g, c => c.toUpperCase()) }; }
  // T326 (Riptide Replicator): "an X/X creature token of the chosen color and type": the colour and creature type its source chose as it
  // entered (obj.chosenColor / chosenType; effects.js create_token chosenCT)
  if (tok && /^of the chosen colou?r and (?:creature )?type(?:; x is [^.]+)?\.?$/i.test(String(tok.abilities_text || '').trim())) rd.chosenCT = true;
  // a4 (Ritual of the Returned, Broken Visage): a */* token whose size is the effect's own words, "Its power is equal to that card's /
  // that creature's power and its toughness is equal to that card's / that creature's toughness": the card the ability exiled or the
  // creature it destroyed (effects.js makeTokens ptOfThat; cards.js tokenDef reads the same words as the token's abilities_text)
  if (tok && /^\*\/\*$/.test(lc(tok.pt)) && /^(?:its )?power (?:is )?equal to that (card|creature)'?s power and (?:its )?toughness (?:is )?equal to that \1'?s toughness$/.test(t)) rd.ptOfThat = true;
  // ── X/X ──
  // (a4 Urabrask's Forge: "create an X/1 … token …, where X is the number of oil counters on this artifact": one side X, the other
  // printed: rd.pt.p holds a printed power, effects.js create_token takes X for the other; it was made 0/0 and died)
  const ptOne = tok && /^(x|\d+)\/(x|\d+)$/.exec(lc(tok.pt));
  if (ptOne && ptOne[1] !== 'x' && ptOne[2] === 'x') {   // N/X (X/N: the x/x reading below, rd.pt.tough)
    const pw = lc(tok.pt), has = x => x.includes(pw);
    const sens = [t, own].concat(aw.split(/(?<=[.!])\s+/).filter(has)).filter(Boolean).map(x => x.replace(/\.$/, ''));
    const sen = sens.find(has) || sens[0] || '';
    const where = /\bwhere x is ([^.]+)/.exec(sen) || sens.map(x => /\bwhere x is ([^.]+)/.exec(x)).find(Boolean);
    if (where) rd.pt = { x: 'where', what: where[1].trim() };
    else if (/\{x\}|\bx\b/.test(aw)) rd.pt = { x: 'x' };
    else { rd.unread = 'token ' + tok.pt + ': X not read: ' + (t || aw).slice(0, 100); return rd; }
    if (ptOne[1] !== 'x') rd.pt.p = +ptOne[1]; else rd.pt.t = +ptOne[2];
  }
  // (a202 g26, Urabrask's Forge: "create an X/1 red Phyrexian Horror creature token …, where X is the number of oil counters": an X/N token,
  // its toughness printed: rd.pt.tough; before: a 0/0)
  const xn = tok && /^x\/(\d+)$/.exec(lc(tok.pt));
  if (tok && (/^x\/x$/.test(lc(tok.pt)) || xn)) {
    const ptw = xn ? 'x/' + xn[1] : 'x/x', ptRe = new RegExp('\\b' + ptw.replace('/', '\\/') + '\\b');
    // the effect's own sentence first (its words, or the one sentence of the ability that creates), then the ability
    const sens = [t, own].concat(aw.split(/(?<=[.!])\s+/).filter(x => ptRe.test(x))).filter(Boolean).map(x => x.replace(/\.$/, ''));
    const sen = sens.find(x => ptRe.test(x)) || sens[0] || '';
    const where = /\bwhere x is ([^.]+)/.exec(sen) || sens.map(x => /\bwhere x is ([^.]+)/.exec(x)).find(Boolean);
    if (/where x is the number of cards in your hand/.test(sen)) rd.pt = { x: 'hand' };
    else if (where && /^the mana value of the exiled card$/.test(where[1].trim())) rd.pt = { x: 'exiled_mv' };
    else if (e.n && e.n.kind === 'x' && /\bcreate x x\/x\b/.test(sen)) rd.pt = { x: 'x_many' };
    else if (where) rd.pt = { x: 'where', what: where[1].trim() };
    else if (/\{x\}|\bx\b/.test(aw)) rd.pt = { x: 'x' };
    else { rd.unread = 'token X/X: X not read: ' + (t || aw).slice(0, 100); return rd; }
    if (xn) rd.pt.tough = +xn[1];
  }
  // ── "for each opponent, create a … token that's tapped and attacking that player" (Adeline): YOU create one per opponent
  //    (the data files it as each opponent creating one) ──
  if (/^(?:then )?for each opponent, (?:you )?create\b/.test(sentence)) rd.perOpp = true;
  // ── who: "the exiled card's owner creates …" (Skyclave Apparition): the owner of the card exiled with this permanent ──
  if (/^the exiled card'?s owner creates\b/.test(t) || (rd.pt && rd.pt.x === 'exiled_mv' && (e.target && e.target.who) === 'owner' && /(?:^|, )the exiled card'?s owner creates\b/.test(String(aw || ''))) ) rd.who = 'exiled_owner';   // (t326 Severance Priest: the data's text is only the where-clause; the owner is in the sentence)
  // T344: "each opponent who voted for a choice you voted for creates a Treasure token" (Erestor of the Council, after a vote):
  // each such opponent makes it on their battlefield; the data's condition is these words (OPS.create_token judges each opponent)
  else if (/^each opponent who voted for a choice you (?:didn'?t vote|voted) for creates\b/.test(t) && (!e.condition || require('./vote').votedWords(e.condition.text))) { rd.who = 'voted'; rd.voted = require('./vote').votedWords(t); if (e.condition) rd.condRead = true; }
  // T326: "each player who controls the fewest creatures creates a 4/3 … token" (Gor Muldrak): counted as it resolves, every
  // player tied for the fewest makes one on their own battlefield; the data's condition is these words
  // e2 (Plague of Vermin): "Each player creates a 1/1 black Rat creature token for each 1 life they paid this way.": each player who paid
  // in the payment before (ctx.paidEach), as many as they paid, on their own battlefield
  else if (/^each player creates .+ for each 1 life they paid this way\.?$/.test(t)) rd.who = 'paid_each';
  else if (/^each player who controls the fewest creatures creates\b/.test(t) && (!e.condition || /^each player who controls the fewest creatures\.?$/i.test(String(e.condition.text || '').trim()))) { rd.who = 'fewest_creatures'; if (e.condition) rd.condRead = true; }
  // T129: "For each creature exiled / destroyed this way, its controller creates …" (Hour of Need): each removed object's controller
  else if (/^for each (?:nontoken )?(?:creature|permanent|artifact|enchantment)s? (?:exiled|destroyed) this way, its controller creates\b/.test(sentence) && /^for each (?:nontoken )?[a-z]+ (?:exiled|destroyed) this way$/i.test(norm(e.n && e.n.formula))) rd.who = 'removed_ctl';
  // T19: "Then choose a third player to create two Treasure tokens" (Gluntch): a player the controller chooses (not a target;
  // "second / third": one not chosen before by this ability)
  else if (/^(?:then )?choose a (?:(second|third) )?player to create\b/.test(t)) { rd.who = 'chosen_player'; rd.distinct = /^(?:then )?choose a (?:second|third) /.test(t) || undefined; }
  // T34: "Choose an opponent. You and that player each create …" (Sylvan Offering): the data splits it into your token and a
  // word-less twin at target_opponent; the twin is the opponent chosen as it resolves (effects.js chooseOppNow: not a target,
  // each "Choose an opponent." its own choice), on that player's battlefield
  else if (!t && (e.target && e.target.who) === 'target_opponent' && (() => { const p = prev; return !!p && p.op === 'create_token' && /^choose an opponent\. you and that player each create\b/.test(lc(norm(p.text))) && JSON.stringify(p.token || null) === JSON.stringify(tok); })()) rd.who = 'chosen_opp';
  // T202: the same split with both halves quoting "You and that player each create …" (Benevolent Offering): the twin at
  // target_opponent is the chosen opponent too, only when the ability's words say "Choose an opponent." right before it and no "target"
  else if (/^you and that player each create\b/.test(t) && (e.target && e.target.who) === 'target_opponent' && !!prev && prev.op === 'create_token' && lc(norm(prev.text)) === lc(text) && JSON.stringify(prev.token || null) === JSON.stringify(tok) && /(?:^|\. )choose an opponent\. you and that player each create\b/.test(aw) && !/\btarget\b/.test(aw)) rd.who = 'chosen_opp';
  // "enchanted opponent creates a Clue token, a Food token, and a Junk token" (Overencumbered): the player this Aura enchants
  // T326: "Whenever … deal combat damage to a player, that player creates …" (Nettling Nuisance): the player dealt the damage (the
  // event's opp), not you (the data files it as target_player)
  // tw a2278 (Elusen, the Giving): "Whenever a player donates a permanent to another player, the donating player … creates three Treasure
  // tokens" (cards.js: "that player"): the player who donated (the event's), on their battlefield
  else if (/^that player creates\b/.test(t) && (e.target && e.target.who) === 'any' && /^whenever a player donates a permanent to another player, /.test(aw)) rd.who = 'donor';
  else if ((t ? /^that player creates\b/.test(t) : /^when(?:ever)? [^,]+, that player creates\b/.test(aw)) && (e.target && e.target.who) === 'target_player' && a && a.trigger && /^(?:deal_combat_damage|deals_damage)$/.test(a.trigger.event || '') && !/\btarget\b/.test(aw)) rd.who = 'damaged';
  // T326: "… then an opponent creates two Treasure tokens and they scry 2" (Ingenious Mastery): an opponent the controller
  // chooses as it resolves (not a target, 115.1; the data files it as target_opponent); effects.js chooseOppNow
  else if ((t ? /^an opponent creates\b/.test(t) : /(?:^|[,.] |then )an opponent creates\b/.test(aw)) && (e.target && e.target.who) === 'target_opponent' && !/\btarget\b/.test(aw)) rd.who = 'chosen_opp';
  else if (/^enchanted (?:opponent|player) creates\b/.test(t) || /^enchanted (?:opponent|player)$/.test(String((e.target && e.target.object && e.target.object.text) || '').toLowerCase())) rd.who = 'enchanted';
  // ── how many: "X, the number of …" (the data keeps the X in front): the amount itself ──
  { const f = norm(e.n && e.n.formula); const m = /^x,? (?:where x is )?(the number of .+|the amount of .+|equal to .+)$/i.exec(f); if (e.n && e.n.kind === 'variable' && m) rd.n = { kind: 'variable', formula: m[1] }; }
  // ── how many: a die roll ──
  { const die = /roll a d(\d+)\b/.exec(t || aw); if (die && /equal to the result/.test(lc(e.n && e.n.formula) + ' ' + (t || aw))) rd.die = +die[1]; }
  // ── made, then gone: "Exile them at the beginning of the next end step" (Elemental Mastery) ──
  { const lv = leaveOf(e, aw, effs); if (lv && lv.unread) rd.unread = lv.unread; else if (lv) rd.leave = lv; }
  // T25: the printed subtypes of a "<P/T> <colour> <Subtypes> artifact creature token" the data's type line lost ("create a 1/1
  // colorless Sculpture Treasure artifact creature token", Vraska, Soul of Stone: the data has "Artifact Creature — Treasure"):
  // the token has every subtype the words give it (111.4), in their order.
  if (!rd.unread && tok && tok.types && /—/.test(tok.types) && /^\d+\/\d+$/.test(String(tok.pt || '').trim())) {
    const COLW = '(?:white|blue|black|red|green|colorless)';
    const m = new RegExp('\\bcreates? (?:a|an|one|two|three|four|five|x|\\d+|that many) (?:tapped )?' + lc(tok.pt).replace('/', '\\/') + ' (?:' + COLW + '(?:,? (?:and )?' + COLW + ')* )?([a-z][a-z\' ]*?) ((?:legendary )?(?:snow )?(?:artifact |enchantment )*creature) tokens?\\b').exec(t || aw);
    if (m) {
      const words = m[1].split(' ').filter(Boolean), [head, sub] = tok.types.split(/\s*—\s*/), have = lc(sub).split(/\s+/).filter(Boolean);
      if (words.length > 1 && have.every(w => words.includes(w)) && words.some(w => !have.includes(w))) rd.token = Object.assign({}, tok, { types: head + ' — ' + words.map(cap).join(' ') });
    }
  }
  // T132: the printed keywords of "<...> creature token with flying[, haste, and ...]" the data's token text lost (Triskelavus:
  // "a 1/1 colorless Triskelavite artifact creature token with flying. It has "Sacrifice this token: ..."" was filed with only the
  // quoted ability): the token has them (111.4)
  if (!rd.unread && tok && (tok.pt || /creature/i.test(String(tok.types || ''))) && !rd.copy) {
    const TK = require('../cards').TOKEN_KEYWORDS || [];
    const sen = String(t || own || '').split(/(?<=\.)\s+/).find(x => /\btokens? with\b/.test(x)) || '';
    const m = /\bcreature tokens? with ([a-z ,]+?)(?=\.|$|,? and ["“]|,? and (?:it|they) |"|“)/.exec(sen);
    if (m) {
      const items = m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean);
      const cur = lc((rd.token || tok).abilities_text || '');
      const miss = items.every(x => TK.includes(x)) ? items.filter(x => !new RegExp('\\b' + x + '\\b').test(cur)) : [];
      if (miss.length) { const base = rd.token || tok; rd.token = Object.assign({}, base, { abilities_text: miss.map(x => x[0].toUpperCase() + x.slice(1)).join(', ') + (base.abilities_text ? '. ' + base.abilities_text : '') }); }
    }
  }
  return rd;
}

module.exports = { parse, read, modOf, exceptOf, copyOf };
