'use strict';
// e3e415: Conspiracy's draft-matters cards (CR 905). A static paragraph that only instructs the draft ("Draft this card face up.",
// "Reveal this card as you draft it. …", "As you draft a card, …", "During the draft, …", "After you draft this card, …",
// "Instead of drafting a card from a booster pack, …", "Before you shuffle your deck to start the game, you may reveal this card
// from your deck and exile … you drafted …") does nothing in a game: the sim drafts no cards, so nothing is ever noted, removed from
// the draft, chosen as drafted or exiled with that card. Each reader marks such a paragraph by 'draft' (a static, never run), and
// the words that look back at the draft read as nothing noted (NOTED: no number, name, type, player or colour; no card).
const lc = s => String(s || '').toLowerCase();
const OPEN = /^(?:draft (?:this card|~) face up\b|reveal this card as you draft it\b|as you draft (?:a|an) |during the draft, |after you draft this card, |immediately after the draft, |instead of drafting a card from a booster pack, |as long as this card is face up during the draft, |before you shuffle your deck to start the game, you may reveal this card from your deck and exile [^.]*\byou drafted\b)/;
function isRule(a) { return !!(a && (a.kind === 'static' || a.kind === 'replacement') && OPEN.test(lc(a.text).trim())); }
// "… you noted for cards named X", "… noted as you drafted cards named X", "… chosen as you drafted cards named X", "… you removed
// from the draft with cards named X", "… you exiled with cards named X" (that exile is the draft paragraph's), "… you guessed correctly
// for a card named X"
const NOTED = /\b(?:you noted for cards named|noted as you drafted cards named|chosen as you drafted cards named|(?:you )?removed (?:a [a-z ]+ )?from the draft with cards named|you exiled with cards named|you guessed correctly for a card named)\b/;
function noted(text) { return NOTED.test(lc(text)); }
module.exports = { isRule, noted, NOTED };
