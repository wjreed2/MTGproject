'use strict';
// P28: "whenever this creature attacks and isn't blocked" (event 'unblocked', 509.1h) is read by read/trigger_attack.js; this is
// that reader under the name the card lock looks for (read/trigger_<event>.js).
module.exports = require('./trigger_attack');
