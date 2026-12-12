'use strict';
// T93 trigger:scry_or_surveil. The head reader is read/scry.js trigger (P46: "whenever you scry", "whenever you surveil",
// "whenever you scry or surveil", "whenever you choose to put one or more cards on the bottom of your library while
// scrying"); Game#_emit decides from it only. This file gives the card lock the same reading (TRIGGER_READERS): an unread head
// ("whenever an opponent scries, surveils, or searches", "for the first time each turn") is words:trigger:scry_or_surveil.
function read(rec) {
  const r = require('./scry').trigger(rec);
  return r || { unread: '(no trigger)' };
}
module.exports = { read };
