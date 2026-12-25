'use strict';
// POOLA radiance (207.2c ability word; Ravnica): "Radiance — <effect> target <X> and each other <X> that shares a color with
// it". The data files the line in three shapes: (a) the targeted effect only (Wojek Siren, Rally the Righteous, Wojek
// Embermage: the "each other" lost), (b) the targeted effect whose filter text holds the whole phrase (Surge of Zeal, Incite
// Hysteria, Wojek Apothecary), (c) the targeted effect plus a copy "each other <X> that shares a color with it" (Cleansing
// Beam, Leave No Trace, Brightflame). One reading for all three: each effect of the line that has the single target gets
// e.rdRad = { types } (effects.js runList: after it acts on its target, the same effect acts on every other <X> on every
// battlefield sharing a colour with that target, as it resolves); a shape-(c) copy is the radiance's own (e.rdBy 'radiance',
// skipped). A line under the word with no single-target effect is left unread (unreadLines).
const LINE = /^radiance\s+—\s+/i;
const SHARE = /\bshares? a colou?r with (?:it|that creature)\b/i;
const OK = new Set(['damage', 'pump', 'untap', 'grant_keyword', 'gain_life', 'destroy']);   // (e3e415 Leave No Trace: destroy)
const lc = s => String(s == null ? '' : s).toLowerCase();
const tgt1 = e => !!(e && e.target && e.target.object && e.target.n_targets === 1 && !e.target.object.all);

/** The radiance abilities of a def: the record of each printed "Radiance — " line (its text with or without the word). */
const norm = s => lc(s).replace(LINE, '').replace(/[^a-z0-9{}]+/g, ' ').trim();
function recsOf(def) {
  const out = [];
  const bodies = String(def.text || '').split('\n').map(l => l.trim()).filter(l => LINE.test(l)).map(norm);
  for (const k of ['statics', 'activated', 'triggers']) for (const r of def[k] || []) if (r && r.a && bodies.includes(norm(r.a.text)) && !out.includes(r.a)) out.push(r.a);
  return out;
}
/** Mark the effects (cards.js at load). Returns the number of radiance lines read. */
function mark(def) {
  let n = 0;
  for (const a of recsOf(def)) {
    const effs = a.effects || [];
    // e3e415 (Wojek Apothecary): one prevention, its "and each other creature that shares a color with it" read whole by
    // read/prevent_damage.js (to.radiance; effects.js shields the sharers)
    if (effs.length === 1 && effs[0] && effs[0].op === 'prevent_damage' && /^prevent the next \w+ damage that would be dealt to target creature and each other creature that shares a colou?r with it this turn\.?$/.test(lc(effs[0].text || a.text).replace(LINE, '').replace(/^[^:]*: /, '').trim())) {
      const f = effs[0].target && effs[0].target.object;
      if (f && SHARE.test(f.text || '')) { const f2 = Object.assign({}, f); delete f2.text; effs[0].target = Object.assign({}, effs[0].target, { object: f2 }); }   // (the sharers are the shield's, not the target's filter)
      n++; continue; }
    const first = effs.find(tgt1); if (!first) continue;
    // proven in the table (keyword_radiance.json): damage (+ its life), pump, untap, a plain keyword grant. Others stay unread
    // (TAILS: Leave No Trace's destroy (another player's sharer untouched), Incite Hysteria's granted 'can't block', Wojek Apothecary's prevention)
    // (T326 Incite Hysteria: its granted "This creature can't block." read: read/grant_ability.js cant_block_now)
    if (effs.some(e => e && e.rdBy !== 'radiance' && !OK.has(e.op) && !(e.op === 'grant_ability' && /^this creature can'?t block\.?$/i.test(String(e.text || '').trim())))) continue;
    // (T326: "Choose a color. … gain protection from the chosen color" (Bathe in Light): one colour, chosen as it resolves, for the
    // target and its sharers alike (effects.js grant protChoose: ctx.chosenColor kept for the radiance's copy))
    const chosenProt = e => /^choose a colou?r\./i.test(lc(a.text).replace(LINE, '').trim()) && /\bprotection from the chosen colou?r\b/i.test(String(e.text || a.text || ''));
    if (effs.some(e => e && e.op === 'grant_keyword' && /^protection$/i.test(String(e.keyword || '')) && !chosenProt(e))) continue;
    const types = (first.target.object.types || []).slice(); if (!types.length) continue;
    n++;
    for (const e of effs) {
      const f = e.target && e.target.object;
      if (f && f.all && f.other && SHARE.test(f.text || '')) { e.rdBy = 'radiance'; continue; }   // shape (c): the data's own copy
      // "Those creatures get +2/+0" (Rally the Righteous): the data gave it a target of its own; it is the same creatures
      // (effects.js isThose: ctx.those, set by the radiance run to the target and its sharers)
      if (e !== first && tgt1(e) && /^(?:then )?(?:those creatures|they)\b/i.test(String(e.text || '').trim())) { e.target = { who: 'any', object: { types: types.slice(), text: 'those creatures' } }; continue; }
      if (tgt1(e) && (e.target.object.types || []).join() === types.join()) {
        if (SHARE.test(f.text || '')) { const f2 = Object.assign({}, f); delete f2.text; e.target = Object.assign({}, e.target, { object: f2 }); }   // shape (b)
        e.rdRad = { types };
      }
    }
  }
  def.rdRadiance = n;
  return n;
}
/** The printed radiance lines no mark() read (ability_word.js): null when all are read. */
function unread(def) {
  const lines = String(def.text || '').split('\n').filter(l => LINE.test(l.trim()));
  if (!lines.length) return null;
  if (def.rdRadiance == null) mark(def);
  return (def.rdRadiance || 0) >= lines.length ? null : 'radiance: ' + lc(lines[0]).slice(0, 80);
}
module.exports = { mark, unread, SHARE };
