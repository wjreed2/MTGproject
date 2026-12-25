'use strict';
// P31c trigger:lifegain / lifeloss. Every wording decision about WHEN a life trigger fires ("whenever you gain life",
// "whenever an opponent loses life during your turn", "whenever you gain life for the first time each turn", "whenever you
// lose life for the first time during each of your turns", "whenever you pay life", "whenever you gain or lose life during
// your turn") is read here, once, into fields on the trigger (rec.a.trigger.rdLife); Game#_emit decides from those fields
// only (fits()). The events: Game#gainLife / #loseLife emit lifegain / lifeloss on the player whose life changed, once per
// life-gain or life-loss event (119.9, 119.10: "whenever you gain life" triggers once per event, the amount passed on as
// evt.amount), with evt.nth = which such event of that player's this turn and evt.paid for life paid (119.4); other seats
// hear it forwarded as an opponent's.
//
//   rd = {
//     hear      ['lifegain'] | ['lifeloss'] | both ("gain or lose life")
//     whose     'you' | 'opp' | 'any'
//     first     'turn' (the first time each turn) | 'own_turn' (the first time during each of the player's own turns)
//     during    'your_turn' (the trigger's controller's) | 'their_turn' (the player's whose life changed)
//     paid      "whenever you pay life": life paid only
//     exact     "each lose exactly N life": only a player's loss of exactly N in the event
//     byOwn     "a spell or ability you control causes you to lose …": a loss your own effect made (evt.by), not damage or a payment
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const lc = s => String(s || '').toLowerCase();
const EVENTS = new Set(['lifegain', 'lifeloss']);

