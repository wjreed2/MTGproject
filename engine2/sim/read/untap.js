'use strict';
// Reader for the part untap (P20, 9 Dec): every wording decision about an "untap" effect is made here, once, when the card
// is loaded. The handler (effects.js OPS.untap, Game#_othersUntap) reads only the fields written under `e.rd`:
//
//   key, own, words   what it was read from (its own words, or the ability's clause when the data gave it none)
//   form   'self'       this permanent ("untap this creature", "untap ~")
//          'target'     target permanents (chosen as it is put on the stack; 115.1: tapped or not): `n`, `upTo`, `x`
//          'all'        every permanent of a kind: `whose` 'you' | 'any' | 'opp' | 'player' (the chosen / target player's)
//          'some'       "untap up to N lands" / "untap two creatures you control" (no target: chosen as it resolves)
//          'event'      the trigger's object ("untap that creature", "untap it" in a trigger with no target)
//          'aimed'      what an earlier effect of the same ability targeted ("Target creature gets +2/+2. Untap it.")
//          'made'       what an earlier effect of the ability just put onto the battlefield or found ("untap that land")
//          'those'      "untap those creatures / them": what an earlier effect acted on (ctx.removedAttackers, ctx.last)
//          'attached'   the permanent this Aura / Equipment is attached to ("untap enchanted creature")
//          'step'       "untap … during each other player's untap step" (a static: Game#_othersUntap reads `step`)
//          'unread'     not understood: the handler records a gap and does nothing
//   n, upTo, x, may, other, untappedOnly (never: untapping an untapped permanent does nothing), toggle ("tap or untap"),
//   whose (for 'target': 'you' | 'opp' | 'any'), step { who: 'others' | 'opps', what: 'self' | 'attached' | filter }
//   unread   the words, when not understood

const { lc, num, assign, listOf } = require('./clauses');
const VERB = /\buntaps?\b/;

function read(e, a, def, cl) {
  if (!e || e.op !== 'untap') return null;
  const own = lc(e.text).replace(/\.$/, '');
  const f = (e.target && e.target.object) || {};
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + (f.text || '') + '|' + (e.target && e.target.n_targets || '') + '|' + lc(e.condition && e.condition.text);
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own || e.rd.own === own)))) return e.rd;
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  let words = (VERB.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  // e3 (Galvanic Alchemist): the granted ability's own words in quotes ('… has "{2}{U}: Untap this creature."'): that untap is the quoted one
  { const qm = !VERB.test(own) && /"(?:\{[^}]+\})+: (untap (?:this creature|~))\.?"/.exec(words); if (qm) words = qm[1]; }
  const rd = { key, own, words, form: null };
  e.rd = rd;
  // A89 ("… there's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control",
  // Moraug, World at War): the time is the added combat's beginning, not the resolution (effects.js untap waits for it)
  { const tc = /^at the beginning of that combat(?: phase)?, /.exec(words); if (tc) { words = words.slice(tc[0].length); rd.words = words; rd.atThatCombat = true; } }
  classify(e, rd, words, lc(a && a.text), a, def);
  return rd;
}

function nounOf(w) {
  const m = /\buntap (?:up to \w+ |\w+ )?(?:other |another )?target (artifact or creature|creature or land|artifact, creature, or land|nonland permanent|permanents?|artifacts?|creatures?|lands?|forests?)\b/.exec(w);
  if (!m) return null;
  const n = m[1].replace(/s$/, '');
  if (n === 'nonland permanent') return { types: ['permanent'], text: 'nonland' };
  if (n === 'forest') return { types: ['land'], sub: ['Forest'] };
  if (/ or /.test(n)) return { types: n.split(/, or |, | or /).map(x => x.trim()) };
  return { types: [n] };
}
const KIND = { land: { types: ['land'] }, creature: { types: ['creature'] }, artifact: { types: ['artifact'] }, permanent: { types: ['permanent'] }, 'nonland permanent': { types: ['permanent'], text: 'nonland' } };

