'use strict';
// P31c trigger:becomes_tapped / becomes_untapped / tapped_for_mana. Every wording decision about WHEN a tap trigger fires
// ("whenever this creature becomes tapped", "whenever enchanted land becomes tapped", "whenever a creature an opponent controls
// becomes tapped", "whenever a player taps a land for mana", "whenever ~ becomes untapped during your untap step") is read
// here, once, into fields on the trigger (rec.a.trigger.rdTap); Game#_emit decides from those fields only (fits()).
// The events: Game#tappedNow / #untappedNow emit becomes_tapped / becomes_untapped on the permanent's controller for each
// permanent (forwarded to the other seats as an opponent's); Game manaTapped emits tapped_for_mana.
//
//   rd = {
//     ev        the event: 'becomes_tapped' | 'becomes_untapped' | 'tapped_for_mana'
//     hear      the engine events it listens to (a pair head "enters or becomes tapped" adds etb, "leaves the battlefield or
//               becomes untapped" adds ltb: both of the source itself)
//     self      this permanent itself
//     host      the permanent the source is attached to ("enchanted creature / land / artifact / permanent", "equipped
//               creature", "fortified land")
//     perm      a permanent of a kind: { types: [...] any of, subs: [...] any of, whose: 'you'|'opp'|'any', other, nonbasic, snow }
//     during    'your_turn' | 'untap_step' (your untap step)
//     tapper    'you': tapped by a spell or ability you control ("whenever you tap an untapped creature an opponent controls")
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const SUBS = new Set(require('../subtypes.json'));
const lc = s => String(s || '').toLowerCase();
const TYPES = new Set(['creature', 'permanent', 'planeswalker', 'artifact', 'enchantment', 'land', 'battle']);
const EVENTS = new Set(['becomes_tapped', 'becomes_untapped', 'tapped_for_mana']);

function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.backDef && def.backDef.name, def && def.copyName]) if (n) for (const p of String(n).split(' // ')) { out.add(lc(p)); out.add(lc(p.split(',')[0])); }
  return [...out].filter(n => n && n.length > 2).sort((a, b) => b.length - a.length);
}
function headOf(text, def) {
  for (const l0 of String(text || '').split('\n')) {
    let l = lc(l0).trim().replace(/^(?:[^—|]*[—|]\s*)/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : ''));
    for (const n of names(def)) l = l.split(n).join('~');
    const c = /\bwhenever ((?:this creature|~) (?:saddles a mount or )?crews a vehicle(?: during your main phase)?),/.exec(l);   // T326 batch 11
    if (c) return c[1].trim();
    const sd = /\bwhenever ((?:this creature|~) becomes saddled for the first time each turn),/.exec(l);   // trip3 (Stubborn Burrowfiend)
    if (sd) return sd[1].trim();
    const ao = /\bwhenever (an? (?:[a-z]+(?: permanent)?, )+(?:or )?[a-z]+(?: permanent)? becomes tapped),/.exec(l);   // c5 (Royal Decree: a list with commas; readPerm anyOf)
    if (ao) return ao[1].trim();
    const m = /\bwhen(?:ever)? ([^,.]*?\b(?:become?s? (?:un)?tapped|is tapped for mana|taps? [^,.]* for mana)[^,.]*|you tap (?:an?|one or more) untapped [^,.]*|you untap one or more permanents during your untap step)/.exec(l);   // (T326 The Millennium Calendar: the last)
    if (m) return m[1].trim();
  }
  return null;
}

