'use strict';
// P27 leaving triggers: dies, leaves the battlefield, put into a graveyard, sacrifice. Every wording decision about WHEN such a
// trigger fires is read here, once, into fields on the trigger (rec.a.trigger.rdLeave); Game#_emit decides from those fields
// only (fits()). The per-event files (read/trigger_dies.js, trigger_ltb.js, trigger_put_into_graveyard.js,
// trigger_sacrifice.js) are this reader under the name the card lock looks for (read/trigger_<event>.js).
//
//   rd = {
//     hear       the engine event(s) the head is about: ['dies'] (battlefield to a graveyard), ['ltb'] (to any zone),
//                ['to_graveyard'] (a card put into a graveyard; tokens arrive as 'dies'), ['sacrifice']
//     self       "when this creature / ~ dies": only itself
//     orSelf     "this creature or another creature you control": itself, or another that fits
//     other      "another …": never itself
//     attached   'enchanted' | 'equipped': the permanent the source was attached to as it left
//     whose      'you' | 'opp' | 'any': who controlled it as it left (603.10a: last known information)
//     owner      'you' | 'opp' | 'not_you': "put into your graveyard", "you control but don't own"
//     alts, adj  what left (read/trigger_etb.js readFilter) and its qualifiers as it last existed: token / nontoken, types,
//                subtypes, colours, power / toughness, keywords, counter (a kind of counter on it), attacking, dealtBy ('self':
//                "dealt damage by this creature this turn"), card (a card, not a token)
//     n          1 | 'some' ("one or more": once per batch leaving together) | k ("two or more": once, when k of a batch fit)
//     from       to_graveyard: 'battlefield' | 'anywhere' | 'library' | 'hand' | 'not_battlefield'
//     who        sacrifice: 'you' | 'opp' | 'any' (who sacrificed it)
//     during     'combat' | 'your_turn' | 'opp_turn'
//     withoutDying  "leave the battlefield without dying"
//     toHand     "is / are returned to [your] hand" (an ltb to a hand)
//     orExile    "dies or is put into exile": the exile half is its own record (event exiled), not read here
//     pair       the other event of an "enters or dies" head (that half is its own record)
//     kw         a keyword's own trigger (soulshift, afterlife, modular, recover, haunt, …): its keyword part decides
//     delayed    "when that creature dies this turn": made by the spell (effects.js whenDies), never fires from the card
//     anyOf      T253: two alternatives joined by "or", each a reading of its own (readOr); fits() asks either
//     unread     the words not understood: the trigger never fires and Game#skip records the gap
//   }

const TE = require('./trigger_etb');
const lc = s => String(s || '').toLowerCase();
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
const KW = ['soulshift', 'afterlife', 'modular', 'recover', 'haunt', 'persist', 'undying', 'living metal', 'squad', 'decayed', 'vanishing', 'fading', 'riot', 'backup', 'dethrone', 'bloodthirst', 'graft', 'exploit', 'unearth', 'champion', 'totem armor', 'umbra armor', 'aftermath'];

const TOKEN_LEAVE_MADE = def => [].concat(def.abilities || []).some(a => a && a.kind !== 'triggered' && /\bcreate (?:a|an|one) [^.]*\btoken\b[^.]*\.\s*when that token leaves the battlefield, /i.test(String(a.text || '')));
function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.faceName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) {
    if (!n) continue; const l = lc(n).trim(); if (!l) continue;
    out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' of ')[0].trim()); out.add(l.split(' the ')[0].trim());
    // e2 (Zurgo Helmsmasher): a two-word name the card's own text shortens to its first word ("dealt damage by Zurgo this turn")
    { const fw = String(n).trim().split(/\s+/); if (fw.length === 2 && fw[0].length > 3 && /^[A-Z]/.test(fw[0]) && new RegExp('\\b' + esc(fw[0]) + '\\b(?! ' + esc(fw[1]) + ')').test(String((def && def.text) || ''))) out.add(lc(fw[0])); }
  }
  return [...out].filter(x => x.length > 2).sort((a, b) => b.length - a.length);
}
const esc = x => x.replace(/[.*+?^${}()|[\]\\!]/g, '\\$&');

