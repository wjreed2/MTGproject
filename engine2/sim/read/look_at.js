'use strict';
// Reader for the part look_at (P45): "look at the top N cards of your library", "look at target player's hand", "you may look
// at the top card of your library any time", a pick from among the looked-at cards. The wording table is shared with reveal
// (read/reveal.js: the same forms, with rd.pub false, the cards seen only by the looker); this file reads the look_at effects.
const R = require('./reveal');
function parse(def) { R.parse(def); }
function read(e, a, def) { return e && e.op === 'look_at' ? R.read(e, a, def) : null; }
module.exports = { parse, read };