/** "a creature an opponent controls", "an Island an opponent controls", "a nonbasic land", "a creature or land" */
function readPerm(s) {
  // T326 batch K (Mine Layer): "a land with a mine counter on it": one with a counter of that kind on it (p.counter)
  let ctr = null; { const cm = /^(.+?) with an? ([a-z+/0-9-]+) counter on it$/.exec(s); if (cm) { ctr = cm[2]; s = cm[1]; } }
  // e3 (Roots of Life): "a land of the chosen type an opponent controls": of the basic land type its source chose as it entered (p.chosenLand)
  let chosenLand = false; { const cm = /^(an? land) of the chosen type( you control| an opponent controls)?$/.exec(s); if (cm) { chosenLand = true; s = cm[1] + (cm[2] || ''); } }
  // c5 (Royal Decree): "a Swamp, Mountain, black permanent, or red permanent": any of those land types or colours (p.anyOf)
  { const am = /^an? ((?:[a-z]+(?: permanent)?, )+(?:or )?[a-z]+(?: permanent)?)$/.exec(s);
    if (am && / permanent\b/.test(am[1])) { const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, any = { subs: [], colours: [] };
      for (const w of am[1].replace(/^or |, or |, /g, ',').split(',').map(x => x.trim()).filter(Boolean)) { const cm = /^(white|blue|black|red|green) permanent$/.exec(w); if (cm) any.colours.push(COL[cm[1]]); else if (SUBS.has(w)) any.subs.push(w); else return null; }
      if (any.colours.length && any.subs.length) return { types: [], subs: [], whose: 'any', anyOf: any }; } }
  const m = /^(another |an? )([a-z -]+?)( you control| an opponent controls)?$/.exec(s);
  if (!m) return null;
  const p = { types: [], subs: [], whose: m[3] ? (/you/.test(m[3]) ? 'you' : 'opp') : 'any' };
  if (ctr) p.counter = ctr;
  if (chosenLand) p.chosenLand = true;
  if (/another/.test(m[1])) p.other = true;
  let or = false;
  for (const w of m[2].replace(/,/g, ' ').trim().split(/\s+/)) {   // (e2 Keeper of Progenitus: "a Mountain, Forest, or Plains": any of them)
    if (w === 'or') { or = true; continue; }
    if (w === 'nonbasic') { p.nonbasic = true; continue; }
    if (w === 'nontoken') { p.nontoken = true; continue; }   // T178 (Deeproot Pilgrimage)
    if (w === 'snow') { p.snow = true; continue; }
    if (TYPES.has(w)) p.types.push(w); else if (SUBS.has(w)) p.subs.push(w); else if (/s$/.test(w) && TYPES.has(w.slice(0, -1))) p.types.push(w.slice(0, -1)); else return null;   // (T178: a plural noun after "one or more")
  }
  if (p.subs.length && p.types.length && or) return null;
  if (!p.types.length && !p.subs.length) return null;
  return p;
}
function readSubj(s, rd, def) {
  // a short form of the card's own name ("Lieutenant Sulu" for Lieutenant Hikaru Sulu)
  if (def && def.name && !/^(?:an?|another|this|enchanted|equipped|fortified|one|two) /.test(s) && s.split(' ').every(w => lc(def.name).split(/[ ,]+/).includes(w))) { rd.self = true; return true; }
  if (/^(?:this (?:creature|permanent|land|artifact|enchantment|token)|~)$/.test(s)) { rd.self = true; return true; }
  if (/^(?:enchanted (?:creature|land|artifact|permanent)|equipped creature|fortified land)$/.test(s)) { rd.host = true; return true; }
  const p = readPerm(s); if (p) { rd.perm = p; return true; }
  return false;
}

