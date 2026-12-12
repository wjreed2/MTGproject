'use strict';
// Reader for the part return_from_gy (P19, 9 Dec). The same sentence as reanimate ("return <cards> from <graveyard> to
// <hand / battlefield / the top of a library>", "<player> shuffles <cards> from their graveyard into their library"), so the
// grammar and every field are in read/reanimate.js; this file reads the return_from_gy effects of a card (cards.js calls
// both parse steps; each reads the whole ability, so the two ops' effects in one ability share its sentences).
const RR = require('./reanimate');
module.exports = { parse: RR.parse, read: RR.read, readIn: RR.readIn };