// "with a +1/+1 counter on it", "dealt damage by this creature this turn", "attacking", "you control but don't own": the qualifiers
// read/trigger_etb.js readFilter does not know, taken off first.
function preStrip(s, rd) {
  let m;
  const adj = {};
  if ((m = /\s+with (?:a|an|one or more) ([+-]\d\/[+-]\d|[a-z]+) counters? on (?:it|them)$/.exec(s))) { adj.counter = m[1]; s = s.slice(0, m.index); }
  else if ((m = /\s+with (?:a|an) counter on it$|\s+with (?:one or more )?counters on (?:it|them)$/.exec(s))) { adj.counter = 'any'; s = s.slice(0, m.index); }
  // T326 batch K (Kraven the Hunter): "a creature an opponent controls with the greatest power among creatures that player controls":
  // as it left, no other creature of that player's had more power (fits: greatestPow)
  if ((m = /\s+with the greatest power among creatures (?:that player|its controller) controls$/.exec(s))) { adj.greatestPow = true; s = s.slice(0, m.index); }
  if ((m = /\s+(?:that was )?dealt damage by (?:this creature|this permanent|~) this turn$/.exec(s))) { adj.dealtBy = 'self'; s = s.slice(0, m.index); }
  else if ((m = /\s+(?:that was )?dealt damage by (?:equipped|enchanted) creature this turn$/.exec(s))) { adj.dealtBy = 'equipped'; s = s.slice(0, m.index); }   // (c5c34c Vampiric Embrace: "enchanted creature", the Aura's host the same way)
  else if ((m = /\s+(?:that was )?dealt damage this turn by an? ([a-z]+) you controlled$/.exec(s))) { adj.dealtBy = { sub: m[1] }; s = s.slice(0, m.index); }   // e2 (Shelob, Child of Ungoliant)
  // e2 (Reckless Blaze: "Whenever a creature you control dealt damage this way dies this turn"): the creatures the spell's damage
  // was dealt to; the trigger is armed bound to them (Game#armLater rd.dealtWay), so the words need no check of their own here
  if (!adj.dealtBy && (m = /\s+dealt damage this way$/.exec(s))) { rd.dealtWay = true; s = s.slice(0, m.index); }
  if ((m = /\s+without ([a-z ]+)$/.exec(s)) && TE.KWS && m[1].split(/ or | and /).every(k => TE.KWS.has(k))) { adj.notKws = m[1].split(/ or | and /); s = s.slice(0, m.index); }
  // "an equipped creature you control", "an enchanted creature", "a modified creature" (700.9: counters, equipped, or
  // enchanted by an Aura its controller controls): what was attached to it as it left (snapshot)
  if ((m = /^(?:(nontoken) )?(equipped|enchanted|modified) (.+)$/.exec(s))) { adj.state = m[2]; s = ((m[1] ? m[1] + ' ' : '') + m[3]).trim(); }
  if ((m = /\s+you control but don'?t own$/.exec(s))) { rd.whose = 'you'; rd.owner = 'not_you'; s = s.slice(0, m.index); }
  // T218: "a nontoken creature enchanted player controls" (Curse of Clinging Webs): the player this Aura enchants (src.enchantsPlayer)
  if ((m = /\s+(?:that )?enchanted player controls$/.exec(s))) { rd.whose = 'enchanted_player'; s = s.slice(0, m.index); }
  // T218: "a permanent owned by another player" (Kothophed): its owner is not you
  if ((m = /\s+owned by (another player|an opponent)$/.exec(s))) { rd.owner = m[1] === 'an opponent' ? 'opp' : 'not_you'; s = s.slice(0, m.index); }
  // T326: "a goaded attacking or blocking creature" (Baeloth Barrityl): goaded as it left (701.15), and in combat either way
  if ((m = /^goaded ([a-z].*)$/.exec(s))) { adj.goaded = true; s = m[1]; }
  if ((m = /^(.*?)\battacking or blocking ([a-z].*)$/.exec(s))) { adj.inCombat = true; s = (m[1] + m[2]).trim(); }
  if ((m = /^(.*?)\battacking ([a-z].*)$/.exec(s)) && !/\bnon/.test(m[1])) { adj.attacking = true; s = (m[1] + m[2]).trim(); }
  // c5c34c (Baneclaw Marauder): "a creature blocking this creature": blocking the trigger's source as it died (view blockedAtts)
  if ((m = /\s+blocking (?:this creature|~)$/.exec(s))) { adj.blockingSelf = true; s = s.slice(0, m.index); }
  if ((m = /^(.*?)\bblocking ([a-z].*)$/.exec(s))) { adj.blocking = true; s = (m[1] + m[2]).trim(); }
  // "creature card", "land cards", "another card": a card (a token is not one)
  if ((m = /^(.*?)\s*\bcards?$/.exec(s))) { adj.card = true; s = m[1].trim(); }
  return { s, adj };
}

const SELF = /^(?:this(?: [a-z]+(?: [a-z]+)?)?|~|it)$/;
function readSubject(subj, rd) {
  let s = subj, x;
  s = s.replace(/^(?:a|an) ([a-z ]+?) other than (?:this [a-z]+|~)$/, 'another $1');   // T326 (Last Laugh): "a permanent other than this enchantment"
  if (SELF.test(s)) { rd.self = true; return rd; }
  if ((x = /^(enchanted|equipped) ([a-z]+)$/.exec(s))) { rd.attached = x[1]; rd.alts = [{ noun: x[2] === 'permanent' ? 'permanent' : x[2], all: [] }]; return rd; }
  if (/^a commander an opponent controls$/.test(s)) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'opp'; return rd; }   // Sauron, Lord of the Rings
  if (/^(?:your commander|a commander you control)$/.test(s)) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return rd; }
  if ((x = /^(?:this [a-z]+|~) or (another|an?|one or more other) (.+)$/.exec(s))) { rd.orSelf = true; rd.other = true; s = x[2]; }
  else if ((x = /^another (.+)$/.exec(s))) { rd.other = true; s = x[1]; }
  else if ((x = /^(?:a|an) (.+)$/.exec(s))) s = x[1];
  else if ((x = /^one or more (other )?(.+)$/.exec(s))) { rd.n = 'some'; if (x[1]) rd.other = true; s = x[2]; }
  else if ((x = /^(\w+) or more (other )?(.+)$/.exec(s)) && num(x[1])) { rd.n = num(x[1]); if (x[2]) rd.other = true; s = x[3]; }
  else return { unread: subj };
  const p = preStrip(s, rd); s = p.s;
  if (/^(?:your commander|a commander)$/.test(s.replace(/ you control$/, ''))) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return rd; }
  if (!s && p.adj.card) { Object.assign(rd.adj, p.adj); rd.alts = null; return rd; }
  // "card" without a noun before it, but with an owner ("another card is put into your graveyard")
  const f = TE.readFilter(s);
  if (f.unread) return { unread: subj };
  rd.alts = f.alts; Object.assign(rd.adj, f.adj, p.adj);
  if (rd.adj.other) { rd.other = true; delete rd.adj.other; }
  // T39: a qualifier lkiFits does not test would be ignored in play (the trigger fires for any object): unread instead
  for (const x of [rd.adj].concat((rd.alts || []).map(y => y && y.adj).filter(Boolean))) if (Object.keys(x).some(k => x[k] != null && x[k] !== false && !LKI_ADJ.has(k))) return { unread: subj };
  if (f.whose === 'own') rd.owner = 'you'; else if (f.whose === 'opp_own') rd.owner = 'opp';
  else if (f.whose) { if (rd.whose && rd.whose !== f.whose) return { unread: subj }; rd.whose = f.whose; }
  if (f.whose === 'enchanted') return { unread: subj };
  return rd;
}

