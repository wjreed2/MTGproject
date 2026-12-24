'use strict';
// One trigger sentence with several events joined by "or", filed by the card data as its first event with the others left in
// the trigger's condition words (house playtest 23 Dec, A14):
//   Syr Konrad, the Grim: "Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than
//   the battlefield, or a creature card leaves your graveyard, ~ deals 1 damage to each opponent."
//   Ultron's Auxiliary: "Whenever another artifact is put into your graveyard from the battlefield or an artifact card is put
//   into your graveyard from anywhere other than the battlefield, put a +1/+1 counter on this creature."
// Only the first event ever triggered (Konrad did nothing for a hundred milled creature cards). split(ir), called before the
// card is built (cards.js buildDef), gives each further event an ability of its own with the same effects and takes the
// words out of the first one's condition. A condition this file does not read whole is left as it is.
const lc = s => String(s || '').toLowerCase();
const TYPE = '(creature|artifact|enchantment|land|planeswalker|instant|sorcery|permanent|nonland|noncreature)';
const PUT = new RegExp('^an? ' + TYPE + ' card is put into (a|your) graveyard from anywhere other than the battlefield$');
const LEAVE = new RegExp('^an? ' + TYPE + ' card leaves your graveyard$');
function clausesOf(cond) {
  const t = lc(cond).trim().replace(/[.,]$/, '');
  if (!/^or /.test(t)) return null;
  const parts = t.replace(/^or /, '').split(/,? or /).map(x => x.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    let m;
    if ((m = PUT.exec(p))) out.push({ event: 'put_into_graveyard', type: m[1], yours: m[2] === 'your', words: p });
    else if ((m = LEAVE.exec(p))) out.push({ event: 'leaves_graveyard', type: m[1], yours: true, words: p });
    else return null;
  }
  return out.length ? out : null;
}
function split(ir) {
  for (const f of (ir && ir.faces) || []) {
    const abs = f && f.abilities; if (!Array.isArray(abs)) continue;
    for (let i = 0; i < abs.length; i++) {
      const a = abs[i], tr = a && a.kind === 'triggered' && a.trigger, cond = tr && tr.condition && tr.condition.text;
      if (!cond || a._split) continue;
      const cs = clausesOf(cond); if (!cs) continue;
      const text = String(a.text || ''), at = lc(text).indexOf(lc(cond).trim().replace(/[.,]$/, ''));
      if (at < 0) continue;
      const head = text.slice(0, at).replace(/[, ]+$/, ''), rest = text.slice(at + String(cond).trim().replace(/[.,]$/, '').length);   // rest: ", <effect>."
      const more = cs.map(c => Object.assign({}, a, {
        trigger: c.event === 'put_into_graveyard'
          ? { event: 'put_into_graveyard', subject: { types: [c.type], controller: c.yours ? 'you' : 'any', text: c.words.replace(/ is put into /, ' put into ') }, controller_scope: c.yours ? 'you' : 'any', condition: null, once_each_turn: !!tr.once_each_turn }
          : { event: 'leaves_graveyard', subject: { types: [c.type], controller: 'you', zone: 'graveyard', text: c.words.replace(/ leaves your graveyard$/, '') }, controller_scope: 'you', condition: null, once_each_turn: !!tr.once_each_turn },
        text: 'Whenever ' + c.words + rest, _split: true }));
      abs[i] = Object.assign({}, a, { trigger: Object.assign({}, tr, { condition: null }), text: head + rest, _split: true });
      abs.splice(i + 1, 0, ...more); i += more.length;
    }
  }
}
module.exports = { split, clausesOf };
