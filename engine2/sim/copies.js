'use strict';
// Copy exceptions that give the copy an ability: "You may have this creature enter as a copy of any creature on the
// battlefield, except it has "Whenever this creature attacks, it connives."" (Copycrook).
//
// CR 707.9a: the quoted ability is part of the copy's copiable values; it is not an ability of the card itself. The card
// data files it as an ability of the card (a trigger of its own) and lists the keyword action inside it as a keyword of
// the card: parse() takes both off the card and keeps them as def.cloneGrants; Game#_entered gives them to the permanent
// that enters as a copy (withGrants), and a copy of that permanent copies them too (707.3: effects.js copiableOf).

const norm = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[.\s]+/g, ' ').trim();

function parse(def) {
  def.cloneGrants = null;
  const rp = (def.replacements || []).find(r => /\b(?:enter|become) (?:tapped )?as a copy of\b[^"]*\bexcept\b[^"]*\bit has "/i.test(String(r.a.text || '')));   // (P25b: "except it's an Illusion … and it has "…"", Phantasmal Image)
  if (!rp) return;
  const quoted = [...String(rp.a.text).matchAll(/"([^"]+)"/g)].map(m => m[1]);
  if (!quoted.length) return;
  const qn = quoted.map(norm), mine = r => qn.includes(norm(r.a && r.a.text));
  const grants = { triggers: def.triggers.filter(mine), activated: def.activated.filter(mine), statics: def.statics.filter(mine), text: quoted };
  const found = grants.triggers.concat(grants.activated, grants.statics).map(r => norm(r.a.text));
  // an ability in the quotes that the card data does not hold as a record of its own: not read (Game#audit flags it)
  const lost = quoted.filter(q => !found.includes(norm(q)));
  if (lost.length) return;   // the data holds it only in the replacement's words: Game#_entered builds it from them (P25b, k.abilities)
  def.triggers = def.triggers.filter(r => !mine(r)); def.activated = def.activated.filter(r => !mine(r)); def.statics = def.statics.filter(r => !mine(r));
  // a keyword the text only names inside the quoted ability (or its reminder text) is not the card's own keyword
  const own = String(def.text || '').replace(/"[^"]*"/g, ' ').replace(/\([^)]*\)/g, ' ').toLowerCase();
  for (const k of [...def.keywords.keys()]) if (!own.includes(k) && quoted.some(q => new RegExp('\\b' + k.replace(/[^a-z ]/g, '') + '(?:s|es)?\\b', 'i').test(q))) def.keywords.delete(k);
  def.cloneGrants = grants;
}

/** The copied characteristics with the copier's own ability added: one def per (copied card, copier). */
function withGrants(base, copier) {
  const gr = copier && copier.cloneGrants;
  if (!gr) return base;
  const key = '_cg_' + copier.name;
  if (Object.prototype.hasOwnProperty.call(base, key)) return base[key];
  const d = Object.assign(Object.create(base), {
    triggers: base.triggers.concat(gr.triggers), activated: base.activated.concat(gr.activated), statics: base.statics.concat(gr.statics),
    text: [base.text].concat(gr.text).filter(Boolean).join('\n'), cloneExcept: copier.name,
  });
  Object.defineProperty(base, key, { value: d, enumerable: false });
  return d;
}

module.exports = { parse, withGrants };
