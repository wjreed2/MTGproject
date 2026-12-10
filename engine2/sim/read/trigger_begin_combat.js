'use strict';
// P31 trigger:begin_combat. Every wording decision about WHEN a "combat" trigger fires is read here, once (shared step reading:
// read/trigger_phase.js, fields in rec.a.trigger.rdStep); Game#_emit decides from those fields only (fits()).
const P = require('./trigger_phase');
const SPEC = { step: 'begin_combat', names: 'combat', combat: true };
const read = (rec, def) => P.read(rec, def, SPEC);
/** cards.js castOptions: read every begin_combat trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === SPEC.step) read(rec, d);
}
module.exports = { read, parse, fits: P.fits, SPEC };
