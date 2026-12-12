'use strict';
// P31 trigger:landfall. Every wording decision about WHEN a land-entering trigger fires ("whenever a land you control
// enters", "whenever an opponent plays a land", "whenever a Forest you control enters", "whenever this land or another land
// you control enters") is read here, once, into fields on the trigger (rec.a.trigger.rdLand); Game#_emit decides from those
// fields only (fits()). The event: Game#move emits landfall for each land that enters (evt.played when it was played,
// 305.1 / Game#playLand).
//
//   rd = {
//     whose     whose land: 'you' | 'opp' | 'any' | 'enchanted' (enchanted player controls)
//     notPlayed "without being played": only a land put onto the battlefield; some: "one or more" (once per group entering together)
//     played    "plays a land" / "you play a card" (a land is played): only a land played, not one put onto the battlefield
//     subs      land subtypes, any of: ['forest'] ("a Forest you control"); a subtype noun alone means a land of that type
//     basic     true "a basic land" / false "a nonbasic land"
//     other     "another land" / "this land or another land": not the source itself ('another') or the source too ('orSelf')
//     tapped    "enters tapped"
//     from      'exile' | 'graveyard' | 'not_hand': where it entered from (obj.enteredFrom)
//     during    'your_turn'
//     pair      the other half of a "whenever you cast … or a land you control enters" head (that half is another trigger)
//     condRead  the data's trigger condition only restates the head
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
const SUBS = new Set(require('../subtypes.json'));
const lc = s => String(s || '').toLowerCase();
const sing = w => { for (const c of [w, w.replace(/s$/, '')]) if (c === 'land' || SUBS.has(c)) return c; return null; };

/** The head: the words between when/whenever and the first comma, without an ability word ("Landfall — "). */
function headOf(text) {
  const l = String(text || '').split('\n').find(x => /\b(?:whenever|when)\b/i.test(x)) || '';
  const m = /^(?:[^—|]*[—|]\s*)*(?:whenever|when)\s+([^,]+)/i.exec(l.trim());
  return m ? lc(m[1]).trim() : null;
}

