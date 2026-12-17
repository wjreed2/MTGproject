'use strict';
// P53 trigger:saga_chapter. A Saga's chapter ability (714.2): "I — …", "I, II — …", "III — …". Which chapter numbers each
// chapter ability has is read here once, into rec.a.trigger.rdSaga; Game#_lore (a lore counter as the Saga enters, 714.3a;
// as its controller's precombat main phase begins, 714.3b; one put by an effect, proliferate, read ahead 702.155) and the
// state-based check (714.4: sacrificed once the last chapter has left the stack) read the numbers from there only.
//
//   rd = { chapters: [n, …] }     the chapter numbers (1-based) that trigger this ability (714.2b)
//   rd = { unread: '<words>' }    no chapter number in the data's condition or the printed line: the ability never triggers
//                                 and the lock gives the card words:trigger:saga_chapter
const R = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const nums = s => String(s || '').split(/\s*,\s*/).map(x => R.indexOf(x.trim().toUpperCase())).filter(x => x > 0);
// the data's condition: "I", "I, II", "chapter III", "Chapter I" (the numerals only, nothing else)
const COND = /^\s*(?:chapters? )?((?:[ivx]+)(?:\s*,\s*[ivx]+)*)\s*$/i;
// the printed line: "I, II — Destroy up to one target …"
const LINE = /^\s*((?:[IVX]+)(?:\s*,\s*[IVX]+)*)\s*[—–-]/;

function read(rec) {
  const a = rec && (rec.a || rec), tr = (a && a.trigger) || {};
  const ck = String((tr.condition && tr.condition.text) || '');
  if (tr.rdSaga && tr.rdSaga._k === ck + '|' + (a.text || '')) return tr.rdSaga;
  let rd;
  let m = COND.exec(ck);
  const c = m ? nums(m[1]) : [];
  m = LINE.exec(String(a.text || ''));
  const l = m ? nums(m[1]) : [];
  // the data splits "I, II — …" into one record per chapter (The Mending of Dominaria): the record's own numbers, all printed
  // T326: "Whenever the final chapter ability of a Saga you control resolves" (Narci, Fable Singer): not a chapter of its own
  // (no numbers); Game#_ability emits saga_final as a Saga's last chapter ability resolves, and only this reading hears it
  if (/^whenever the final chapter ability of a saga you control resolves\b/i.test(String(a.text || ''))) rd = { chapters: [], final: 'you' };
  // e2 (Historian's Boon): "Whenever the final chapter ability of a Saga you control triggers": as it triggers (Game#_lore emits
  // saga_final_trig), not as it resolves
  else if (/^whenever the final chapter ability of a saga you control triggers\b/i.test(String(a.text || ''))) rd = { chapters: [], final: 'you', on: 'trig' };
  else if (c.length && l.length && !c.every(n => l.includes(n))) rd = { unread: 'chapter numbers differ: ' + ck + ' / ' + String(a.text).slice(0, 60) };
  else if (c.length || l.length) rd = { chapters: c.length ? c : l };
  else rd = { unread: (ck || String(a.text || '') || '(no words)').slice(0, 100) };
  try { Object.defineProperty(rd, '_k', { value: ck + '|' + (a.text || ''), enumerable: false }); tr.rdSaga = rd; } catch (_) { /* frozen */ }
  return rd;
}
/** Chapter numbers of one chapter ability (none when unread). */
const chapters = rec => { const rd = read(rec); return rd.unread ? [] : rd.chapters; };
/** A Saga's final chapter number (714.2b), from its read chapters; 0 when it has none. */
const last = def => { const at = ((def && def.triggers) || []).filter(r => r.a.trigger && r.a.trigger.event === 'saga_chapter').flatMap(chapters); return at.length ? Math.max(...at) : 0; };
function parse(def) { for (const r of (def && def.triggers) || []) if (r.a.trigger && r.a.trigger.event === 'saga_chapter') read(r); return def; }
module.exports = { read, chapters, last, parse };