// The verb: what happened to it, and the event(s) that carry it.
//   dies / die                                                 -> dies
//   leaves / leave the battlefield                             -> ltb
//   is / are put into <a | your | an opponent's | its owner's> graveyard(s) [from the battlefield | anywhere | your library …]
const LEAVE_VERB = /\b(?:dies|die|leaves?|put into|returned to|sacrifices?|when you do|is put|are put)\b/;
const VERB = /^(.+?) (dies|die|leaves the battlefield|leave the battlefield|(?:is|are) put into (a|your|an opponent'?s|its owner'?s|their owner'?s|their owners'?|a player'?s)? ?graveyards?(?: from (the battlefield|anywhere other than the battlefield|anywhere|your library|a library|your hand|play))?)(.*)$/;
function readHead1(text, def, ev) {
  // T326 (Titania's Song): "If this enchantment leaves the battlefield, this effect continues until end of turn." is no trigger: the
  // static's own duration (Game#move adds the until-end-of-turn copy as it leaves; read/change_type.js lingerStatics)
  if (/^if this (?:enchantment|artifact|creature|permanent|land) leaves the battlefield, this effect continues until end of turn\.?$/.test(lc(String(text || '')).trim()) && require('./change_type').lingerStatics(def).length) return { delayed: 'linger', adj: {} };
  let t = String(text || '').replace(/\s*\([^)]*\)?/g, '').trim();
  { const ls = t.split('\n'); t = ls.find(x => /\bwhen(?:ever)?\b/i.test(x)) || ls[0]; }
  let l = lc(t).replace(/\band\/or\b/g, 'or').trim();
  // T326 batch 11 (Portcullis): "Return that card to the battlefield under its owner's control when this artifact leaves the
  // battlefield.": the head at the end of the sentence
  l = l.replace(/^(return [^.]+?) (when (?:this [a-z]+|~) leaves the battlefield)\.?$/, '$2, $1.');
  // a keyword's own trigger ("Soulshift 2", "Afterlife 1", "Modular", "Recover {2}{B}", "Haunt"): its keyword part decides
  for (const k of KW) if (l === k || new RegExp('^' + k + '(?:\\s+(?:\\d+|x|\\{.*)|\\s*$|\\s*—)').test(l)) return { kw: k, n: 1, adj: {} };
  l = l.replace(/^[^—]{1,60}—\s*(?=when)/, '');                // ability word ("Morbid — When …")
  // "When Captain Archer dies": a run of capitalised words sharing a word with the card's name is the card itself
  { const cm = /^(?:[^—]{1,60}—\s*)?(When|Whenever) ((?:[A-ZÀ-Þ][\p{L}\w'".&-]*)(?: (?:[A-ZÀ-Þ][\p{L}\w'".&-]*|of|the|and|&))*) (dies|leaves|is put|or |enters)/u.exec(t);
    const nw = new Set(lc(def && def.name).split(/[^\p{L}0-9'"]+/u).filter(w => w.length > 0 && !/^(?:the|of|and|a)$/.test(w)));
    if (cm && lc(cm[2]).split(/[^\p{L}0-9'"]+/u).some(w => nw.has(w))) l = l.replace(lc(cm[2]), '~'); }
  for (const n of names(def)) l = l.replace(new RegExp('^(when(?:ever)? )' + esc(n) + '(?![a-z])'), '$1~');
  // the card named later in the head: "dealt damage by Baron Sengir this turn", "whenever you sacrifice Kingpin or another creature"
  for (const n of names(def)) if (n.length > 3) l = l.replace(new RegExp('(\\b(?:by|sacrifice|than) )' + esc(n) + '(?![a-z])', 'g'), '$1~');
  // T27: "whenever this creature dies or another artifact you control is put into a graveyard from the battlefield" (Scrap
  // Trawler): "dies" is "is put into a graveyard from the battlefield" (700.4), so one subject "this creature or another …"
  l = l.replace(/^(when(?:ever)? )(this [a-z]+|~) dies or ((?:another|an?) [^,]+?) (?:is|are) put into (?:a|your|an opponent's) graveyard from the battlefield\b/, '$1$2 or $3 is put into a graveyard from the battlefield');
  // T326 day C (Boneyard Scourge): "whenever a Dragon you control dies while this card is in your graveyard": the "while" is the
  // trigger's condition (read/branch.js self_in_gy: cards.js makes it a graveyard trigger), not part of the head's subject
  l = l.replace(/^((?:when|whenever) [^,]+? dies) while this card is in your graveyard(?=,)/, '$1');
  // T326 (Moonshadow): "whenever one or more permanent cards are put into your graveyard from anywhere while this creature has a -1/-1
  // counter on it": the "while" is the trigger's condition (the data's, read/branch.js; cards.js checks it as the event happens)
  // twin (Padishah Emperor Shaddam IV): "whenever another nontoken creature dies while you're the monarch": the "while" is the
  // trigger's condition (the data's, read/branch.js monarch; checked as the event happens), not part of the head's subject
  l = l.replace(/^((?:when|whenever) [^,]+? (?:dies|die)) while (?:you're|you are) the monarch(?=,)/, '$1');
  l = l.replace(/^((?:when|whenever) [^,]+? (?:is|are) put into your graveyard from anywhere) while (?:this creature|~) has an? [+-]\d\/[+-]\d counter on it(?=,)/, '$1');
  // T326 day D (Mysterio, Master of Illusion): "Exile those tokens when Mysterio leaves the battlefield.": the head at the end
  for (const n of ['this [a-z]+', '~'].concat(names(def).filter(x => x.length > 3).map(esc))) l = l.replace(new RegExp('^(exile (?:those|the) tokens) (when ' + n + ' leaves the battlefield)\\.?$'), (m, a, b) => b.replace(/^when \S.*? leaves/, 'when ~ leaves') + ', ' + a + '.');
  // T326 (Stangg): "Exile that token when Stangg leaves the battlefield. Sacrifice Stangg when that token leaves the battlefield.": the
  // heads at the end; "that token" the one its enters trigger made (rd.srcToken below)
  for (const n of ['this [a-z]+', '~'].concat(names(def).filter(x => x.length > 3).map(esc))) {
    l = l.replace(new RegExp('^(exile that token) when ' + n + ' leaves the battlefield\\.?$'), 'when ~ leaves the battlefield, $1.');
    l = l.replace(new RegExp('^sacrifice ' + n + ' when that token leaves the battlefield\\.?$'), 'when that token leaves the battlefield, sacrifice ~.');
  }
  // e2 (Havengul Mystery): "When the creature put onto the battlefield with ~ leaves the battlefield": the one its own return put
  // there (effects.js reanimate marks it putWith; fits() asks it is this source's, from this time on the battlefield)
  { const lm = /^when(?:ever)? the creature put onto the battlefield with (.+?) leaves the battlefield\b/.exec(l); if (lm && (/^(?:~|this [a-z]+)$/.test(lm[1]) || names(def).includes(lm[1]) || lc(String((def && def.name) || '')).split(' // ').includes(lm[1]))) return { hear: ['ltb'], linked: true, n: 1, adj: {} }; }
  // T326 (Reyhan, Last of the Abzan): "whenever a creature you control dies or is put into the command zone": the dying, and the
  // leaving for the command zone that was no dying (a commander's 903.9a replacement from exile / hand / library: ltb evt.to
  // 'command', evt.died false; one from a graveyard is heard as it dies, Game#move)
  let orCommand = false;
  l = l.replace(/^(whenever a creature you control) dies or is put into the command zone(?=,)/, (m0, x) => { orCommand = true; return x + ' dies'; });
  // T326 (Diabolic Servitude): "When the creature put onto the battlefield with this enchantment dies": the same link, heard as it dies
  { const lm = /^when(?:ever)? the creature put onto the battlefield with (.+?) dies\b/.exec(l); if (lm && (/^(?:~|this [a-z]+)$/.test(lm[1]) || names(def).includes(lm[1]))) return { hear: ['dies'], linked: true, n: 1, adj: {} }; }
  const rd = { n: 1, adj: {} };
  if (orCommand) rd.orCommand = true;
  // "When you cycle this card and when this creature dies", "When this artifact enters and when you sacrifice it"
  // (T326 day C: "Whenever an opponent casts a spell during your turn and when this creature dies", Voice of Resurgence: the cast
  // half is read/trigger_cast_spell.js's record)
  // (T326, Kratos, Stoic Father: "Whenever you attack with one or more Gods and whenever a God dies": the attack half is its own record)
  { const km = /^whenever you attack with [a-z ]+? and (whenever (?:a|an|another) [a-z]+ dies(?:,.*)?)$/.exec(l); if (km) { rd.pair = 'attack'; l = km[1]; } }
  // trip3 (Bartered Cow): "When this creature dies and when you discard this card, …": the discard half is read/trigger_discard.js's record
  { const dm = /^(when this [a-z]+ dies) and when you discard (?:this card|~)(,.*)?$/.exec(l); if (dm) { rd.pair = 'discard'; l = dm[1] + (dm[2] || ''); } }
  { const pm = /^(when(?:ever)?) (?:you cycle (?:this card|~)|you cast (?:this spell|~)|this [a-z]+ enters|~ enters|an opponent casts a spell during your turn) and when(?:ever)? (.*)$/.exec(l); if (pm) { rd.pair = /cycle/.test(l.slice(0, 30)) ? 'cycle' : /an opponent casts/.test(l.slice(0, 30)) ? 'opp_cast' : /cast/.test(l.slice(0, 30)) ? 'cast' : 'etb'; l = pm[1] + ' ' + pm[2]; } }
  // the head ends at the first comma after its verb ("whenever another Goblin, Orc, or Army you control dies, …")
  let head; { const ps = l.split(/,\s/); let i = 0; head = ps[0]; while (!LEAVE_VERB.test(head) && i + 1 < ps.length) head += ', ' + ps[++i]; if (!LEAVE_VERB.test(head)) head = ps[0]; }
  // the reflexive "When you do" of "When this land enters, sacrifice it. When you do, …" (the data files it as a sacrifice)
  if (/^when you do$/.test(head)) { if (ev !== 'sacrifice') return { unread: head }; rd.self = true; rd.hear = ['sacrifice']; rd.who = 'you'; return rd; }
  // T326 day C (Jaws, Relentless Predator): "whenever a noncreature artifact is sacrificed or destroyed": a sacrifice (any player's), or
  // a destruction (Game#destroy: evt.destroyed on its leaving); one event each, never both (a sacrificed one is not destroyed)
  { const sd = /^whenever (an? [a-z -]+?) is sacrificed or destroyed$/.exec(head);
    if (sd) { rd.hear = ['sacrifice', 'ltb']; rd.sacOrDestroy = true; rd.who = 'any'; const r = readSubject(sd[1], rd); if (r.unread || rd.whose) return { unread: head }; return rd; } }
  // ---- sacrifice: "whenever you sacrifice a Clue", "whenever a player sacrifices a permanent", "when you sacrifice this Aura"
  let m = /^(when|whenever) (you|a player|an opponent|each player|one or more players) (?:create or )?sacrifices? (.+?)$/.exec(head);   // ("create or sacrifice a token": the create half is its own record)
  if (m) {
    rd.hear = ['sacrifice']; rd.who = m[2] === 'you' ? 'you' : m[2] === 'an opponent' ? 'opp' : 'any';
    let s = m[3], x;
    if ((x = /^(.+?) during (your|an opponent'?s) turn$/.exec(s))) { rd.during = x[2] === 'your' ? 'your_turn' : 'opp_turn'; s = x[1]; }
    // e3 (Foul Emissary): "when you sacrifice this creature while casting a spell with emerge": the emerge cost's sacrifice (live/driver.js
    // Game#sacrifice opts.emerge -> evt.emerge)
    if ((x = /^(.+?) while casting a spell with emerge$/.exec(s))) { rd.emerge = true; s = x[1]; }
    // T175: "whenever an opponent sacrifices a nontoken permanent or discards a permanent card" (Tergrid): the discard half is
    // heard as the 'discard' event (Game#_emit, rd.orDiscard: a permanent card that player discarded)
    if ((x = /^(.+?) or discards a permanent card$/.exec(s)) && rd.who !== 'any') { rd.orDiscard = 'permanent'; rd.hear = ['sacrifice', 'discard']; s = x[1]; }
    if (/^(?:this [a-z]+|~|it)$/.test(s)) { rd.self = true; return rd; }
    if ((x = /^(this [a-z]+|~) or (another .+)$/.exec(s))) { rd.orSelf = true; s = x[2]; }
    const r = readSubject(s, rd);
    if (r.unread) return { unread: head };
    if (rd.whose) return { unread: head };                // "sacrifice a creature an opponent controls": not a sacrifice wording we know
    return rd;
  }
  // ---- "whenever one or more noncreature permanents are returned to hand", "a permanent is returned to your hand"
  m = /^(when|whenever) (.+?) (?:is|are) returned to (your|its owner'?s|their owners?'?|a player'?s)? ?hands?( from the battlefield)?$/.exec(head);
  if (m) {
    rd.hear = ['ltb']; rd.toHand = true; if (m[3] === 'your') rd.owner = 'you';
    let subj = m[2]; const x = /^(this [a-z]+|~) or (another .+)$/.exec(subj);
    if (x) { rd.orSelf = true; subj = x[2]; }
    const r = readSubject(subj, rd);
    if (r.unread) return { unread: head.slice(0, 120) };
    if (!rd.whose) rd.whose = 'any';
    return rd;
  }
  // "whenever your commander is put into the command zone from anywhere" (Myth Unbound): the commander leaving for the command zone
  if (/^whenever your commander is put into the command zone(?: from anywhere)?$/.test(head)) { rd.hear = ['ltb', 'to_command']; rd.toCommand = true; rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return rd; }
  // T72: "whenever a spell or ability an opponent controls destroys a noncreature permanent you control" (Karmic Justice): a
  // permanent of yours destroyed while an opponent's spell or ability resolves (Game#destroy -> evt.destroyedBy); "that
  // opponent" in the effect is the destroyer (Game#_triggerCtx)
  m = /^whenever a spell or ability an opponent controls destroys (an? [a-z ]+?) you control$/.exec(head);
  if (m) {
    rd.hear = ['ltb']; rd.byOpp = true;
    const r = readSubject(m[1], rd);
    if (r.unread || (rd.whose && rd.whose !== 'you')) return { unread: head.slice(0, 120) };
    rd.whose = 'you';
    return rd;
  }
  m = VERB.exec(head);
  if (!m) return { unread: head.slice(0, 120) };
  let subj = m[1].replace(/^(when|whenever) /, ''); const verb = m[2]; let tail = m[5] || '';
  if (!/^(when|whenever) /.test(m[1])) return { unread: head.slice(0, 120) };
  // "this creature enters or dies", "this creature enters or leaves the battlefield", "phases out or leaves"
  { const x = /^(.+?) (enters(?: the battlefield)?|phases out|is turned face up|attacks|blocks|deals combat damage to a player|transforms into [a-z ,'-]+?) or$/.exec(subj);
    if (x) { rd.pair = x[2] === 'phases out' ? 'phase_out' : x[2] === 'is turned face up' ? 'turned_face_up' : /^attacks/.test(x[2]) ? 'attack' : /^blocks/.test(x[2]) ? 'block' : /^deals/.test(x[2]) ? 'deal_combat_damage' : /^transforms/.test(x[2]) ? 'transforms' : 'etb'; subj = x[1]; } }
  // trip3 (Merieke Ri Berit): "When ~ leaves the battlefield or becomes untapped, …": the untapped half is its own becomes_untapped
  // record (read/trigger_becomes_untapped.js); this record is the leaving
  if (/^ or becomes untapped$/.test(tail) && /^leaves? the battlefield$/.test(verb) && def && (def.triggers || []).some(r => r && r.a && r.a.trigger && r.a.trigger.event === 'becomes_untapped' && lc(r.a.text) === lc(text))) { rd.pair = 'becomes_untapped'; tail = ''; }
  // trip3 (The Pandorica): "When ~ becomes untapped or leaves the battlefield, …": the untapped half is its own becomes_untapped record
  { const x = /^(~|this [a-z]+) becomes untapped or$/.exec(subj);
    if (x && /^leaves? the battlefield$/.test(verb) && !tail.trim() && !rd.pair && def && (def.triggers || []).some(r => r && r.a && r.a.trigger && r.a.trigger.event === 'becomes_untapped' && lc(r.a.text) === lc(text))) { rd.pair = 'becomes_untapped'; subj = x[1]; } }
  // T326 batch E (Jerren, Corrupted Bishop): "Whenever ~ enters or another nontoken Human you control dies": the dies half is the
  // other subject's (the enters half is its own etb record)
  { const x = /^(?:~|this creature) enters(?: the battlefield)? or ((?:another|an?) [a-z ]+)$/.exec(subj); if (x && /^(dies|die)$/.test(verb) && !rd.pair) { rd.pair = 'etb'; subj = x[1]; } }   // (e2 Carth the Lion: "or a planeswalker you control dies")
  if (/^this creature enters(?: the battlefield)? or the creature it haunts$/.test(subj)) subj = 'the creature it haunts';   // its enters half is its own etb record
  if (/^the creature (?:it|this card) haunts$/.test(subj)) return /^(dies|die)$/.test(verb) && !tail.trim() && def && def.keywords && def.keywords.has && def.keywords.has('haunt') ? { haunt: true, hear: [] } : { unread: head };   // keyword:haunt (POOLA): Game#hauntDies queues it from exile, never heard here
  if (/^(?:that creature|that permanent|it)$/.test(subj) && /^ this turn$/.test(tail)) { rd.delayed = true; rd.hear = ['dies']; return rd; }
  // T183: "Create a … token. When that token leaves the battlefield, …" (Ugin, the Ineffable): a delayed trigger the ability that
  // made the token links to it (effects.js linkTokenLeave: the token's whenLeaves; Game#_emit 'ltb'), never fired from the card
  if (subj === 'that token' && /leave/.test(verb) && !tail.trim() && def && TOKEN_LEAVE_MADE(def)) { rd.delayed = 'token'; rd.hear = ['ltb']; return rd; }
  // T326 (Dance of Many: "When this enchantment enters, create a token that's a copy of target nontoken creature. … When the token leaves
  // the battlefield, sacrifice this enchantment."): a token this permanent made while on the battlefield now (Game#createToken madeBySrc)
  if (subj === 'that token' && /leave/.test(verb) && !tail.trim() && def && /^when [^.]+ enters, create [^.]+ token\. exile that token when /i.test(String(def.text || '').replace(new RegExp(esc(String(def.name || '~')), 'g'), '~'))) { rd.srcToken = true; rd.hear = ['ltb']; return rd; }   // T326 (Stangg)
  if (subj === 'the token' && /leave/.test(verb) && !tail.trim() && def && (def.abilities || []).some(x => x && x.trigger && x.trigger.event === 'etb' && (x.effects || []).some(y => y && (y.op === 'create_token' || y.op === 'copy_permanent')) && /\bcreate an? token\b/i.test(String(x.text || '')))) { rd.srcToken = true; rd.hear = ['ltb']; return rd; }
  // trip3 (Zenos yae Galvus): "When the chosen creature leaves the battlefield, …": the creature its enters trigger chose (read/choose.js
  // opp_keep_creature: obj.chosenPerm), that object only (400.7)
  if (subj === 'the chosen creature' && /leave/.test(verb) && !tail.trim() && def && /\bchoose a creature an opponent controls\b/i.test(String(def.text || ''))) { rd.chosenPerm = true; rd.hear = ['ltb']; return rd; }
  if (/^(dies|die)$/.test(verb)) rd.hear = ['dies'];
  else if (/leave/.test(verb)) rd.hear = ['ltb'];
  else {
    const where = m[3] || 'a', from = m[4] || null;
    if (/^your$/.test(where)) rd.owner = 'you';
    else if (/opponent/.test(where)) rd.owner = 'opp';
    else if (/owner/.test(where)) {}
    if (from === 'the battlefield' || from === 'play') { rd.hear = ['dies']; rd.from = 'battlefield'; }
    else if (!from) { rd.hear = ev === 'put_into_graveyard' && !/^enchanted /.test(subj) ? ['to_graveyard', 'dies'] : ['dies']; rd.from = ev === 'put_into_graveyard' && !/^enchanted /.test(subj) ? 'anywhere' : 'battlefield'; }
    else { rd.hear = ['to_graveyard', 'dies']; rd.from = from === 'anywhere' ? 'anywhere' : from === 'your library' || from === 'a library' ? 'library' : from === 'your hand' ? 'hand' : 'not_battlefield'; }
  }
  // ---- the tail
  for (let guard = 0; tail.trim() && guard < 6; guard++) {
    let x;
    if ((x = /^ or (?:is|are) put into exile(?: from the battlefield)?/.exec(tail))) rd.orExile = true;
    else if ((x = /^ during combat\b/.exec(tail))) rd.during = 'combat';
    // T179: "When ~ dies or is put into exile while its power is 4 or greater" (Syr Vondam): the data's condition (read/branch.js
    // lk_power, the object as it last existed) is checked by Game; read() requires that condition
    else if ((x = /^ while its power is \w+ or (?:greater|less)\b/.exec(tail))) rd.whilePower = true;
    else if ((x = /^ during your turn\b/.exec(tail))) rd.during = 'your_turn';
    else if ((x = /^ during an opponent'?s turn\b/.exec(tail))) rd.during = 'opp_turn';
    else if ((x = /^ without dying\b/.exec(tail)) && rd.hear[0] === 'ltb') rd.withoutDying = true;
    else if ((x = /^ or enters\b/.exec(tail))) rd.pair = 'etb';
    // "Whenever Millicent or another nontoken Spirit you control dies or deals combat damage to a player" (Millicent, Restless
    // Revenant): the damage half is its own record (deal_combat_damage), not read here
    else if ((x = /^ or deals combat damage to a player$/.exec(tail))) rd.pair = 'deal_combat_damage';
    // "whenever a creature dies this turn" (Massacre Girl, Gnawing Crescendo): armed by the ability or spell before it for the
    // rest of the turn (Game#armLater; g.untilEotWhen), never from the card's own scan
    else if ((x = /^ this turn$/.exec(tail))) rd.later = 'turn';
    else break;
    tail = tail.slice(x[0].length);
  }
  if (tail.trim()) return { unread: head.slice(0, 120) };
  const r = readSubject(subj, rd);
  if (rd.dealtWay && rd.later !== 'turn') return { unread: head.slice(0, 120) };   // ("dealt damage this way": only as a delayed trigger of the spell)
  if (r.unread) return { unread: head.slice(0, 120) };
  if (!rd.whose) rd.whose = 'any';
  return rd;
}

/** The data's trigger condition only restates part of the head read here. */
function condRestated(rd, cond) {
  const c = lc(cond && cond.text).trim().replace(/[.,]$/, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only)\b/.test(c)) return false;
  if (/^without dying$/.test(c)) return !!rd.withoutDying;
  if (/^while casting a spell with emerge$/.test(c)) return !!rd.emerge;   // e3 (Foul Emissary)
  if (/^during (?:combat|your turn|an opponent'?s turn)$/.test(c)) return !!rd.during;
  if (/^(?:this turn|from the battlefield|from anywhere|or is put into exile(?: from the battlefield)?)$/.test(c)) return true;
  return false;
}

const KEY = 'rdLeave';
/** Read one trigger record (cached on the trigger, keyed by its text). `ev` is the record's event. */
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '') + '\u0001' + tr.event;
  if (tr[KEY] && tr[KEY].key === key) return tr[KEY];
  let rd = rec.keyword ? { kw: String(rec.keyword), n: 1, adj: {} } : readHead(rec.a.text, def, tr.event);
  if (!rd.unread && !rd.kw && !rd.delayed) {
    rd.condRead = condRestated(rd, tr.condition);
    // the data copies a piece of the head into the condition ("is put into a graveyard from the battlefield", "without dying")
    { const c = lc(tr.condition && tr.condition.text).trim().replace(/[.,]$/, ''); if (c && !rd.condRead && !/^(?:if|unless|as long as|only|while)\b/.test(c) && lc(String(rec.a.text || '').split(/,\s/)[0]).includes(c)) rd.condRead = true; }
  }
  if (rd.whilePower && !/^while its power is \w+ or (?:greater|less)\.?$/i.test(String((tr.condition && tr.condition.text) || '').trim())) rd = { unread: 'while its power: no condition in the data' };
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, KEY, { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
const EVENTS = new Set(['dies', 'ltb', 'put_into_graveyard', 'sacrifice']);
/** cards.js castOptions: read every leaving trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event)) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- last known information
/** Game#move, as a permanent leaves the battlefield: what it was (603.10a). Good while it stays where it went (moves). */
function snapshot(g, o, F) {
  let ch = null; try { ch = g.chars(o); } catch (_) { ch = null; }
  const d = o.def;
  let subs = []; try { subs = F.subsOf(g, o).slice(); } catch (_) { subs = (d.subLc || []).slice(); }
  return {
    moves: o.moves, g, def: d, creature: !!g.isCreature(o), land: !!(d.isLand || (g.isLandObj && g.isLandObj(o))), types: new Set(d.types), subs,
    sup: new Set(d.supertypes || []), token: !!o.isToken, colours: (ch && ch.colors) || d.colors || [], kws: new Set((ch && ch.keywords) || []),
    power: ch ? ch.power : d.basePower, toughness: ch ? ch.toughness : d.baseToughness, counters: Object.assign({}, o.counters || {}),
    faceDown: !!o.faceDown, commander: !!o.isCommander, attacking: !!o.attacking, blocking: !!o.blocking, tapped: !!o.tapped, mv: d.mv || 0,
    blockedAtts: o.blocking ? (g.table ? g.table.games : [g]).flatMap(h => (h.combat && h.combat.blockPairs) || []).filter(p => p.b === o).map(p => p.att) : null,   // (c5c34c Baneclaw Marauder)
    goaded: (() => { try { return !!(F.isGoaded && F.isGoaded(g, o)); } catch (_) { return false; } })(),
    hurtKey: o.hurtKey, hurtBy: o.hurtBy ? o.hurtBy.slice() : null,
    ...(() => { const on = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(x => x.attachedTo === o).map(x => [h, x]));
      return { equipped: on.some(([, x]) => x.def.isEquipment), enchanted: on.some(([, x]) => x.def.isAura), ownAura: on.some(([h, x]) => x.def.isAura && h === (o.home || g)),
        auraCtl: on.filter(([, x]) => x.def.isAura).map(([h]) => h), equips: on.filter(([, x]) => x.def.isEquipment).map(([, x]) => x), auras: on.filter(([, x]) => x.def.isAura).map(([, x]) => x) }; })(),   // T6: each Aura's controller (Hateful Eidolon); e2: the Equipment on it (Cass, Hand of Vengeance)
  };
}
/** What the object was: its battlefield last known information, or (a card that never was there) the card itself. */
function viewOf(g, o, F) {
  if (o.lki && o.lki.moves === o.moves) return o.lki;
  const d = o.def;
  let subs = []; try { subs = F.subsOf(g, o); } catch (_) { subs = d.subLc || []; }
  return { moves: o.moves, def: d, creature: !!d.isCreature, land: !!d.isLand, types: new Set(d.types), subs, sup: new Set(d.supertypes || []), token: !!o.isToken,
    colours: d.colors || [], kws: new Set(), power: d.basePower, toughness: d.baseToughness, counters: {}, faceDown: false, commander: !!o.isCommander, mv: d.mv || 0 };
}
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent', 'kindred', 'tribal', 'instant', 'sorcery']);
// T39: every qualifier lkiFits tests (keep in step with it)
const LKI_ADJ = new Set(['blockingSelf', 'greatestPow', 'token', 'card', 'legendary', 'snow', 'basic', 'historic', 'outlaw', 'commander', 'named', 'untapped', 'tapped', 'colours', 'notColours', 'colourless', 'multicolour', 'notTypes', 'notSubs', 'kws', 'notKws', 'mv', 'power', 'toughness', 'pt', 'tGtP', 'pEqT', 'powOrTough', 'basePT', 'basePower', 'counter', 'attacking', 'blocking', 'goaded', 'inCombat', 'state', 'dealtBy', 'faceDown', 'chosenType']);
// T253: a head of two alternatives joined by "or", each with its own controller and qualifiers (603.2: it triggers when either
// happens): "an attacking creature you control or a blocking creature an opponent controls dies" (one verb, two subjects) and
// "a creature dies or a creature card is put into a graveyard from a library" (two clauses). Each half is read as a head of its
// own (readHead1); rd.anyOf holds both and fits() asks either. Only when the whole head does not read, and only halves that read
// plainly (no batch count, keyword, pair, delayed or armed form), so nothing that reads today changes.
function readHead(text, def, ev) {
  // T326 (Sacred Ground): "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the
  // battlefield": the plain head, heard only while an opponent's spell or ability resolves (Game#_emit evt.causedBy; rd.causedByOpp)
  { const cm = /^whenever a spell or ability an opponent controls causes (an? [a-z ]+?) to be put into your graveyard from the battlefield(?=,)/.exec(lc(String(text || '').trim()));
    if (cm) { const r0 = readHead1('Whenever ' + cm[1] + ' is put into your graveyard from the battlefield' + String(text).trim().slice(cm[0].length), def, ev); if (!r0.unread) { r0.causedByOpp = true; return r0; } } }
  const r = readHead1(text, def, ev);
  if (!r.unread) return r;
  const alt = readOr(text, def, ev);
  return alt || r;
}
function readOr(text, def, ev) {
  let t = String(text || '').replace(/\s*\([^)]*\)?/g, '').trim();
  { const ls = t.split('\n'); t = ls.find(x => /\bwhen(?:ever)?\b/i.test(x)) || ls[0]; }
  let l = lc(t).replace(/\band\/or\b/g, 'or').trim().replace(/^[^—]{1,60}—\s*(?=when)/, '');
  for (const n of names(def)) l = l.replace(new RegExp('^(when(?:ever)? )' + esc(n) + '(?![a-z])', 'g'), '$1~');
  const hm = /^(when(?:ever)?) (.+?)(?:, (?!or )(.*))?$/.exec(l);   // the head ends at the first comma not followed by "or"
  if (!hm) return null;
  const pre = hm[1], head = hm[2].replace(/,$/, ''), rest = hm[3] ? ', ' + hm[3] : '.';
  const plain = x => !x.unread && !x.kw && !x.delayed && !x.later && !x.pair && !x.orExile && !x.haunt && x.n === 1 && !x.anyOf && Array.isArray(x.hear);
  const one = h => { const x = readHead1(pre + ' ' + h + rest, def, ev); return plain(x) ? x : null; };
  const ors = [...head.matchAll(/,? or /g)];
  if (ors.length !== 1) return null;                                // two alternatives only
  const i = ors[0].index, left = head.slice(0, i), right = head.slice(i + ors[0][0].length);
  let a = null, b = null;
  if (LEAVE_VERB.test(left)) { a = one(left); b = one(right); }      // two clauses, each with its verb
  else {
    // one verb after the second subject: it serves both
    const vm = VERB.exec(pre + ' ' + right); if (!vm) return null;
    const verbTail = (pre + ' ' + right).slice(vm[1].length);
    if (/^\s*(?:this [a-z]+|~|it)$/.test(left.trim())) return null;  // "this creature or another …": readHead1's own orSelf form
    a = one(left + verbTail); b = one(right);
  }
  if (!a || !b) return null;
  const hear = [...new Set(a.hear.concat(b.hear))];
  return { n: 1, adj: {}, whose: 'any', hear, anyOf: [a, b] };
}

function cmp(v, c) { return c.op === '>=' ? v >= c.n : c.op === '<=' ? v <= c.n : c.op === '>' ? v > c.n : c.op === '<' ? v < c.n : v === c.n; }
function lkiFits(v, a, alts, src, g) {
  const isType = t => (t === 'permanent' ? !v.types.has('instant') && !v.types.has('sorcery') : t === 'creature' ? v.creature : t === 'land' ? v.land : v.types.has(t));
  const isSub = s => v.subs.includes(s);
  const isEither = w => (CARD_TYPES.has(w) ? isType(w) : isSub(w));
  if (alts && alts.length && !alts.some(x => isEither(x.noun) && x.all.every(isEither) && (!x.adj || lkiFits(v, x.adj, null, src, g)))) return false;
  if (a.token != null && v.token !== a.token) return false;
  if (a.card && v.token) return false;
  if (a.legendary != null && v.sup.has('legendary') !== a.legendary) return false;
  if (a.snow && !v.sup.has('snow')) return false;
  if (a.basic != null && v.sup.has('basic') !== a.basic) return false;
  if (a.historic && !(v.sup.has('legendary') || v.types.has('artifact') || v.subs.includes('saga'))) return false;
  if (a.outlaw && !['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'].some(isSub)) return false;
  if (a.faceDown && !v.faceDown) return false;
  if (a.commander && !v.commander) return false;
  if (a.named && lc(v.def.name) !== a.named && lc(v.def.name).split(',')[0] !== a.named) return false;
  if (a.untapped && v.tapped) return false;
  if (a.tapped && !v.tapped) return false;
  if (a.colours && !a.colours.some(c => v.colours.includes(c))) return false;
  if (a.notColours && a.notColours.some(c => v.colours.includes(c))) return false;
  if (a.colourless && v.colours.length) return false;
  if (a.multicolour && v.colours.length < 2) return false;
  if (a.notTypes && a.notTypes.some(isType)) return false;
  if (a.notSubs && a.notSubs.some(isSub)) return false;
  if (a.kws && !a.kws.some(k => v.kws.has(k))) return false;
  if (a.notKws && a.notKws.some(k => v.kws.has(k))) return false;
  if (a.mv && !cmp(v.mv, a.mv)) return false;
  if (a.power && !cmp(v.power || 0, a.power)) return false;
  if (a.toughness && !cmp(v.toughness || 0, a.toughness)) return false;
  if (a.pt && !(v.power === a.pt[0] && v.toughness === a.pt[1])) return false;
  if (a.tGtP && !(v.toughness > v.power)) return false;
  // T39: qualifiers read/trigger_etb.js readFilter gives that this check once ignored (LKI_ADJ below makes any other loud)
  if (a.pEqT && v.power !== v.toughness) return false;
  if (a.powOrTough && !(cmp(v.power || 0, a.powOrTough) || cmp(v.toughness || 0, a.powOrTough))) return false;
  if (a.basePT && !(v.def && v.def.basePower === a.basePT[0] && v.def.baseToughness === a.basePT[1])) return false;
  if (a.basePower != null && !(v.def && v.def.basePower === a.basePower)) return false;
  if (a.counter && !(a.counter === 'any' ? Object.values(v.counters || {}).some(n => n > 0) : (v.counters || {})[a.counter] > 0)) return false;
  if (a.attacking && !v.attacking) return false;
  if (a.state === 'equipped' && !v.equipped) return false;
  if (a.state === 'enchanted' && !v.enchanted) return false;
  if (a.state === 'modified' && !(v.equipped || v.ownAura || Object.values(v.counters || {}).some(n => n > 0))) return false;
  if (a.blocking && !v.blocking) return false;
  if (a.blockingSelf && !(src && (v.blockedAtts || []).includes(src))) return false;   // c5c34c (Baneclaw Marauder)
  if (a.goaded && !v.goaded) return false;
  if (a.inCombat && !(v.attacking || v.blocking)) return false;
  if (a.dealtBy && typeof a.dealtBy === 'object') {   // e2 (a string's .sub is String.prototype.sub): a source of that subtype you controlled as it dealt the damage (hurtBy keeps it)
    const now = g.table ? g.table.turnId() : g.turnKey;
    if (v.hurtKey !== now || !(v.hurtBy || []).some(h => h.src && (h.src.home || g) === g && (h.src.def.subLc || []).includes(a.dealtBy.sub))) return false;
  } else if (a.dealtBy) {
    const by = a.dealtBy === 'equipped' ? src && (src.attachedTo || src.lastHost) : src;
    const now = g.table ? g.table.turnId() : g.turnKey;
    if (!by || v.hurtKey !== now || !(v.hurtBy || []).some(h => h.src === by && h.entry === (by.bfEntries || 0))) return false;
  }
  if (a.chosenType && !(src && src.chosenType && isSub(lc(src.chosenType)))) return false;
  return true;
}

/**
 * Game#_emit: does this event (evt.obj left / was sacrificed / was put into a graveyard; evt.controller 'you' = it was g's own)
 * set off this trigger of src? The batch rules ("one or more", "two or more") are applied by the caller.
 */
/** e2 (Havengul Mystery): does this permanent have a "when the creature put onto the battlefield with ~ leaves" trigger? */
function linkedPut(def) { return (def && def.triggers || []).some(r => r && r.a && r.a.trigger && !r.keyword && (read(r, def).linked || (r.a.trigger.event === 'becomes_untapped' && (r.a.effects || []).some(x => x && x.op === 'exile' && /^that creature \(put onto the battlefield with this ability\)$/i.test(String((x.target && x.target.object && x.target.object.text) || '')))))); }   // (T326 Coffin Queen)
function fits(g, rd, evt, src, F, event) {
  const o = evt.obj; if (!o) return false;
  if (rd.anyOf) return rd.anyOf.some(x => fits(g, x, evt, src, F, event));   // T253: either alternative (readOr)
  if (rd.linked) return (!rd.hear || rd.hear.includes(event)) && !!o.putWith && o.putWith.src === src && o.putWith.entry === ((src && src.bfEntries) || 0);   // e2 (Havengul Mystery)
  if (rd.orCommand && event === 'ltb') { if (evt.to !== 'command' || evt.died) return false; return fits(g, Object.assign({}, rd, { orCommand: false, hear: ['ltb'] }), evt, src, F, event); }   // T326 (Reyhan)
  if (!rd.hear || !rd.hear.includes(event)) return false;
  if (rd.chosenPerm) { const cp = src && src.chosenPerm; return !!cp && cp.o === o && (o.moves || 0) <= cp.moves + 1; }   // trip3 (Zenos)
  if (rd.srcToken) return !!o.isToken && !!src && o.madeBySrc === src && o.madeBySrcMoves === (src.moves || 0);   // T326 (Dance of Many)
  // put into a graveyard: a token reaches it from the battlefield (704.5d) and is heard as 'dies'; a card as 'to_graveyard'
  if (rd.from && rd.from !== 'battlefield' && event === 'dies' && !o.isToken) return false;
  if (rd.from === 'library' || rd.from === 'hand') { if (evt.from !== (rd.from === 'library' ? 'library' : 'hand')) return false; }
  if (rd.from === 'not_battlefield' && (evt.from === 'battlefield' || event === 'dies')) return false;
  const mine = evt.controller !== 'opp';
  if (event === 'to_command') return mine && !!o.isCommander;   // a card in the command zone now, not a permanent: your commander is all this form asks
  const G = mine ? g : ((evt.opp && evt.opp.game) || g);
  if (rd.who) { if (rd.who === 'you' && !mine) return false; if (rd.who === 'opp' && mine) return false; }
  if (rd.withoutDying && evt.to === 'graveyard') return false;
  if (rd.sacOrDestroy && event === 'ltb' && !evt.destroyed) return false;   // T326 day C: the leaving heard is a destruction only
  if (rd.byOpp && !(mine && evt.destroyedBy && evt.destroyedBy !== g)) return false;   // T72: destroyed by an opponent's spell or ability
  if (rd.causedByOpp && !(evt.causedBy && evt.causedBy !== g && evt.causedBy !== (o.home || g))) return false;   // T326 (Sacred Ground): an opponent's spell or ability resolving
  if (rd.toHand && evt.to !== 'hand') return false;
  if (event === 'to_command' ? !rd.toCommand : (rd.toCommand && evt.to !== 'command')) return false;   // to_command (a commander moved from the graveyard / exile) only for this form
  if (rd.self || (rd.orSelf && o === src)) {
    if (o !== src || !mine) return false;
  } else if (rd.attached) {
    if (!(src.attachedTo === o || (src.lastHost === o && src.lastHostEntry === (o.bfEntries || 0)))) return false;
    if (!lkiFits(viewOf(G, o, F), rd.adj || {}, rd.alts, src, g)) return false;
  } else {
    if (rd.other && o === src) return false;
    if (rd.whose === 'you' && !mine) return false;
    if (rd.whose === 'opp' && mine) return false;
    if (rd.whose === 'enchanted_player' && !(src.enchantsPlayer && G === src.enchantsPlayer)) return false;
    if (rd.owner) {
      // whose graveyard it went to / who owns it
      const owner = o.ownerCard ? o.ownerCard.h : (g.table ? g.table.games.find(h => h.you.graveyard.includes(o) || h.you.exile.includes(o) || h.you.hand.includes(o) || h.you.library.includes(o) || h.you.command.includes(o)) : g) || G;
      if (rd.owner === 'you' && owner !== g) return false;
      if (rd.owner === 'opp' && owner === g) return false;
      if (rd.owner === 'not_you' && owner === g) return false;
    }
    if (!lkiFits(viewOf(G, o, F), rd.adj || {}, rd.alts, src, g)) return false;
    if (rd.adj && rd.adj.greatestPow) { const v = viewOf(G, o, F); if (G.bf.some(x => x !== o && !x.phasedOut && G.isCreature(x) && (G.chars(x).power || 0) > (v.power || 0))) return false; }
  }
  if (rd.emerge && !(evt && evt.emerge)) return false;   // e3 (Foul Emissary)
  if (rd.during) {
    const T = g.table, ag = T ? T.active : g, inCombat = !!(ag && ag.phase === 'combat' && ag.combat);
    if (rd.during === 'combat' && !inCombat) return false;
    if (rd.during === 'your_turn' && T && T.active !== g) return false;
    if (rd.during === 'opp_turn' && (!T || T.active === g)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------- statics
// Teysa Karlov, Drivnod: "If a creature dying causes a triggered ability of a permanent you control to trigger, that ability
// triggers an additional time." (rules.js -> r.triggerExtra; Game#_emit on a dies event)
const DYING_RE = /if an? ((?:(?!dying|\bif\b)[a-z ,'-])+?) dying causes a triggered ability of (?:a permanent you control|this creature or another creature you control|a permanent) to trigger, that ability triggers an additional time/;
function dyingExtraOf(ct) {
  const m = DYING_RE.exec(lc(ct));
  if (!m) return null;
  const f = TE.readFilter(m[1]);
  if (f.unread) return null;
  return { kind: 'trigger_extra', dying: true, types: f.alts.map(x => x.noun), f: { alts: f.alts, adj: f.adj }, whose: f.whose || 'any' };
}
function dyingFits(g, x, o, mine, F) {
  if (x.whose === 'you' && !mine) return false;
  if (x.whose === 'opp' && mine) return false;
  return lkiFits(viewOf(g, o, F), x.f.adj || {}, x.f.alts, null, g);
}

module.exports = { linkedPut, read, parse, fits, snapshot, viewOf, lkiFits, readHead, condRestated, dyingExtraOf, dyingFits, DYING_RE, EVENTS };
