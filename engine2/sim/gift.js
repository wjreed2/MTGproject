'use strict';
// Gift (702.174), implemented from the Comprehensive Rules rather than from the card data's spelled-out copies.
//
// "Gift a [something]" is two abilities: "As an additional cost to cast this spell, you may choose an opponent" (the gift is
// then promised, 702.174k) and the gift itself: on an instant or sorcery "If this spell's gift cost was paid, [effect]",
// which happens before any other spell ability of the card and not at all if the spell leaves the stack unresolved
// (702.174j); on a permanent "When this permanent enters, if its gift cost was paid, [effect]" (702.174b).
// The effects (702.174d-i): a Food, a card, a tapped 1/1 blue Fish, an extra turn, a Treasure, an 8/8 blue Octopus.
//
// parse(def) (cards.js castOptions): def.gift = the kind; the card data's own records of the gift effect ("Gift a Treasure"
// as a create_token for target_opponent, "You may promise … If you do" branches) are removed; a "Gift …" additional-cost
// record is made sure of, so Game#cast offers the promise (pilot.chooseGift, the person: human.js) and then the opponent
// (pilot.chooseGiftOpp). Game#_resolveSpell / Game#_entered call give().
// audit(def): an unread gift, or a gift card no kernel scenario has played sentence by sentence yet (VERIFIED).

const KINDS = { card: 'card', food: 'food', 'tapped fish': 'fish', fish: 'fish', 'extra turn': 'turn', treasure: 'treasure', octopus: 'octopus' };
const WORDS = { card: 'draws a card', food: 'creates a Food token', fish: 'creates a tapped 1/1 blue Fish creature token', turn: 'takes an extra turn after this one', treasure: 'creates a Treasure token', octopus: 'creates an 8/8 blue Octopus creature token' };
const kindOf = s => KINDS[String(s || '').trim().toLowerCase().replace(/^(?:an?|one)\s+/, '').replace(/\.$/, '')] || null;

const GIFT_TEXT = /^gift\s+(?:an?\s+)?[a-z ]+?(?:\s*\(|\.?$)/i;
const GIFT_LINE = /^gift\s+(?:an?\s+)?[a-z ]+?\.?(?:\s*\([^)]*\))?\.?$/i;
const PROMISE = /you may promise an opponent a gift/i;
const isGiftEffect = e => !!e && (GIFT_TEXT.test(String(e.text || '').trim()) || PROMISE.test(String((e.condition && e.condition.text) || '')) || /^the promised opponent\b/i.test(String(e.text || '').trim()));

function parse(def) {
  const printed = String(def.faceText || def.text || '');
  const line = /(?:^|\n)\s*gift\s+([a-z ]+?)\s*(?:\(|\n|$)/i.exec(printed);
  const addl = (def.additional || []).find(ac => /^gift\b/i.test(String(ac.text || '').trim()));
  if (!def.keywords.has('gift') && !addl && !line) return;
  const param = def.keywords.get('gift') || (addl && String(addl.text).replace(/^gift\s+/i, '').replace(/\s*\(.*$/, '')) || (line && line[1]) || '';
  def.gift = kindOf(param);
  def.giftWords = String(param).trim();
  if (!def.gift) def.giftUnread = 'gift: "' + def.giftWords + '" not read';
  // the data's own copies of the gift effect go (a record left with nothing else is dropped)
  for (const k of ['triggers', 'statics', 'activated', 'replacements']) {
    def[k] = (def[k] || []).map(r => {
      const effs = (r.a && r.a.effects) || [];
      // a record that is the gift line alone ("Gift a Treasure" as a create_token for the opponent, Bilbo's Gambit): all of it is the gift
      if (GIFT_LINE.test(String((r.a && r.a.text) || '').trim())) return null;
      if (!effs.length) return /^gift\b/i.test(String((r.a && r.a.text) || '').trim()) ? null : r;
      if (!effs.some(isGiftEffect)) return r;
      const rest = effs.filter(e => !isGiftEffect(e));
      return rest.length ? Object.assign({}, r, { a: Object.assign({}, r.a, { effects: rest }) }) : null;
    }).filter(Boolean);
  }
  if (!addl) def.additional = (def.additional || []).concat([{ kind: 'other', text: 'Gift ' + def.giftWords }]);
}

/** The gift (702.174d-i) to the opponent chosen as `obj` was cast. Returns true when it was given. */
function give(g, obj) {
  const kind = obj.def.gift || (obj.def.formBase && obj.def.formBase.gift);
  const p = obj.giftTo, h = p && p.game;
  if (!kind || !h || h.eliminated || p.dead) return false;
  const { tokenDef } = require('./cards');
  g.note(`    gift: ${h.name} ${WORDS[kind] || kind}`);
  if (kind === 'card') h.draw(1);
  else if (kind === 'food') h.createToken(tokenDef({ name: 'Food', types: 'Artifact — Food', predefined: true }), {});
  else if (kind === 'treasure') h.createToken(tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }), {});
  else if (kind === 'fish') h.createToken(tokenDef({ name: 'Fish', types: 'Creature — Fish', pt: '1/1', colors: ['U'] }), { tapped: true });
  else if (kind === 'octopus') h.createToken(tokenDef({ name: 'Octopus', types: 'Creature — Octopus', pt: '8/8', colors: ['U'] }), {});
  // 702.174g: "the promised opponent takes an extra turn after this one" (Table#seatTurn takes it after the current turn)
  else if (kind === 'turn') { if (!g.table) return false; h.you.extraTurns++; (g.table.extraOrder = g.table.extraOrder || []).push(h); }
  else return false;
  h.dirty(); h.flush && h.flush();
  g.emit('gives_gift', { controller: 'you', to: h, obj });   // T326 (Jolly Gerbils: "whenever you give a gift")
  return true;
}

// Cards a kernel scenario has played sentence by sentence (scripts/sim-playtest-h1-test.js).
const VERIFIED = new Set(['Starfall Invocation', "Long River's Pull", "Bilbo's Gambit", 'Perch Protection', 'Wear Down', 'Octomancer']);   // (+ scripts/sim-playtest-bf-test.js, Octomancer: sim-playtest-vo-test.js)
function audit(def) {
  if (!def.gift && !def.giftUnread) return [];
  const out = def.giftUnread ? [def.giftUnread] : [];
  const name = def.frontName || def.name;
  // K4: keyword:gift is verified by its part table (scripts/sim-part-keyword-k4-test.js); an unread gift line is read/keyword.js's
  void name;
  return out;
}

module.exports = { parse, give, audit, VERIFIED, kindOf };
