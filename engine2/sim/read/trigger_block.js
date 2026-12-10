'use strict';
// P28 block triggers: "whenever this creature blocks [a creature]", "blocks or becomes blocked [by …]", "attacks or blocks"
// (509.3a-f). The reading is block-events.js spec() (once per combat / per pair / by N or more; the filter on the other
// creature); this reader gives it the shape of the other trigger readers for Game#audit and the card lock: rd.unread when spec()
// does not understand the head, rd.kw for a keyword's own trigger (flanking, bushido, rampage: their keyword parts).
const BE = require('../block-events');
const KW = /^(?:flanking|bushido|rampage|afflict|provoke)\b/i;
function read(rec, def) {
  const tr = rec.a.trigger || {};
  if (rec.keyword || KW.test(String(rec.a.text || '').trim())) return { kw: true };
  const sp = BE.spec(rec, def || { name: '' });
  if (!sp) return { unread: String(rec.a.text || '').replace(/\s*\([^)]*\)/g, '').split(/,\s/)[0].slice(0, 120) };
  return { hear: [tr.event], spec: sp };
}
function parse() {}
module.exports = { read, parse };