// the other half of a pair head, unless the data already holds it as a trigger of its own (Champions of the Shoal's etb)
function pair(rd, ev, text, def) {
  if (!((def && def.triggers) || []).some(r => r.a && r.a.trigger && r.a.trigger.event === ev && r.a.text === text)) rd.hear.push(ev);
}
function readHead(text, def, ev) {
  const h = headOf(text, def);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  const rd = { ev, hear: [ev] };
  let r = h, x;
  // T326 batch 11: "Whenever this creature crews a Vehicle" (Speedway Fanatic), "saddles a Mount or crews a Vehicle during your main
  // phase" (Canyon Vaulter): Game#crew / #saddle emit 'crews' { obj: the Vehicle or Mount ("that Vehicle"), crewer, kind } as it taps
  if (ev === 'becomes_tapped' && (x = /^(this creature|~) (saddles a mount or )?crews a vehicle( during your main phase)?$/.exec(r))) {
    rd.self = true; rd.hear = ['crews']; rd.crews = { saddle: !!x[2], main: !!x[3] };
    Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
    return rd;
  }
  // c5c34c (Agent Maria Hill): "Whenever ~ becomes tapped to pay a teamwork cost": Game#cast emits 'teamwork_tap' { obj } for each creature
  // it taps for a spell's teamwork (read/cost.js opt_kw 'teamwork')
  if (ev === 'becomes_tapped' && /^(?:this creature|~) becomes tapped to pay a teamwork cost$/.test(r)) {
    rd.self = true; rd.hear = ['teamwork_tap'];
    Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
    return rd;
  }
  // trip3 (Stubborn Burrowfiend): "Whenever this creature becomes saddled for the first time each turn": Game#saddle emits 'saddled'
  // only the first time this permanent is saddled in a turn
  if (ev === 'becomes_tapped' && /^(?:this creature|~) becomes saddled for the first time each turn$/.test(r)) {
    rd.self = true; rd.hear = ['saddled']; rd.saddled = true;
    Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
    return rd;
  }
  // c5 (Encumbered Reejerey): "Whenever this creature becomes tapped while it has a -1/-1 counter on it": only while the source
  // has a counter of that kind as it becomes tapped (fits: src.counters)
  if (ev === 'becomes_tapped' && (x = /^(?:this creature|~) becomes tapped while it has an? ([a-z+\/0-9-]+) counter on it$/.exec(r))) {
    rd.self = true; rd.whileCtr = x[1];
    Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
    return rd;
  }
  // c5 (Haunting Wind): "Whenever an artifact becomes tapped or a player activates an artifact's ability without {T} in its activation
  // cost, …": the data files the activation half as its own activates_ability record (read/trigger_activates.js); this one is the tap half
  // (T326, from c5c34c: Artifact Possession's "Whenever enchanted artifact becomes tapped or a player activates an ability of enchanted artifact …")
  if (ev === 'becomes_tapped' && (x = /^(an? [a-z]+|enchanted artifact) becomes tapped or a player activates (?:an? [a-z]+'s ability|an ability of enchanted artifact) without \{t\} in its activation cost$/.exec(r)) && def && (def.triggers || []).some(t => t && t.a && t.a.trigger && t.a.trigger.event === 'activates_ability' && lc(t.a.text) === lc(text))) r = x[1] + ' becomes tapped';
  if ((x = / during your (turn|untap step)$/.exec(r))) { rd.during = x[1] === 'turn' ? 'your_turn' : 'untap_step'; r = r.slice(0, x.index); }
  if (ev === 'tapped_for_mana') {
    if ((x = /^(you|an opponent|a player) taps? (.+) for mana$/.exec(r))) {
      rd.by = x[1] === 'you' ? 'you' : x[1] === 'a player' ? 'any' : 'opp';
      if (/^this (?:land|creature|artifact)$/.test(x[2])) rd.self = true;
      else { const p = readPerm(x[2]); if (!p) return { unread: h }; rd.perm = p; }
    } else if ((x = /^(.+) is tapped for mana$/.exec(r))) { if (!readSubj(x[1], rd, def)) return { unread: h }; }
    else return { unread: h };
  } else {
    const word = ev === 'becomes_tapped' ? 'tapped' : 'untapped';
    // T250: "whenever you tap an untapped creature an opponent controls" (Icewrought Sentry, Hylda), "one or more untapped
    // creatures your opponents control" (Sharae: once per batch, 603.2c): a permanent of an opponent's that became tapped by a
    // spell or ability you control (effects.js tapUntap hands the event its tapper). Only an opponent's permanent: a cost of
    // yours that taps your own (crew, convoke, {T}) carries no tapper, so "you control" stays unread.
    // T326 (The Millennium Calendar): "Whenever you untap one or more permanents during your untap step, put that many …": once for
    // the untap step's batch of your permanents (603.2c), "that many" its size (Game#untapEmit evt.amount)
    if (ev === 'becomes_untapped' && rd.during === 'untap_step' && /^you untap one or more permanents$/.test(r)) { rd.perm = readPerm('a permanent you control'); rd.some = true; rd.untapCount = true; }
    else
    if (ev === 'becomes_tapped' && (x = /^you tap (an?|one or more) untapped (.+)$/.exec(r))) {
      const p = readPerm('a ' + x[2].replace(/ your opponents control$/, ' an opponent controls').replace(/\b([a-z]+)s(?= an opponent controls$)/, '$1'));
      if (!p || p.whose !== 'opp' || rd.during) return { unread: h };
      rd.perm = p; rd.tapper = 'you'; if (x[1] === 'one or more') rd.some = true;
    }
    else
    // a pair head of the source itself: "this creature enters or becomes tapped", "this artifact leaves the battlefield or becomes untapped"
    if ((x = new RegExp('^(this [a-z]+|~) (enters|leaves the battlefield) or become?s? ' + word + '$').exec(r))) { rd.self = true; pair(rd, x[2] === 'enters' ? 'etb' : 'ltb', text, def); }
    else if ((x = new RegExp('^(this [a-z]+|~) become?s? ' + word + ' or leaves the battlefield$').exec(r))) { rd.self = true; pair(rd, 'ltb', text, def); }
    // T326 (Coffin Queen): "When this creature becomes untapped or you lose control of this creature": the control half is the data's
    // state_trigger record (read/trigger_state_trigger.js lost_control)
    else if (ev === 'becomes_untapped' && /^(this creature|~) becomes untapped or you lose control of (this creature|~)$/.test(r)) rd.self = true;
    // T178: "one or more nontoken Merfolk you control become tapped" (Deeproot Pilgrimage): once for each batch of them (603.2c)
    else if ((x = new RegExp('^one or more (.+?) become ' + word + '$').exec(r))) { const p = readPerm('a ' + x[1]); if (!p) return { unread: h }; rd.perm = p; rd.some = true; }
    else if ((x = new RegExp('^(.+?) become?s? ' + word + '(?: or is dealt damage)?$').exec(r))) { if (!readSubj(x[1], rd, def)) return { unread: h }; }   // Cryoshatter: its dealt-damage half is its own trigger (read/trigger_damage.js)
    else return { unread: h };
  }
  Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
  return rd;
}

function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return true;
  if (/^(?:if|as long as|unless|only|while)\b/.test(c)) return false;
  return lc(head).includes(c.replace(/^this creature /, ''));
}

function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdTap && tr.rdTap.key === key) return tr.rdTap;
  // T326 (Undiscovered Paradise: "{T}: Add one mana of any color. During your next untap step, as you untap your permanents, return
  // this land to its owner's hand."): set up as it is tapped for mana (Game#manaTapped obj.bounceUntap), done by Game#untapStep;
  // the data's split-off record hears nothing
  if (tr.event === 'becomes_untapped' && /^during your next untap step, as you untap your permanents, return (?:this land|~) to its owner'?s hand\.?$/i.test(String(rec.a.text || '').trim()) && def && (def.manaAbilities || []).length === 1 && /^\{t\}: add [^.\n]+\. during your next untap step, as you untap your permanents, return (?:this land|~) to its owner'?s hand\.?$/im.test(String(def.text || ''))) {
    const rd0 = { ev: 'becomes_untapped', hear: [], bounceUntap: true, condRead: true };
    Object.defineProperty(rd0, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdTap', { value: rd0, enumerable: false, configurable: true, writable: true });
    return rd0;
  }
  const rd = readHead(rec.a.text, def, tr.event);
  // an intervening "if" (603.4) stays the trigger's condition: Game#_triggerCtx / _resolveTrigger check it on trigger and resolution
  if (!rd.unread && tr.condition && tr.condition.text && /^if\b/.test(lc(tr.condition.text).trim()) && !require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + lc(tr.condition.text);
  if (!rd.unread && rd.whileCtr && tr.condition && lc(tr.condition.text).trim().replace(/[.,]$/, '') === 'while it has a' + (/^[aeiou]/.test(rd.whileCtr) ? 'n ' : ' ') + rd.whileCtr + ' counter on it') rd.condRead = true;   // (c5: the head's own "while", read above)
  else if (!rd.unread && tr.condition && tr.condition.text && !/^if\b/.test(lc(tr.condition.text).trim())) { if (condRestated(tr, rd.head)) rd.condRead = true; else rd.unread = 'condition: ' + lc(tr.condition.text); }
  // T14: a mana-adding "tapped for mana" trigger is a triggered mana ability (605.1b) that cards.js reads as the source's
  // manaBonus (read/add_mana.js bonusHead + bonus: which permanent, whose, monarch, {C}, the chosen colour) and Game#sources
  // applies as the mana is made, never through the stack: read when that reading reads it whole (hear nothing here)
  if (tr.event === 'tapped_for_mana') {
    const RM = require('./add_mana');
    if (RM.addsMana(rec.a.text) && RM.bonusHead(rec.a.text) && RM.bonus(def || {}, rec.a)) { const k = rd.key; for (const x of Object.keys(rd)) delete rd[x]; Object.assign(rd, { ev: 'tapped_for_mana', hear: [], manaRule: true }); }
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdTap', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
function objFits(G, rd, o, src, F) {
  if (!o) return false;
  if (rd.self) return o === src;
  if (rd.host) return !!src.attachedTo && src.attachedTo === o;
  const p = rd.perm; if (!p) return false;
  const H = o.home || G, mine = H === G, d = o.def;
  if (p.whose === 'you' && !mine) return false;
  if (p.whose === 'opp' && mine) return false;
  if (p.other && o === src) return false;
  if (p.anyOf && !(p.anyOf.subs.some(s => F.hasSub(H, o, s)) || p.anyOf.colours.some(c => ((H.chars(o).colors) || d.colors || []).includes(c)))) return false;   // (c5 Royal Decree)
  if (p.types.length && !p.types.some(t => t === 'permanent' || (d.types && d.types.has(t)) || (t === 'creature' && H.isCreature && H.isCreature(o)))) return false;
  if (p.subs.length && !p.subs.some(s => F.hasSub(H, o, s))) return false;
  if (p.nonbasic && d.supertypes && d.supertypes.has('basic')) return false;
  if (p.counter && !(((o.counters || {})[p.counter] || 0) > 0)) return false;
  if (p.chosenLand && !(src && src.chosenLandType && F.hasSub(H, o, src.chosenLandType))) return false;
  if (p.snow && !(d.supertypes && d.supertypes.has('snow'))) return false;
  if (p.nontoken && o.isToken) return false;
  return true;
}
/** G: the trigger's controller. */
function fits(G, rd, evt, src, F, event) {
  if (!rd.hear.includes(event)) return false;
  if (event === 'etb' || event === 'ltb') return evt.obj === src;
  if (event === 'saddled') return !!rd.saddled && evt.obj === src;
  if (event === 'teamwork_tap') return evt.obj === src;   // c5c34c (Agent Maria Hill)
  if (event === 'crews') return !!rd.crews && evt.crewer === src && (evt.kind === 'crew' || rd.crews.saddle) && (!rd.crews.main || (/^main/.test(G.phase || '') && (!G.table || G.table.active === G)));
  const o = evt.obj, H = (o && o.home) || G;
  if (rd.by === 'you' && H !== G) return false;
  if (rd.by === 'opp' && H === G) return false;
  if (rd.tapper === 'you' && evt.tapper !== G) return false;   // T250: tapped by a spell or ability G controls
  if (!objFits(G, rd, o, src, F)) return false;
  if (rd.whileCtr && !(((src.counters || {})[rd.whileCtr] || 0) > 0)) return false;
  if (rd.during) {
    const A = G.table ? G.table.active : G;
    if (A !== G) return false;
    if (rd.during === 'untap_step' && !evt.untapStep) return false;
  }
  // T178: "one or more …": once for the permanents that became tapped together (one Table#settleSeq batch, 603.2c)
  if (rd.some) { const T = G.table, b = (T ? T.turnId() + ':' + (T.settleSeq || 0) : G.turnKey + ':' + (G.epoch || 0)); src.used = src.used || {}; if (src.used.tapSome === b) return false; src.used.tapSome = b; }
  return true;
}
/** The card pass: a permanent at the table that fits, as the event. */
function synth(g, src, rec, F) {
  const rd = read(rec, src.def);
  if (rd.unread) return null;
  const seats = [g].concat((g.opps || []).map(p => p.game).filter(x => x && !x.eliminated));
  let obj = null;
  if (rd.self) obj = src; else if (rd.host) obj = src.attachedTo || null;
  else for (const h of seats) for (const o of h.bf) if (!obj && objFits(g, rd, o, src, F) && !(rd.by === 'you' && h !== g) && !(rd.by === 'opp' && h === g)) obj = o;
  if (!obj) return null;
  const h = obj.home || g;
  if (rd.ev === 'becomes_tapped') obj.tapped = true;
  if (rd.ev === 'becomes_untapped') obj.tapped = false;
  return { h, ev: rd.ev, payload: rd.tapper === 'you' ? { obj, controller: 'you', tapper: g } : { obj, controller: 'you' } };
}

module.exports = { read, parse, fits, synth, readHead, EVENTS };