function readPiece(p) {
  const rd = {};
  let m;
  p = p.replace(/\s+/g, ' ').trim();
  // "you play a land" / "an opponent plays a (nonbasic) land" / "a player plays a land" / "you play a card" / "you play another land" / "you play an Island"
  if ((m = /^(you|an opponent|a player) plays? (a|an|another) (basic |nonbasic )?([a-z]+)(?: card)?$/.exec(p))) {
    rd.whose = m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opp' : 'any';
    rd.played = true;
    if (m[2] === 'another') rd.other = 'another';
    if (m[3]) rd.basic = m[3] === 'basic ';
    if (m[4] === 'card') return rd;                               // "you play a card": a card played is a land (305.1)
    const s = sing(m[4]); if (!s) return null;
    if (s !== 'land') rd.subs = [s];
    return rd;
  }
  // "a player puts a Forest onto the battlefield"
  if ((m = /^a player puts (a|an) ([a-z]+) onto the battlefield$/.exec(p))) {
    const s = sing(m[2]); if (!s) return null;
    rd.whose = 'any'; if (s !== 'land') rd.subs = [s]; return rd;
  }
  // Deep Gnome Terramancer: "one or more lands enter under an opponent's control without being played" (once per group entering together)
  if (/^one or more lands enter(?: the battlefield)? under an opponent's control without being played$/.test(p)) return { whose: 'opp', notPlayed: true, some: true };
  // "[this land or] (a|another) [basic|nonbasic] (land|Forest|Gate) [you control|an opponent controls|enchanted player controls] enters [tapped] [the battlefield] [under (your|an opponent's) control] [from …] [during your turn]"
  if ((m = /^(this land or )?(a|an|another) (basic |nonbasic )?([a-z]+)( you control| an opponent controls| enchanted player controls)? enters(?: the battlefield)?( tapped)?( under (?:your|an opponent's) control)?( from exile| from your graveyard| from a graveyard| from anywhere other than your hand)?( during your turn)?$/.exec(p))) {
    const s = sing(m[4]); if (!s) return null;
    if (m[1]) rd.other = 'orSelf'; else if (m[2] === 'another') rd.other = 'another';
    if (m[3]) rd.basic = m[3] === 'basic ';
    if (s !== 'land') rd.subs = [s];
    const ctl = (m[5] || m[7] || '').trim();
    rd.whose = /^you control$|your control/.test(ctl) ? 'you' : /opponent/.test(ctl) ? 'opp' : /enchanted player/.test(ctl) ? 'enchanted' : 'any';
    if (m[6]) rd.tapped = true;
    if (m[8]) rd.from = /exile/.test(m[8]) ? 'exile' : /graveyard/.test(m[8]) ? 'graveyard' : 'not_hand';
    if (m[9]) rd.during = 'your_turn';
    return rd;
  }
  return null;
}

function readHead(text) {
  const h = headOf(text);
  if (!h) return { unread: lc(text).slice(0, 120) || '(no text)' };
  // a head of two events: "whenever you play a land or cast a spell", "whenever you cast a red spell or a Mountain you control
  // enters", "whenever you cast a green spell and whenever a Forest you control enters": the land half is this trigger's
  const parts = h.replace(/^this land or another/, 'this land OR another').split(/,? (?:or|and whenever|and) (?=(?:you |an opponent |a player |a |an |another |this land )?(?:cast|play|[a-z]+ (?:you control )?enters|land|forest|island|swamp|mountain|plains))/);
  const out = [];
  for (const raw of parts) {
    let p = raw.replace(/^whenever /, '').replace('this land OR another', 'this land or another');
    if (/\bcasts? (?:a|an) /.test(p) || /^cast /.test(p)) continue;      // the cast half: read/trigger_cast_spell.js
    if (/^you play a land or cast$/.test(p)) p = 'you play a land';
    p = p.replace(/^you play a land or cast a spell.*$/, 'you play a land');
    const rd = readPiece(p);
    if (!rd) return { unread: h };
    out.push(rd);
  }
  if (out.length !== 1) return { unread: h };
  const rd = out[0];
  if (parts.length > 1) rd.pair = true;
  Object.defineProperty(rd, 'head', { value: h, enumerable: false, configurable: true });
  return rd;
}

function condRestated(tr, head) {
  const c = lc(tr && tr.condition && tr.condition.text).trim().replace(/[.,]$/, '').replace(/^(?:whenever|when) /, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only|while)\b/.test(c)) return false;
  return lc(head).includes(c) || /^you play a card \((?:playing a land|a land is played)\)$/.test(c);
}

function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdLand && tr.rdLand.key === key) return tr.rdLand;
  const rd = readHead(rec.a.text);
  if (!rd.unread && condRestated(tr, rd.head)) rd.condRead = true;
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdLand', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}
/** cards.js castOptions: read every landfall trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === 'landfall' && !rec.keyword) read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
function fits(G, rd, evt, src, F) {
  const o = evt.obj;
  if (!o) return false;
  const mine = evt.controller !== 'opp', owner = mine ? G : (evt.opp && evt.opp.game) || o.home || null;
  if (rd.whose === 'you' && !mine) return false;
  if (rd.whose === 'opp' && mine) return false;
  if (rd.whose === 'enchanted' && !(src.enchantsPlayer && src.enchantsPlayer === owner)) return false;
  if (rd.played && !evt.played) return false;
  if (rd.notPlayed && evt.played) return false;
  if (rd.other === 'another' && o === src) return false;
  const H = owner || G;
  if (rd.subs && !rd.subs.some(s => F.hasSub(H, o, s))) return false;
  if (!rd.subs && !(o.def.isLand || (H.isLandObj && H.isLandObj(o)))) return false;
  if (rd.basic != null) { const b = !!(o.def.supertypes && o.def.supertypes.has && o.def.supertypes.has('basic')) || /\bbasic\b/i.test(o.def.typeLine || o.def.type_line || ''); if (b !== rd.basic) return false; }
  if (rd.tapped && !o.tapped) return false;
  if (rd.from === 'exile' && o.enteredFrom !== 'exile') return false;
  if (rd.from === 'graveyard' && o.enteredFrom !== 'graveyard') return false;
  if (rd.from === 'not_hand' && o.enteredFrom === 'hand') return false;
  if (rd.during === 'your_turn') { const A = G.table ? G.table.active : G; if (A !== G) return false; }
  return true;
}

module.exports = { read, parse, fits, readHead };