function classify(e, rd, w0, at, a, def) {
  let w = w0;
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {}); return rd; };
  // T326 (Teferi, Who Slows the Sunset +1): "Choose up to one target artifact, up to one target creature, and up to one target land. Untap
  // the chosen permanents you control. Tap the chosen permanents you don't control.": one choice of each kind; this effect does both
  // (effects.js untap 'chosen_split'; the tap beside it is this one's, read/tap.js)
  if (/^untap the chosen permanents you control$/.test(w) && /^(?:\+1: )?choose up to one target artifact, up to one target creature, and up to one target land\. untap the chosen permanents you control\. tap the chosen permanents you don'?t control\./.test(at)) return set('chosen_split', { kinds: ['artifact', 'creature', 'land'] });
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  if (!w) return unread('(no words)');
  // T326 (Nissa, Genesis Mage +2: "Untap up to two target creatures and up to two target lands." filed as two untaps with the
  // sentence each): each its own half, in order
  { const hm = /^untap up to (one|two|three) target (creature|land|artifact)s? and up to (one|two|three) target (creature|land|artifact)s?$/.exec(w);
    const us = hm && a ? (a.effects || []).filter(x => x && x.op === 'untap') : [];
    if (hm && us.length === 2 && us.includes(e)) w = us.indexOf(e) === 0 ? 'untap up to ' + hm[1] + ' target ' + hm[2] + (hm[1] === 'one' ? '' : 's') : 'untap up to ' + hm[3] + ' target ' + hm[4] + (hm[3] === 'one' ? '' : 's'); }
  // T326 (Jet's Brainwashing): "… gain control of that creature until end of turn, untap it, and it gains haste …": the control
  // change untaps it (read/gain_control.js untap: Game#takeControl)
  if (/^(?:if this spell was kicked, )?gain control of that creature until end of turn, untap it, and it gains haste until end of turn$/.test(w)) return set('by', { by: 'gain_control' });
  // e3 (Turf War): "… gains control of one of those lands of their choice and untaps it": the control change's (read/gain_control.js dmg_pl_land_ctr)
  if (/^(?:and )?untaps it$/.test(w) && /\bgains control of one of those lands of their choice and untaps it\b/.test(lc(a && a.text))) return set('by', { by: 'gain_control' });
  // T326 (Yasova Dragonclaw): "gain control of target creature … until end of turn, untap that creature, and it gains haste until end of
  // turn" filed with the whole sentence: the control change untaps it (read/gain_control.js untap) when the gain_control beside it reads so
  if (/^(?:if you do, )?gain control of target creature [a-z' ,-]+ until end of turn, untap that creature, and it gains haste until end of turn$/.test(w) && a && (a.effects || []).concat(...(a.effects || []).map(x => (x && x.sub) || [])).some(x => x && x !== e && x.op === 'gain_control' && x.duration !== 'permanent' && x.target && x.target.n_targets === 1)) return set('by', { by: 'gain_control' });   // (no reader call here: a reading made without its clause would be cached wrong)
  // T326 day B (Geyadrone Dihada's −3): "Gain control of target … until end of turn. Untap it and put a corruption counter on it.":
  // the control change untaps it (read/gain_control.js untap); the counter is the put_counter beside it
  if (/^untap it and put an? [a-z+\/0-9-]+ counter on it$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'gain_control' && x.duration === 'eot' && x.target && x.target.n_targets === 1 && /\bgain control of target [a-z ]+ until end of turn\. untap it and put an? [a-z+\/0-9-]+ counter on it\b/.test(lc(a.text)))) return set('by', { by: 'gain_control' });   // (the gain_control's own reading has untap: read/gain_control.js)
  // e2: "At the beginning of each player's upkeep, that player may choose any number of tapped creatures without flying they control
  // and pay {2} for each creature chosen this way. If the player does, untap those creatures." (Mudslide; "nongreen creatures",
  // Dream Tides): the upkeep's player picks and pays, creature by creature (effects.js 'pay_each'; rd.nonColour / rd.without)
  { const pe = /^that player may choose any number of tapped (non(white|blue|black|red|green) )?creatures( without ([a-z]+))? they control and pay \{(\d+)\} for each creature chosen this way\. if the player does$/.exec(cond);
    if (pe && /^(?:if the player does, )?untap those creatures$/.test(w) && a && a.trigger) { const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
      return set('pay_each', { n: +pe[5], nonColour: pe[2] ? COL[pe[2]] : null, without: pe[4] || null, condRead: true }); } }
  // e3 (Thelon's Curse: "… that player may choose any number of tapped blue creatures they control and pay {U} for each creature
  // chosen this way. If the player does, untap those creatures."): the same, creatures of that colour, that mana each
  { const pc = /\bthat player may choose any number of tapped (white|blue|black|red|green) creatures they control and pay ((?:\{[0-9wubrgc]\})+) for each creature chosen this way\. if the player does, untap those creatures\.?$/.exec(lc(at || (a && a.text) || '').trim());
    if (pc && /^(?:if the player does, )?untap those creatures$/.test(w) && a && a.trigger) { const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
      return set('pay_each', { n: 0, cost: pc[2].toUpperCase(), colour: COL[pc[1]], condRead: true }); } }
  // T8: "As long as there are four or more quest counters on this enchantment, untap all creatures you control during each
  // other player's untap step" (Quest for Renewal): the step with its condition (rd.stepCond; Game#_othersUntap asks it)
  { const al = /^as long as ([^,]+), (untap .+ during (?:each other player'?s|each opponent'?s) untap steps?)$/.exec(w);
    if (al) { const c = { text: 'if ' + al[1] }; if (!require('./branch').isRead(c)) return unread(w); rd.stepCond = c; w = al[2]; } }
  // "Untap … during each other player's untap step" (Seedborn Muse, Unwinding Clock, Murkfiend Liege): a static rule
  // trip3 (Thousand Moons Infantry): the data's words are only "during each other player's untap step"; the ability's are the sentence
  { const aw = lc(at || (a && a.text) || '').replace(/\.$/, '').trim();
    if (/^during (?:each other player'?s|each opponent'?s) untap steps?$/.test(w) && /^untap (?:this creature|this artifact|this land|this permanent|~) during (?:each other player'?s|each opponent'?s) untap steps?$/.test(aw)) return set('step', { step: { who: /opponent/.test(aw) ? 'opps' : 'others', what: 'self' } }); }
  { const m = /^untap (.+?) during (each other player'?s|each opponent'?s) untap steps?$/.exec(w) || (/^during (each other player'?s|each opponent'?s) untap steps?$/.test(cond) ? [null, w.replace(/^untap /, ''), cond.replace(/^during /, '').replace(/ untap steps?$/, '')] : null);
    if (m) {
      const wh = /opponent/.test(m[2]) ? 'opps' : 'others', what = m[1];
      if (/^(?:this (?:creature|artifact|land|permanent|enchantment)|~|it)$/.test(what) || (f.or_self && !f.types)) return set('step', { step: { who: wh, what: 'self' } });
      if (/^(?:enchanted|equipped) (?:creature|land|permanent|artifact)$/.test(what)) return set('step', { step: { who: wh, what: 'attached' } });
      // granted: 'Enchanted land has "Untap this land during each other player's untap step."' (Urban Burgeoning)
      if (/^(?:enchanted|equipped) (?:creature|land|permanent|artifact) has "untap this (?:creature|land|permanent|artifact) during (?:each other player'?s|each opponent'?s) untap steps?\.?"$/.test(w)) return set('step', { step: { who: wh, what: 'attached' } });
      if (/^all\b/.test(what) && / you control$/.test(what) && (f.types || f.sub || f.colors || f.text)) return set('step', { step: { who: wh, what: Object.assign({}, f, { controller: null, all: undefined }) } });
      if (/^all (permanents|artifacts|creatures|lands) you control$/.test(what)) return set('step', { step: { who: wh, what: { types: [RegExp.$1.replace(/s$/, '')] } } });
      // T60: "each creature you control" is the same set (Prop Room)
      { const ea = /^each (permanent|artifact|creature|land) you control$/.exec(what); if (ea) return set('step', { step: { who: wh, what: { types: [ea[1]] } } }); }
      // T326: "each creature you control with a +1/+1 counter on it" (Ivorytusk Fortress): the data's qualifier (filter.js), when read
      { const eq = /^each (permanent|artifact|creature|land) you control (with .+)$/.exec(what);
        if (eq && f.text && lc(f.text) === eq[2] && !require('./filter').unreadQualifier({ text: f.text }, def)) return set('step', { step: { who: wh, what: { types: [eq[1]], text: f.text } } }); }
      return unread(w);
    } }
  w = w.replace(/^(?:if you do|when you do|then|and),? /, '').replace(/^if [^,]+, (?=(?:you may )?untap\b)/, '');
  // T73: an untap with no words of its own whose clause is a series of several actions ("If X is 10 or more, instead shuffle
  // your graveyard into your library, draw X cards, untap up to five lands, and you have no maximum hand size …", Finale of
  // Revelation): its own item of the series (the other items are the other effects of the ability)
  if (!rd.own && !/^(?:you may )?untap\b/.test(w) && !/"/.test(w)) {
    const items = w.split(/, (?:and |then )?/), us = items.filter(s => /^untap\b/.test(s));
    if (items.length >= 3 && us.length === 1 && !/\b(?:it|them|that|those)\b/.test(us[0])) w = us[0];
  }
  // "At the beginning of each combat this turn, untap all creatures that attacked this turn" (Full Throttle): the time is the
  // effect's condition (a delayed trigger, done by its own code); the words after it are the untap
  if (cond && w.startsWith(cond + ', ')) w = w.slice(cond.length + 2);
  // e2 (Ral Zarek): "Tap target permanent, then untap another target permanent": the tap is the data's own tap effect beside this
  // one (read/tap.js); this one untaps the second target
  { const tu = /^tap target [a-z ]+?, then (untap another target [a-z ]+)$/.exec(w); if (tu && a && (a.effects || []).some(x => x && x !== e && x.op === 'tap')) w = tu[1]; }
  rd.may = /^you may (?:tap or )?untap\b/.test(w);
  rd.toggle = /\btap or untap\b/.test(w);
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?(?:target )?\b/.test(w) || /\bany number of\b/.test(w);
  { const tc = require('./target_count').range(w); if (tc && tc.min > 0) { rd.upTo = false; rd.min = tc.min; } }   // T262: "one or two target" is at least one (601.2c), not "up to two"
  rd.x = /\buntap (?:up to )?x target\b/.test(w);
  rd.other = !!f.other || /\b(?:another|other) target\b/.test(w);
  { const m = /\buntap (?:up to )?(\w+) (?:other )?(?:target )?/.exec(w); rd.n = (e.target && e.target.n_targets) || (m ? num(m[1]) : null) || null; }
  // "Untap all creatures and gain control of them until end of turn" (Insurrection): the control is the gain_control effect
  // that follows; this one is the untap
  // T344: "Untap those creatures and they gain haste until end of turn" (Seize the Spotlight): the grant is the data's own
  // grant_keyword beside it (same objects: read/grant_keyword.js lastRef)
  { const gk = / and they gain ([a-z]+(?: and [a-z]+)?) until end of turn$/.exec(w); if (gk && a && gk[1].split(' and ').every(k => (a.effects || []).concat(...(a.effects || []).map(x => (x && x.sub) || [])).some(x => x && x !== e && x.op === 'grant_keyword' && String(x.keyword || '').toLowerCase() === k))) w = w.slice(0, gk.index); }
  // "Untap and goad that creature" (Besmirch): the goad is the data's own goad effect beside this one; this one is the untap
  { const ug = /^untap and goad (that creature|it|them|those creatures)$/.exec(w); if (ug && a && (a.effects || []).some(x => x !== e && x.op === 'goad')) w = 'untap ' + ug[1]; }
  if (/ and gain control of (?:them|it) until end of turn$/.test(w) && a && (a.effects || []).some(x => x !== e && x.op === 'gain_control')) w = w.replace(/ and gain control of (?:them|it) until end of turn$/, '');
  // "untap up to X lands, where X is the greatest power among those creatures" (Shriekwood Devourer): X is the effect's own
  // number (e.n, F.quantity), `xQty`
  // e2 (Tadeas, Juniper Ascendant): "untap it and it can't be blocked by creatures with greater power this combat": the clause after
  // "and" is another effect of the ability, with those words of its own (read there)
  { const am = / and ((?:it|they) [^,]+)$/.exec(w);
    if (am && a && (a.effects || []).some(x => x && x !== e && lc(String(x.text || '')).replace(/\.$/, '').trim() === am[1])) w = w.slice(0, am.index); }
  if (/, where x is [^,]+$/.test(w) && e.n && (e.n.kind === 'variable' || e.n.kind === 'x') && e.n.formula) { w = w.replace(/, where x is [^,]+$/, ''); rd.xQty = true; }
  // "Remove target attacking creature you control from combat and untap it" (Reconnaissance): the data's restriction effect is the
  // removal (read/restriction.js remove_combat); this one untaps the creature it targeted
  { const rm = /^remove target [a-z ]+ from combat and (untap it)$/.exec(w); if (rm && a && (a.effects || []).some(x => x !== e && x.op === 'restriction')) w = rm[1]; }
  // T147: "At the beginning of each player's upkeep, that player untaps a land they control" (Hokori, Rising Waters): one of the
  // active player's lands, that player's choice (rd.byActive; effects.js tapPicks 'some')
  if (/^that player untaps a land they control$/.test(w) && /^at the beginning of each player'?s upkeep, /.test(at)) return set('some', { n: 1, upTo: false, kind: KIND.land, byActive: true });
  // c5c34c (Mist of Stagnation): "that player chooses a permanent for each card in their graveyard, then untaps those permanents": the
  // active player's choice, as many as cards in their graveyard (effects.js tapPicks 'some' n 'gy'; their own tapped permanents)
  if (/^that player chooses a permanent for each card in their graveyard, then untaps those permanents$/.test(w) && /^at the beginning of each player'?s upkeep, /.test(at)) return set('some', { n: 'gy', upTo: false, kind: KIND.permanent, byActive: true });
  // T145: "untap this creature / target attacking creature … and remove it from combat" (Shakedown Heavy, Thaumatic Compass;
  // T147/T164: "you may untap it / ~", the Gustcloaks):
  // the data's restriction effect read as remove_combat is the removal; this one untaps
  { const rm = /^((?:you may )?untap (?:it|~|this creature|target [a-z ]+)) and remove it from combat$/.exec(w);
    if (rm) { const sib = []; const walk = l => { for (const x of l || []) { if (!x || x === e) continue; if (x.op === 'restriction' && /\bremove (?:it|this creature) from combat\b/i.test(String(x.text || '') + ' ' + String((x.rd && x.rd.key) || ''))) sib.push(x); for (const k of ['sub', 'then', 'else']) if (x[k]) walk([].concat(x[k])); } };
      walk(a && a.effects); w = rm[1]; if (!sib.length) rd.removeCombat = true; } }   // (no restriction effect: this one removes it too, effects.js tapUntap)
  // T190: "that player gains control of ~, untaps it, and puts a +1/+1 counter on it" (Alexios, Deimos of Kosmos): the control is
  // the gain_control effect beside it (its own reader, of 'self'); this one untaps the permanent itself, whoever controls it now
  { const nm = def && def.name ? lc(String(def.name).split(' // ')[0]) : '', sh = nm.split(',')[0];
    const w2 = nm ? w.split(nm).join('~').replace(sh ? new RegExp('\\b' + sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g') : /\u0000/, '~') : w;
    if (/^(?:that player|you|target player|target opponent) gains? control of (?:~|this creature), untaps? it(?:, and [^,]+|, [^,]+)?$/.test(w2) && a && (a.effects || []).some(x => x !== e && x.op === 'gain_control' && x.rd && x.rd.of === 'self')) return set('self'); }
  // T221: "Each opponent attacking that player untaps all nonland permanents they control" (Curse of Bounty, after "Whenever enchanted
  // player is attacked"): only the active player attacks (802.2a / 506.2), so it is the active player when that is an opponent
  { const m = /^each opponent attacking (?:that player|you) untaps all (nonland permanents|permanents|creatures|lands|artifacts) they control$/.exec(w);
    if (m) return set('all', { whose: 'attacker', filter: KIND[m[1].replace(/s$/, '')] }); }
  if (/\bunless\b|\bfor each\b|\bat random\b|\bchosen\b|\bwhere x is\b|\bremove (?:it|them|that creature) from combat\b|\bgains? control\b|\bexchange\b/.test(w)) return unread(w);
  rd.needsPrev = /\bexile target [^.]*? and untap\b/.test(at);   // "Exile target … card from a graveyard and untap this creature"
  // this permanent
  if ((f.or_self && !f.types && !f.sub && !f.text) || /^(?:you may )?untap (?:this (?:creature|artifact|land|permanent|enchantment|vehicle)|~)$/.test(w)) return set('self');
  if (/^(?:you may )?untap (?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(w) || /^(?:enchanted|equipped) (?:creature|permanent|land)$/.test(lc(f.text))) return set('attached');
  // "those attacking creatures" (Illusionist's Gambit: the removed attackers)
  if (/^those attacking creatures$/.test(lc(f.text))) return set('those', { of: 'removed_attackers' });
  // anaphors
  { const m = /^(?:you may )?(?:then )?untap (it|that creature|that permanent|that land|those lands|them|those creatures|those permanents|that artifact)$/.exec(w);
    if (m) {
      let bi = at.indexOf(m[0].slice(0, 10)); if (bi < 0 && w0) bi = at.indexOf(String(w0).slice(0, 10));   // the effect's own words ("untap and goad that creature")
      if (bi < 0) bi = at.indexOf(m[0].replace(/\buntap\b/, 'tap or untap'));   // (c5 Vedalken Anatomist: a mode of "you may tap or untap that creature", read/tap.js TOGGLE_THAT)
      const before = at.slice(0, Math.max(0, bi));
      // "Creatures you control get +1/+1 until end of turn. Untap those creatures." (Jeskai Ascendancy): every one the pump gave
      // (Valley Floodcaller: "Birds, Frogs, Otters, and Rats you control get +1/+1 … Untap them": the pump's own filter)
      { const prev = a && (a.effects || [])[(a.effects || []).indexOf(e) - 1], po = prev && prev.target && prev.target.object;
        if (/\byou control (?:get|gain|have)\b/.test(before) && !/\btarget\b/.test(before) && po && (po.types || po.sub)) return set('all', { whose: 'you', filter: Object.assign({}, po, { controller: null, all: undefined }) }); }
      // T299: "creatures target player controls get +2/+2 … Untap them" (Great Oak Guardian): the target is the PLAYER; "them" are the
      // creatures the step before acted on (ctx.those / ctx.last), never the aimed player
      if (/^(?:them|those)/.test(m[1]) && /\btarget (?:player|opponent) controls?\b/.test(before) && !/\btarget (?!player\b|opponent\b)/.test(before)) return set('those', { of: 'last' });
      if (/^(?:them|those)/.test(m[1])) return set('those', { of: /\btarget\b/.test(before) ? 'aimed' : 'last' });
      // "Choose a creature at random. You gain control of that creature … Untap it." (The Nipton Lottery): the creature chosen
      if (/\bchoose an? [a-z ]+? at random\b/.test(before) && !/\btarget\b/.test(before)) return set('those', { of: 'last' });
      if (/\b(?:search|put (?:it|that card|a land card|them)? ?onto the battlefield|create|return)\b/.test(before) && !/\btarget\b/.test(before)) return set('made');
      if (/\btarget\b/.test(before)) return set('aimed');
      // "At the beginning of the upkeep of enchanted creature's controller, … untap that creature" (Apathy): the Aura's host
      if (/\benchanted creature\b/.test(before) && !/\btarget\b/.test(before) && /^(?:you may )?(?:then )?untap that creature$/.test(w)) return set('attached');
      return set('event');
    } }
  // T221: "untap all Forests put onto the battlefield this way" (Hunting Wilds): what the put before it put onto the battlefield
  if (/^(?:you may )?untap all [a-z]+ put onto the battlefield this way$/.test(w)) return set('made');
  { const q = /\b(?:defending player|that player|enchanted|equipped|attacking|blocking) /.test(lc(f.text)) && !/\bwith|without|that\b/.test(lc(f.text)) ? null : qualifierUnread(f); if (q) return unread('qualifier: ' + q); }
  // every permanent of a kind
  if (f.all || /^(?:you may )?untap (?:all|each)\b/.test(w)) {
    if (/\bthat attacked this turn\b|\bthat player\b|\bchosen\b|\beach opponent attacking\b/.test(w) && !/\b(?:target player|that player) controls\b/.test(w)) {
      if (!/\bthat attacked this turn\b/.test(w)) return unread(w);
    }
    // (A94, Reins of Power: "all creatures target opponent controls" is that one opponent's, though the data says controller 'opp')
    const whose = /\byour opponents control\b|\ban opponent controls\b/.test(w) ? 'opp'
      : /\b(?:target player|that player|target opponent|chosen player) controls\b/.test(w) || who === 'target_player' || who === 'target_opponent' ? 'player'
        : f.controller === 'opp' ? 'opp' : f.controller === 'you' || /\byou control\b/.test(w) ? 'you' : 'any';
    return set('all', { whose, filter: f.types || f.sub || f.text || f.colors ? null : allNoun(w) });
  }
  // T3: "untap it and all Samurai you control" (Godo, Bandit Warlord): this permanent and every permanent you control of that
  // subtype (a subtype word, filter.js subWord), as one untap
  // (the data may split it: a self untap beside this one; then this one is the subtype's only)
  { const m = /^(?:you may )?untap (?:it|this creature|~) and all ([a-z]+?)s? you control$/.exec(w);
    if (m && !f.or_self && !/\btarget\b/.test(w)) return set('all', { whose: 'you', filter: { sub: [m[1]] }, andSelf: !((a && a.effects) || []).some(x => x !== e && x.op === 'untap' && x.target && x.target.object && x.target.object.or_self) }); }
  // "untap up to N lands", "untap two lands you control": chosen as it resolves, no target
  // (T3: "untap a creature you control", White Plume Adventurer: one, chosen as it resolves)
  { const m1 = /^(?:you may )?untap (a|an|one) (land|creature|artifact|permanent) you control$/.exec(w);
    if (m1) return set('some', { n: 1, upTo: false, kind: KIND[m1[2]] }); }
  { const m = /^(?:you may )?(?:you )?untap (up to )?(\w+) (lands|creatures|artifacts|permanents|nonland permanents)(?: you control)?$/.exec(w);
    if (m && (num(m[2]) != null || (m[2] === 'x' && rd.xQty))) return set('some', { n: m[2] === 'x' ? 'x' : num(m[2]), upTo: !!m[1], kind: KIND[m[3].replace(/s$/, '')] }); }
  // targets
  if (/\btarget\b/.test(w) || (e.target && e.target.n_targets)) {
    const whose = f.controller === 'opp' || /\b(?:an opponent|your opponents) controls?\b|\byou don'?t control\b/.test(w) ? 'opp' : f.controller === 'you' || /\byou control\b/.test(w) ? 'you' : 'any';
    if (!f.types && !f.sub && !f.text && !nounOf(w)) return unread(w);
    // T221: "Untap up to one target creature and up to one target land" (Kiora, Master of the Depths): the data gives one untap per
    // target, each with its own filter; this one is the one whose filter is its noun
    { const m = /^untap (up to one|one) target ([a-z]+) and (up to one|one) target ([a-z]+)$/.exec(w), us = ((a && a.effects) || []).filter(x => x && x.op === 'untap');
      if (m && us.length === 2 && f.types && f.types.length === 1 && [m[2], m[4]].includes(f.types[0]) && m[2] !== m[4] && us.every(x => x.target && x.target.object && x.target.object.types && x.target.object.types.length === 1) && new Set(us.map(x => x.target.object.types[0])).size === 2) {
        const i = m[2] === f.types[0] ? 1 : 3; return set('target', { whose, upTo: /^up to/.test(m[i]), n: 1, filter: null }); } }
    if (/,|\band\b/.test(w) && /\btarget\b.*\btarget\b/.test(w)) return unread(w);   // "up to one target artifact, up to one target creature, and …"
    // T145: "target attacking creature" with no 'attacking' in the data's filter (Thaumatic Compass): only an attacker
    if (/\btarget attacking (?:creature|permanent)\b/.test(w) && f.types && !/\battacking\b/.test(lc(f.text))) return set('target', { whose, filter: Object.assign({}, f, { text: ((f.text ? f.text + ' ' : '') + 'attacking').trim() }) });
    // (Tezzeret, Cruel Captain: "Untap target artifact or creature"): the data's object is only the words "artifact or
    // creature", no types: the types are the sentence's noun (before: any permanent, a land untapped)
    const typeWords = !f.types && !f.sub && f.text && /^(?:artifact|creature|land|enchantment|planeswalker)(?:(?:, | or |, or )(?:artifact|creature|land|enchantment|planeswalker))+$/.test(lc(f.text));
    return set('target', { whose, filter: typeWords ? nounOf(w) : f.types || f.sub || f.text ? null : nounOf(w) });
  }
  return unread(w);
}
function allNoun(w) {
  const m = /\buntap all (non-?[a-z]+ )?([a-z]+?)s?\b/.exec(w);
  if (!m) return null;
  return ['creature', 'land', 'artifact', 'permanent'].includes(m[2]) ? { types: [m[2]] } : null;
}

function walkAbility(a, def) {
  const map = assign(a, 'untap', VERB);
  const moded = require('./tap').inModes(a.effects, new Set(), false);
  // T73: an untap with no words inside a mode of a modal that has its own words ("You may tap or untap target permanent, then
  // you may tap or untap another target permanent", Hidden Strings: two modals, each "tap or untap" one target): the modal's
  // words are its clause, not the whole sentence of both
  const modalText = new Map();
  { const walk = (effs, mt) => { for (const e of [].concat(effs || [])) { if (!e || typeof e !== 'object') continue; if (mt && e.op === 'untap') modalText.set(e, mt); const own = e.op === 'modal' && e.modes && e.modes.options && VERB.test(lc(e.text)) ? lc(e.text) : mt; walk(e.sub, mt); walk(e.then, mt); walk(e.else, mt); if (e.modes && e.modes.options) for (const o of e.modes.options) walk(o, own); } }; walk(a.effects, null); }
  for (const [e, { clause: cl0 }] of map) { const cl1 = !lc(e.text) && modalText.get(e) ? modalText.get(e) : cl0;
    // (c5 Vedalken Anatomist: "you may tap or untap that creature": the mode's own verb, read/tap.js TOGGLE_THAT)
    const clause = moded.has(e) && require('./tap').TOGGLE_THAT.test(lc(cl1 || '').replace(/\.$/, '')) ? lc(cl1).replace(/\.$/, '').replace('tap or untap', 'untap') : cl1; read(e, a, def, clause); if (moded.has(e) && e.rd && e.rd.toggle) { e.rd.toggle = false; e.rd.byMode = true; } }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
  // what Game#_othersUntap reads: every 'step' reading of the card (a static rule, 502.3: the data sometimes files it as a
  // trigger on turn_begins, which would put it on the stack: such a record is moved to the statics)
  const steps = [];
  for (const k of ['statics', 'triggers']) for (const r of (def[k] || []).slice()) {
    const a = r && (r.a || r), es = listOf(a && a.effects, []);
    const st = es.filter(e => e.op === 'untap' && e.rd && e.rd.form === 'step');
    for (const e of st) steps.push(Object.assign({}, e.rd.step, e.condition && !/^during (?:each other player|each opponent)/.test(lc(e.condition.text)) ? { cond: e.condition } : e.rd.stepCond ? { cond: e.rd.stepCond } : {}));
    if (k === 'triggers' && st.length && st.length === es.length) { def.triggers.splice(def.triggers.indexOf(r), 1); def.statics.push(r); }
  }
  def.rdUntapSteps = steps.length ? steps : null;
}


// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know; those that are not
// subtypes make F.matches skip): the reading marks such a filter unread instead of letting it fail at the table.
let SUBS = null;
function qualifierUnread(f, words) {
  return require('./filter').qualifierUnread(f);   // P34: one reader for qualifiers
}

module.exports = { qualifierUnread, parse, read, VERB };
