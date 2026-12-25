'use strict';
// Reader for the part surveil (701.25, P46): read/scry.js reads both keyword actions (one wording table); this is its entry
// for op surveil (the card lock finds a part's reader as read/<op>.js).
const S = require('./scry');
module.exports = { read: S.read, parse: def => S.parseOp(def, 'surveil'), readWords: S.readWords };