function headOf(text) {
  for (const l0 of String(text || '').split('\n')) {
    const l = lc(l0).trim().replace(/^(?:[^—|]*[—|]\s*)/, (m) => (/\bwhen(?:ever)?\b/.test(m) ? m : ''));
    const m = /\bwhen(?:ever)? ([^,.]*?\b(?:gains?|loses?|pays?|gain or lose) (?:life|(?:exactly )?\d+ life)[^,.]*)/.exec(l);
    if (m) return m[1].replace(/^[^,.]*? enters and (?:whenever|when) /, '').trim();
  }
  return null;
}
function readHead(text) {
  let h = headOf(text);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  // Sahir, Visitor in Darkness: "… deals exactly 1 damage to you and whenever a spell or ability you control causes you to lose exactly 1
  // life": the loss half (the damage half is the data's damage record); a loss from damage is that half's, never this one's
  { const dm = /^.+? deals? (?:exactly \d+ )?damage .+? and whenever (a spell or ability you control causes you to lose exactly (\d+) life)$/.exec(h);
    if (dm) { const r0 = { whose: 'you', hear: ['lifeloss'], exact: +dm[2], byOwn: true }; Object.defineProperty(r0, 'head', { value: dm[1], enumerable: false, configurable: true }); return r0; } }
  // T66: "one or more opponents / players lose life": once per life-loss event however many lost (603.2c; Game#lifeBatch)
  // T209: "one or more opponents each lose exactly 1 life" (Ob Nixilis, Captive Kingpin): once per event in which at least one
  // of them lost exactly that much (evt.amount is per player; the batch rule keeps it to one trigger)
  const mx = /^one or more (opponents|players) each (lose|gain) exactly (\d+) life(.*)$/.exec(h);
  const mb = mx ? [h, mx[1], mx[2], mx[4]] : /^one or more (opponents|players) (lose|gain) life(.*)$/.exec(h);
  // T99: "an opponent who controls an artifact named Wedding Ring gains life" (read/trigger_draw.js ctlNamedFits)
  const hn = !mb && /^an opponent who controls an? (artifact|creature|enchantment|land|permanent) named ([a-z0-9][a-z0-9 ,'-]*?) ((?:gains?|loses?) life.*)$/.exec(h);
  // e2 (Firesong and Sunspeaker): "a white instant or sorcery spell causes you to gain life": the gain's source is such a spell
  // (evt.src, Game#gainLife: the resolving spell, or the lifelink source)
  { const sm = /^an? (white|blue|black|red|green) (instant|sorcery|instant or sorcery) spell causes you to gain life$/.exec(h);
    if (sm) { const r0 = { whose: 'you', hear: ['lifegain'], bySpell: { colors: [{ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[sm[1]]], types: sm[2].split(' or ') } };
      Object.defineProperty(r0, 'head', { value: h, enumerable: false, configurable: true }); return r0; } }
  const m = mb ? [h, mb[1] === 'players' ? 'a player' : 'an opponent', mb[2], mb[3]] : hn ? [h, 'an opponent'].concat(/^(gains?|loses?) life(.*)$/.exec(hn[3]).slice(1)) : /^(you|an opponent|a player) (gains?|loses?|pays?|gain or lose) life(.*)$/.exec(h);
  if (!m) return { unread: h };
  const rd = { whose: m[1] === 'you' ? 'you' : m[1] === 'a player' ? 'any' : 'opp' };
  if (hn) rd.ctlNamed = { type: hn[1], name: hn[2].trim() };
  if (mb) rd.batch = true;
  if (mx) rd.exact = +mx[3];
  rd.hear = /gain or lose/.test(m[2]) ? ['lifegain', 'lifeloss'] : /gain/.test(m[2]) ? ['lifegain'] : ['lifeloss'];
  if (/pay/.test(m[2])) rd.paid = true;
  let r = m[3].trim();
  if (/^for the first time each turn\b/.test(r)) { rd.first = 'turn'; r = r.replace(/^for the first time each turn\s*/, ''); }
  else if (/^for the first time during each of (?:your|their) turns\b/.test(r)) { rd.first = 'own_turn'; rd.during = 'their_turn'; r = r.replace(/^for the first time during each of (?:your|their) turns\s*/, ''); }
  if (r === 'during your turn') { rd.during = 'your_turn'; r = ''; }
  else if (r === 'during their turn') { rd.during = 'their_turn'; r = ''; }
  if (r) return { unread: h };
  Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
  return rd;
}
function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return true;
  // each part restates the head, or is a Class level (rec.minLevel: Game#active gates the level's abilities)
  return c.split(/;\s*/).every(p => /^(?:level \d+|class is level \d+(?: or higher)?)$/.test(p) || (!/^(?:if|as long as|unless|only|while)\b/.test(p) && lc(head).includes(p)));
}
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdLife && tr.rdLife.key === key) return tr.rdLife;
  // the "Start your engines!" keyword line (the speed mechanic; game.js keeps its own)
  if (/^start your engines!?$/i.test(String(rec.a.text || '').trim())) { const k = { keyword: true }; Object.defineProperty(k, 'key', { value: key }); Object.defineProperty(tr, 'rdLife', { value: k, enumerable: false, configurable: true, writable: true }); return k; }
  const rd = readHead(rec.a.text);
  // "gain or lose life": one record hears both, unless the data also files the other half as a record of its own (Wax-Wane Witness)
  if (rd.hear && rd.hear.length === 2 && ((def && def.triggers) || []).some(r => r.a && r.a !== rec.a && r.a.text === rec.a.text && EVENTS.has(r.a.trigger && r.a.trigger.event))) rd.hear = [tr.event];
  const c = tr.condition && tr.condition.text;
  // an intervening "if" (603.4) stays the trigger's condition (checked on trigger and on resolution), when it is read
  if (!rd.unread && c && /^if\b/.test(lc(c).trim()) && !require('./branch').isRead(tr.condition)) rd.unread = 'condition: ' + lc(c);
  else if (!rd.unread && c && !/^if\b/.test(lc(c).trim())) { if (condRestated(tr, rd.head)) rd.condRead = true; else rd.unread = 'condition: ' + lc(c); }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdLife', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && EVENTS.has(rec.a.trigger.event) && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
/** G: the trigger's controller; evt.controller 'you' = G's life changed, 'opp' = evt.opp.game's. */
function fits(G, rd, evt, src, F, event) {
  if (!rd.hear.includes(event)) return false;
  const mine = evt.controller !== 'opp', who = mine ? G : (evt.opp && evt.opp.game) || null;
  if (rd.whose === 'you' && !mine) return false;
  if (rd.whose === 'opp' && mine) return false;
  if (rd.paid && !evt.paid) return false;
  if (rd.byOwn && (evt.paid || evt.byDamage || evt.by !== G)) return false;   // (Sahir: your spell's or ability's loss, not damage, not a payment)
  if (rd.exact != null && evt.amount !== rd.exact) return false;   // T209
  if (rd.ctlNamed && !require('./trigger_draw').ctlNamedFits(who, rd.ctlNamed, src)) return false;   // T99
  const A = G.table ? G.table.active : G;
  if (rd.during === 'your_turn' && A !== G) return false;
  if (rd.during === 'their_turn' && A !== who) return false;
  if (rd.first && evt.nth !== 1) return false;
  if (rd.bySpell) { const o = evt.src, d = o && o.def; if (!d || !(o.zone === 'stack' || o.castFrom || d.types.has('instant') || d.types.has('sorcery'))) return false;
    if (!rd.bySpell.types.some(t => d.types.has(t)) || !rd.bySpell.colors.every(c => (d.colors || []).includes(c))) return false; }
  return true;
}

module.exports = { read, parse, fits, readHead, EVENTS };
