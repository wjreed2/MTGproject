'use strict';
// Reader for lose_life (P14; the fields are described at the top of read/gain_life.js). Life lost is not damage (120.3a,
// 119.3): nothing prevents it, lifelink has no part in it. Paying life (119.4) is a loss too, but only with that much life.
const G = require('./gain_life');
const { lc, numOf } = G;

function read(e, a, def, where) {
  const at = (a && a.text) || '', f = lc(e.n && e.n.formula), w = G.clauseOf(e, at, /\b(?:loses?|pay|pays)\b[^.]*\blife\b|\blife totals? becomes?\b/);
  const key = [e.text || '', f, e.target && e.target.who, at.length, where || ''].join('|');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = { key, dw: e.target ? e.target.who : undefined, form: 'lose', amount: null };
  // e3e415 (Shriveling Rot): "Until end of turn, whenever a creature dies, that creature's controller loses life equal to its
  // toughness.": a delayed trigger for the turn (effects.js lifeOp 'eot_dies_tough': Game#emit untilEotWhen 'leave' fire), the
  // toughness the creature last had on the battlefield
  if (/^until end of turn, whenever a creature dies, that creature's controller loses life equal to its toughness\.?$/.test(lc(e.text || '').trim())) { rd.form = 'eot_dies_tough'; return rd; }
  // trip3 (The Celestial Toymaker): "each opponent loses 2 life for each spell or ability that caused … into a pile this turn": the data's
  // formula keeps the count only; the life per spell or ability is the words' (effects.js lifeAmount rd.per)
  { const pm = /^for each spell or ability that caused one or more players to guess or to group cards or permanents into a pile this turn$/.test(f) && new RegExp('\\bloses? (\\d+|two|three|four|five) life ' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').exec(lc(at));
    if (pm) rd.per = ({ two: 2, three: 3, four: 4, five: 5 })[pm[1]] || +pm[1]; }
  // T326 (Mages' Contest): "You and target spell's controller bid life. You start the bidding with a bid of 1. In turn order, each player
  // may top the high bid. The bidding ends if the high bid stands. The high bidder loses life equal to the high bid.": the bidding
  // (effects.js lifeOp 'bid_life': ctx.bidWon for read/branch.js 'bid_won'); the spell is the counter's target after it
  // T326 (Pain's Reward): each player may bid, you open at any number, each in turn order may top it; the high bidder loses that
  // much and draws (effects.js lifeOp 'bid_any': ctx.bidWinner, read/draw.js who 'bidder')
  if (/^the high bidder loses life equal to the high bid$/.test(lc(e.text || '').trim().replace(/\.$/, '')) && /each player may bid life\. you start the bidding with a bid of any number\. in turn order, each player may top the high bid\. the bidding ends if the high bid stands\. the high bidder loses life equal to the high bid and draws (?:a card|\w+ cards)\.?/.test(lc(at).trim())) { rd.form = 'bid_any'; return rd; }
  // e2 (Illicit Auction): "Each player may bid life for control of target creature. You start the bidding with a bid of 0. … The high
  // bidder loses life equal to the high bid and gains control of the creature.": the same auction opened at 0 (effects.js 'bid_any'
  // rd.open; the creature goes to ctx.bidWinner, read/gain_control.js to 'bidder')
  if (/^each player may bid life for control of target creature\. you start the bidding with a bid of 0\. in turn order, each player may top the high bid\. the bidding ends if the high bid stands\. the high bidder loses life equal to the high bid\.?$/.test(lc(e.text || '').trim()) && /\bthe high bidder loses life equal to the high bid and gains control of the creature\b/.test(lc(at))) { rd.form = 'bid_any'; rd.open = 0; rd.forCtl = true; return rd; }
  // T326 (Goblin Game): "Each player hides at least one item, then all players reveal them simultaneously. Each player loses life equal
  // to the number of items they revealed." (each player names a number, 1 or more, secretly: effects.js lifeOp 'items_hide', ctx.items)
  // and "The player who revealed the fewest items then loses half their life, rounded up. If two or more players are tied for fewest,
  // each loses half their life, rounded up." ('items_fewest'; the data's condition is this sentence's subject)
  if (/^each player hides at least one item, then all players reveal them simultaneously\. each player loses life equal to the number of items they revealed\.?$/.test(lc(e.text || '').trim())) { rd.form = 'items_hide'; rd.who = 'each'; return rd; }
  if (/^the player who revealed the fewest items then loses half their life, rounded up\. if two or more players are tied for fewest, each loses half their life, rounded up\.?$/.test(lc(e.text || '').trim()) && (!e.condition || /^the player who revealed the fewest items \(or all tied for fewest\)$/i.test(String(e.condition.text || '').trim()))) { rd.form = 'items_fewest'; rd.who = 'each'; rd.condRead = true; return rd; }
  if (/^you and target spell'?s controller bid life\. you start the bidding with a bid of 1\. in turn order, each player may top the high bid\. the bidding ends if the high bid stands\. the high bidder loses life equal to the high bid\.?$/.test(lc(e.text || '').trim())) { rd.form = 'bid_life'; return rd; }
  if (/^any player may pay half their life, rounded up\.?$/.test(lc(e.text).trim())) { rd.form = 'any_pay_half'; rd.who = 'any'; return rd; }
  // mix25 (Mohiam, Imperial Truthsayer): "For each nonland card exiled this way, its owner loses life equal to its mana value": each card
  // the exile before it took, its owner (effects.js lifeOp 'exiled_owner_mv')
  if (/^for each nonland card exiled this way, its owner loses life equal to its mana value\.?$/.test(lc(e.text || '').trim())) { rd.form = 'exiled_owner_mv'; rd.who = 'owner'; return rd; }
  // t326 (Menacing Ogre): "each player secretly chooses a number. Then those numbers are revealed. Each player with the highest number loses
  // that much life.": a secret bid (effects.js bidOp, ctx.bids), then each highest bidder loses their number (effects.js lifeOp 'bid_high')
  if (/^each player secretly chooses a number\. then those numbers are revealed\. each player with the highest number loses that much life\.?$/.test(lc(e.text).trim())) { rd.form = 'bid_high'; rd.who = 'all'; return rd; }
  // e2 (Yurlok of Scorch Thrash): "A player losing unspent mana causes that player to lose that much life." (a standing rule: Game#manaLost,
  // as steps and phases end and as an effect empties a pool, Power Sink)
  if (/^a player losing unspent mana causes that player to lose that much life\.?$/.test(lc(at || '').trim())) { rd.form = 'mana_loss'; rd.who = 'that'; rd.condRead = true; return rd; }
  const all = w + ' ' + f;
  let m;
  if (where === 'replacement') {
    if (/\bwould (?:gain|lose) life\b|\bwould cause its controller to gain life\b/.test(lc(at))) { const r = G.modOf(at); rd.form = 'replace'; if (r.unread) rd.unread = r.unread; else rd.mod = r.mod; return rd; }   // (T326 Rain of Gore: its wording too)
    // "As this enters, pay any amount of life" (Minion of the Wastes), "… you lose life equal to your life total" (Lich),
    // "damage that would reduce your life total to less than 7 reduces it to 7 instead" (Elderscale Wurm): replacements of
    // another part (614.12 entering, damage), not a life effect that runs on its own
    // T326 (Phyrexian Processor): "As this artifact enters, pay any amount of life.": its controller names it as it enters (614.12),
    // effects.js any_amount keeps it on the permanent (obj.enterLifePaid, read/amount.js enterLifePaid); read/replacement.js runs it
    if (/^as (?:this (?:artifact|creature|permanent)|~) enters, pay any amount of life\.?$/.test(lc(at).trim())) { rd.form = 'any_amount'; rd.entering = true; return rd; }
    // e3e415 (Nameless Race): "… pay any amount of life. The amount you pay can't be more than the total number of white nontoken permanents
    // your opponents control plus the total number of white cards in their graveyards.": the same, at most that many (effects.js capCol)
    { const cm = /^as (?:this (?:artifact|creature|permanent)|~) enters, pay any amount of life\. the amount you pay can'?t be more than the total number of (white|blue|black|red|green) nontoken permanents your opponents control plus the total number of \1 cards in their graveyards\.?$/.exec(lc(at).trim());
      if (cm) { rd.form = 'any_amount'; rd.entering = true; rd.capCol = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cm[1]]; return rd; } }
    // T326 (Lich): "As this enchantment enters, you lose life equal to your life total.": run as it enters (read/replacement.js
    // enters_lose_all); effects.js lose_all takes the whole total (nothing when it is 0 or less: 107.1b)
    if (/^as (?:this (?:enchantment|artifact|creature|permanent)|~) enters, you lose life equal to your life total\.?$/.test(lc(at).trim())) { rd.form = 'lose_all'; rd.entering = true; return rd; }
    // T60: "As this land enters, you may pay N life. If you don't, it enters tapped" (the pay-life MDFC lands): Game#_entersTapped
    // asks and pays it (read/restriction.js entersTappedForm 'pay_life'); read/replacement.js files the record as enters_tapped
    { const pm = /^as (?:this land|~) enters, you may pay (\d+) life\. if you don'?t, it enters tapped\.?$/.exec(lc(at).trim());
      if (pm && def && (require('./restriction').rdr(def).entersTapped || []).some(x => x.kind === 'pay_life' && x.n === +pm[1])) { rd.form = 'enters_tapped'; rd.by = 'enters_tapped'; return rd; } }
    // T326 batch 11 (Elderscale Wurm): "[as long as you have N or more life, ]damage that would reduce your life total to less than N
    // reduces it to N instead": read/prevent_damage.js's floor (def.rdPrev, prevent.js floor), its condition with it
    { const pr = require('./prevent_damage').readLine(at, def || {}); if (pr && pr.form === 'floor') { rd.form = 'by'; rd.by = 'prevent_damage'; rd.condRead = true; return rd; } }
    // T326 (Blood Scrivener): "If you would draw a card while you have no cards in hand, instead you draw two cards and you lose 1 life":
    // the draw replacement's own loss (read/replacement.js draw { lose }, Game#drawReplaced)
    if (/^if you would draw a card while you have no cards in hand, instead you draw \w+ cards and you lose \w+ life\.?$/.test(lc(at).trim())) { rd.form = 'by'; rd.by = 'replacement'; return rd; }
    rd.form = 'replace'; rd.unread = 'replacement: ' + lc(at).slice(0, 70); return rd;
  }
  if ((m = /\bexchange (your|target opponent's) life total with (?:this creature|~|[a-z ,'-]+?)'s (toughness|power)\b/.exec(all + ' ' + lc(at)))) { rd.form = 'exchange_stat'; rd.who = m[1] === 'your' ? 'you' : 'aim'; rd.stat = m[2]; return rd; }
  // Psychic Transfer files the exchange twice (gain for one player, lose for the other): the gain_life half does it
  if (/\bexchange (?:your )?life totals? with\b/.test(all)) { rd.form = 'part'; rd.of = 'exchange'; return rd; }
  if (/\blife totals? becomes?\b/.test(all)) {
    // Blessed Wind files "becomes 20" twice (gain and lose): the gain_life half does it
    if (def && sibling(a, e, 'gain_life', x => /\blife totals? becomes?\b/.test(lc(x.text) + ' ' + lc(x.n && x.n.formula)))) { rd.form = 'part'; rd.of = 'set'; return rd; }
    return G.setWords(e, rd, w, f);
  }
  // T215: "Return all cards exiled with ~ to their owner's hand and you lose that much life" (Asmodeus): one life for each card the
  // return before it moved (effects.js lifeAmount 'last_n': ctx.last)
  if ((!e.n || f === 'that much life') && /^(?:and )?you lose that much life\.?$/.test(lc(e.text).trim()) && a && Array.isArray(a.effects) && (x => x && x.op === 'return_from_gy')(a.effects[a.effects.indexOf(e) - 1])) { rd.amount = 'last_n'; rd.who = 'you'; return rd; }
  // "pay any amount of life" (Necrodominance)
  if (/^(?:you may )?(?:pay )?any amount of life$/.test(f) || /\bpay any amount of life\b/.test(w)) {
    rd.form = 'any_amount'; rd.who = 'you';
    // e2 (Plague of Vermin): "Starting with you, each player may pay any amount of life. Repeat this process until no one pays life.":
    // each player in turn, round after round, until a round with no payment (effects.js; ctx.paidEach, each player's total)
    if (/^starting with you, each player may pay any amount of life\. repeat this process until no one pays life\b/.test(String(at || '').toLowerCase().trim())) { rd.each = true; return rd; }
    if (/\bpay any amount of life\. target opponent reveals that many cards from their hand\b/.test(String(at || '').toLowerCase())) rd.forReveal = true;   // c5 (Vizkopa Confessor: the AI pays for the cards it would see)
    if (!/^(?:you may )?pay any amount of life\b/.test(G.fullClause(at, w))) rd.unread = 'any amount paid by: ' + G.fullClause(at, w).slice(0, 50);
    return rd;
  }
  // "you may pay 2 life" / "that player may pay 2 life. If they don't, …" (Umbilicus) / "pay 3 life"
  // e2 (Temporal Extortion): "any player may pay half their life, rounded up. If a player does, …": each player in turn order may
  // pay (119.4, 107.1a: rounded up); one who does ends it and the "if a player does" after it is true (effects.js lifeOp)
  const wf = G.fullClause(at, w);
  // (a1109 g30: Nashi, Moon Sage's Scion's "Until end of turn, you may play one of those cards. If you cast a spell this way, pay life equal
  // to its mana value rather than paying its mana cost." paid 2 life as the trigger resolved, at 2 life: out): that payment is the cast's
  // own cost, the permission's (read/play_from_zone.js permit_one rd.lifeCost), not a step of the ability
  if (/^(?:if you cast a spell this way, )?pay life equal to its mana value rather than pay(?:ing)? its mana cost\.?$/.test(wf.trim()) && /\bif you cast a spell this way, pay life equal to its mana value rather than pay(?:ing)? its mana cost\b/.test(lc(at))) { rd.form = 'part'; rd.by = 'play_from_zone'; return rd; }
  if ((m = /^(?:(.+?) )?(may )?pays? (?:(\w+|x|that much) life|life equal to)\b/.exec(wf)) && !/\bloses?\b/.test(wf.slice(0, m.index + m[0].length))) {
    rd.form = 'pay'; rd.may = !!m[2];
    if (/\bpays? (?:\w+|x) life or\b/.test(wf)) { rd.unread = 'pay life or: ' + wf.slice(0, 60); return rd; }
    rd.who = m[1] ? G.subjectOf(m[1]) : 'you';
    if (/^(?:any|each) player\b/.test(wf)) { rd.unread = 'any player may pay: ' + w.slice(0, 60); return rd; }
    if (!rd.who) rd.who = G.dataWho(e);
    if (!rd.who) { rd.unread = 'who pays: ' + w.slice(0, 60); return rd; }
    if (/\bhalf (?:their|your) life\b/.test(wf)) { const p = G.partOfLife(wf, at); if (p && !p.unread) Object.assign(rd, p); else rd.unread = 'pay: ' + w.slice(0, 60); }
    // T326 (Umbilicus: "that player may pay 2 life. If they don't, …"): the data's condition is this very offer (read here)
    if (rd.may && e.condition && lc(String(e.condition.text || '')).replace(/[.]+$/, '').trim() === lc(wf).replace(/[.]+$/, '').trim()) rd.condRead = true;
    return rd;
  }
  // T73: "you and the attacking player each draw a card and lose 1 life" (Karazikar), filed as two losses: the one without
  // words whose field says you is yours; "the attacking player loses N life" is the player whose attack fired the trigger
  // (effects.js thatSeat, rd.thatIs 'attacker'). Only on an attack trigger, where that player is known.
  const atkTrig = a && a.trigger && a.trigger.event === 'attack';
  if (atkTrig && /^(?:and |then )?the attacking player loses (?:\w+|x) life$/.test(w.replace(/\.$/, ''))) {
    G.common(e, w, rd, at); if (rd.unread && !/^who: /.test(rd.unread)) return rd;
    delete rd.unread; rd.who = 'that'; rd.thatIs = 'attacker'; return rd;
  }
  // e2 (Scriv, the Obligator's Contract): "Whenever enchanted creature attacks, … Otherwise, its controller loses 2 life": the
  // attacking creature's controller (rd.thatIs 'attacker', as the attacking player above)
  if (atkTrig && /^enchanted creature$/i.test(String((a.trigger.subject && a.trigger.subject.text) || '')) && /^(?:otherwise, )?its controller loses (?:\w+|x) life$/.test(w.replace(/\.$/, ''))) {
    G.common(e, w, rd, at); if (rd.unread && !/^who: /.test(rd.unread)) return rd;
    delete rd.unread; rd.who = 'that'; rd.thatIs = 'attacker'; return rd;
  }
  // T326: "Whenever this creature is dealt combat damage, you gain that much life and attacking player loses that much life"
  // (Souls of the Faultless): the attacking player is the active player in combat (506.2; effects.js thatSeat 'combat_attacker'),
  // never a target, whoever the data names
  if (!atkTrig && /\bcombat damage\b/.test(lc(at)) && /^(?:and |then )?(?:the )?attacking player loses (?:\w+|x|that much) life$/.test(w.replace(/\.$/, ''))) {
    G.common(e, w, rd, at); if (rd.unread && !/^who: /.test(rd.unread)) return rd;
    delete rd.unread; rd.who = 'that'; rd.thatIs = 'combat_attacker'; return rd;
  }
  // T114: "defending player loses N life" on an attack trigger: the player the attacking creature attacks (effects.js thatSeat,
  // rd.thatIs 'defending': F.defendingGame), never the event's other player (a forwarded attack's `opp` is the ATTACKING
  // player: Spiteful Returned bestowed on an opponent's creature)
  if (atkTrig && /^(?:and |then )?defending player loses (?:\w+|x) life$/.test(w.replace(/\.$/, ''))) {
    G.common(e, w, rd, at); if (rd.unread && !/^who: /.test(rd.unread)) return rd;
    delete rd.unread; rd.who = 'that'; rd.thatIs = 'defending'; return rd;
  }
  if (atkTrig && !e.text && rd.dw === 'you' && /^you and the attacking player each\b[^.]*\blose (?:\w+|x) life\b/.test(w)
    && sibling(a, e, 'lose_life', x => /^(?:and |then )?the attacking player loses\b/.test(lc(x.text)))) { rd.who = 'you'; return rd; }
  G.common(e, w, rd, at);
  if (rd.unread) return rd;
  // T326 (Strangling Grasp): "enchanted permanent's controller sacrifices a nonland permanent of their choice, then that player loses
  // 1 life": that player is the enchanted permanent's controller (effects.js thatSeat 'host_ctl'), not the step's player
  if (rd.who === 'that' && /^(?:then )?that player loses (?:\w+|x) life$/.test(w.replace(/\.$/, '')) && /\benchanted (?:permanent|creature)'s controller sacrifices [^,.]+, then that player loses (?:\w+|x) life\b/.test(lc(at))) rd.thatIs = 'host_ctl';
  // T30: "Whenever a nonland permanent an opponent owns enters the battlefield under your control, they lose life …" (Brainstealer
  // Dragon): "they" is that permanent's owner, not the trigger's controller
  if (rd.who === 'that' && /^(?:they|he or she)\b/.test(w) && a && a.trigger && /\ban opponent owns\b/i.test(String((a.trigger.subject && a.trigger.subject.text) || ''))) rd.who = 'owner';
  // T326 (Oft-Nabbed Goat: "… its owner draws that many cards and each other player loses that much life"): "other" than the
  // owner the sentence named, not than the trigger's controller (a stolen Goat's controller loses too; lifeSeats 'opps_of_owner')
  if (rd.who === 'opps' && /^(?:and )?each other player loses?\b/.test(String(w).trim()) && /\bits owner [a-z ]+ and each other player loses?\b/.test(lc(at))) rd.who = 'opps_of_owner';
  // T118: "At the beginning of each opponent's upkeep, if that player has one or fewer cards in hand, they lose 2 life" (Bandit's
  // Talent): "they" is the player whose turn / event fired it (603.2), not every opponent (the data's each_opponent: both lost)
  if (rd.who === 'opps' && !e.text && /^(?:then )?(?:they|that player|he or she) loses?\b/.test(String(w).trim()) && a && a.trigger && /^(?:opponent|each_opponent|any)$/.test(String(a.trigger.controller_scope || ''))) rd.who = 'that';
  // mix1034 g005 (Havoc Festival: "At the beginning of each player's upkeep, that player loses half their life, rounded up", filed as
  // each player with no words of its own): every player lost half on every upkeep; "that player" is the one whose step it is
  if (rd.who === 'all' && !e.text && /^(?:then )?that player loses?\b/.test(String(w).trim()) && a && a.trigger && a.trigger.controller_scope === 'any' && require('./that_player').stepSays(e, a)) rd.who = 'that';
  // e3e415 (Rix Maadi Guildmage): "Target player who lost life this turn loses 1 life.": the data's condition is the target's own
  // qualifier, only a player who lost life this turn may be targeted (effects.js chosenPlayer lostOnly)
  if (rd.who === 'aim' && /^target player who lost life this turn\.?$/i.test(String((e && e.condition && e.condition.text) || '').trim())) { rd.lostOnly = true; rd.condRead = true; }
  const p = G.partOfLife(f, at) || G.partOfLife(w, at); if (p) { if (p.unread) { rd.unread = p.unread; return rd; } Object.assign(rd, p); }
  // T27: "… loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card" (Perforating
  // Artist, Starseer Mentor, Torment of Scarabs): either way out, the player who would lose the life chooses (Table#punishInstead).
  // (The discard-only reading below used to take these, and the sacrifice was never offered.)
  if ((m = /\bunless (?:they|that player|he or she|its controller) sacrifices? (a|an|one|another) (other )?(nonland permanent|permanent|creature|artifact)(?: of their choice)? or discards? (a|an|one) cards?\b/.exec(w))) {
    rd.unlessEither = { sac: { n: 1, what: m[3], other: m[1] === 'another' || !!m[2] }, discard: numOf(m[4]) };
    const ct = String((e && e.condition && e.condition.text) || '').trim().toLowerCase();
    if (/^unless (?:they|that player|he or she|its controller) sacrifices? /.test(ct)) rd.condRead = true;
  }
  // T326 (Remorseless Punishment): "… loses 5 life unless that player discards two cards or sacrifices a creature or planeswalker of
  // their choice. Repeat this process once.": either way out (Table#punishInstead); the repeat is the second lose_life, the same condition
  else if ((m = /^unless (?:they|that player) discards? (a|an|one|two|three) cards? or sacrifices? (a|an) (creature or planeswalker|creature|nonland permanent|permanent)(?: of their choice)?\.?$/.exec(String((e && e.condition && e.condition.text) || '').trim().toLowerCase()))) {
    rd.unlessEither = { sac: { n: 1, what: m[3], other: false }, discard: numOf(m[1]) }; rd.condRead = true; delete rd.unlessDiscard;
  }
  // "… loses 3 life unless they discard a card" (each player chooses: Game#oppDiscardsInstead)
  else if ((m = /\bunless (?:they|that player|he or she) [a-z ,]*?discards? (a|an|one|two|three|\d+) cards?\b/.exec(w))) {
    rd.unlessDiscard = numOf(m[1]);
    // T5: the effect's own condition says how many when the ability has two of them ("… unless they discard a card. If you're
    // the monarch, instead … loses 6 life unless they discard two cards", Court of Ambition): that one, and it is this reading
    const cm = /^unless (?:they|that player|he or she) discards? (a|an|one|two|three|\d+) cards?\.?$/.exec(String((e && e.condition && e.condition.text) || '').trim().toLowerCase());
    if (cm) { rd.unlessDiscard = numOf(cm[1]); rd.condRead = true; }
  }
  // "… unless they sacrifice that many permanents / a creature of their choice" (Archfiend of Spite, Tomb Blade): Table#sacInstead
  // tw (Tomb of Annihilation, Sandfall Cell: "Each player loses 2 life unless they sacrifice a creature, artifact, or land of their
  // choice"): one permanent of any of those kinds (Table#sacInstead, kinds split on '|'); the condition is this reading
  else if ((m = /\bunless (?:they|that player) sacrifices? an? ((?:creature|artifact|land|enchantment|planeswalker)(?:, (?:creature|artifact|land|enchantment|planeswalker))*,? or (?:creature|artifact|land|enchantment|planeswalker)) of their choice$/.exec(w.trim().replace(/\.$/, '')))) {
    rd.unlessSac = { n: 1, what: m[1].split(/,? or |, /).join('|') };
    if (/^unless (?:they|that player) sacrifices? an? [a-z, ]+ of their choice$/.test(String((e && e.condition && e.condition.text) || '').trim().toLowerCase())) rd.condRead = true;
  }
  else if ((m = /\bunless (?:they|that player|he or she|its controller) sacrifices? (that many|a|an|one|two|three|\d+) ((?:nontoken )?(?:permanents?|creatures?|artifacts?|lands?))(?: of their choice)?\b/.exec(w))) rd.unlessSac = { n: m[1] === 'that many' ? 'same' : numOf(m[1]), what: m[2].replace(/s$/, '') };   // (T326: 'nontoken creature', Bellowing Mauler: Table#sacInstead)
  // T326 batch K (Withercrown's granted "At the beginning of your upkeep, you lose 1 life unless you sacrifice this creature"): the
  // way out is that very permanent (effects.js lifeOp: Table#punishInstead with sac.only the source)
  else if (/^you lose \w+ life unless you sacrifice (?:this (?:creature|permanent|artifact|enchantment)|~)$/.test(w.trim().replace(/\.$/, ''))) {
    rd.unlessEither = { sac: { n: 1, what: 'self', other: false }, discard: 0 };
    if (/^unless you sacrifice (?:this (?:creature|permanent|artifact|enchantment)|~)\.?$/.test(String((e && e.condition && e.condition.text) || '').trim().toLowerCase())) rd.condRead = true;
  }
  else if (/\bunless (?:they|that player|he or she|its controller|you) (?:sacrifices?|exiles?|returns?|puts?|reveals?|has|have)\b/.test(w)) rd.unread = 'unless: ' + w.slice(w.indexOf('unless'), w.indexOf('unless') + 60);
  // A condition on each player it names, judged as it resolves (lifeOp): `oppIf` = { didntDiscard: { nonland } } "each
  // opponent who didn't discard a nonland card this way" (Kroxa; the discard before it records ctx.discardedBy), { poisonMin }
  // "each opponent who has three or more poison counters" (Phyrexian Atlas, Feed the Infection), { notControls: type }
  // "each opponent who doesn't control an Elf" (Thornbow Archer)
  if (!rd.unread) {
    if ((m = /\beach (?:opponent|player) who didn'?t discard an? (nonland |creature )?card this way\b/.exec(w))) rd.oppIf = { didntDiscard: { nonland: m[1] === 'nonland ', type: m[1] === 'creature ' ? 'creature' : null } };
    // "Each player may discard a card. Each player who doesn't loses 3 life" (The Death of Gwen Stacy): didn't discard at all
    else if (/\beach (?:player|opponent) who doesn'?t loses\b/.test(w) && /\bmay discard an? card\. each (?:player|opponent) who doesn'?t\b/.test(lc(at))) rd.oppIf = { didntDiscard: { any: true } };
    // T185: "Each opponent may sacrifice a nontoken creature of their choice. Each opponent who doesn't loses 2 life …" (Fandaniel):
    // didn't sacrifice (the sacrifice before it records ctx.sacrificedBy)
    else if (/\beach (?:player|opponent) who doesn'?t loses\b/.test(w) && /\beach (player|opponent) may sacrifice an? [a-z ]+?(?: of their choice)?\. each \1 who doesn'?t loses\b/.test(lc(at))) rd.oppIf = { didntSac: true };
    // e2 (Wernog, Rider's Chaplain): "each opponent may investigate. Each opponent who doesn't loses 1 life": didn't (ctx.madeBy)
    else if (/\beach opponent who doesn'?t loses\b/.test(w) && /\beach opponent may investigate\. each opponent who doesn'?t loses\b/.test(lc(at))) rd.oppIf = { didntMake: true };
    else if ((m = /\beach opponent who has (one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more poison counters\b/.exec(w))) rd.oppIf = { poisonMin: numOf(m[1]) };
    else if ((m = /\beach opponent who doesn'?t control an? ([a-z]+)\b/.exec(w)) && !/\b(?:card|permanent)$/.test(m[1])) rd.oppIf = { notControls: m[1] };
    // T344: "each opponent who voted for a choice you didn't vote for loses 2 life" (Grudge Keeper, after a vote: read/vote.js)
    else if (/\beach opponent who voted for a choice you (?:didn'?t vote|voted) for loses\b/.test(w)) rd.oppIf = { voted: require('./vote').votedWords(w) };
    // T326: "Each player who discarded a card with the greatest mana value among cards discarded this way loses life equal to that
    // mana value" (Scythe Specter): the discard before it records ctx.discardedBy; the amount is that greatest mana value
    else if (/^each player who discarded a card with the greatest mana value among cards discarded this way loses life equal to that mana value$/.test(w.trim().replace(/\.$/, ''))) { rd.oppIf = { discMaxMv: true }; rd.amount = 'disc_max_mv'; }
    // T326: "each opponent dealt combat damage this game by a creature named Gollum, Obsessed Stalker loses …" (Gollum): who was
    // hit by a creature with that name (Game combat damage records you.combatHitNames)
    else if ((m = /\beach opponent dealt combat damage this game by a creature named (~|[a-z0-9][a-z0-9 ,'-]*?) loses\b/.exec(w))) rd.oppIf = { hitByName: m[1] === '~' ? lc((def && def.name) || '') : m[1] };
    // T326 (Creeping Dread): "Each opponent who discarded a card that shares a card type with the card you discarded loses 3 life":
    // the discard before it records ctx.discardedBy (your card and theirs)
    else if (/\beach opponent who discarded a card that shares a card type with the card you discarded loses\b/.test(w)) rd.oppIf = { discShareYours: true };
    // e3e415 (Grim Reminder): "Search your library for a nonland card and reveal it. Each opponent who cast a spell this turn with the
    // same name as that card loses 6 life.": the card the search revealed (ctx.revealed), a spell of that name cast this turn (Game castTid)
    else if (/\beach opponent who cast a spell this turn with the same name as that card\b/.test(w) || /^each opponent who cast a spell this turn with the same name as that card\.?$/.test(lc(e.condition && e.condition.text).trim())) rd.oppIf = { castFoundName: true };
    if (rd.oppIf) { rd.condRead = true; return rd; }   // the effect's own condition is this one (lifeOp judges it per player)
  }
  // "each opponent who doesn't loses 2 life", "the attacking player loses 1 life", "high bidder", "they each"
  if (/\b(?:who (?:doesn't|didn't|does|did|discarded|has|hasn't|attacked)|the attacking player|high bidder|bid|they each|you each)\b/.test(w) && !rd.unread) {
    // "each opponent with no cards in hand loses 10 life" is a condition the data holds (Tinybones): not these
    rd.unread = 'which players: ' + w.slice(0, 60);
  }
  // T326 batch K (Brood of Cockroaches): "When …, at the beginning of the next end step, you lose 1 life and …": the whole
  // ability waits for that end step (effects.js run LATER_NEXT), the loss with it
  if (/^(?:when|whenever) [^.]*?, at the beginning of the next end step, /.test(lc(at)) && /^(?:at the beginning of the next end step, )?you lose \w+ life$/.test(w.trim().replace(/\.$/, ''))) return rd;
  // t326 (Nafs Asp, Glass Asp): "that player loses N life at the beginning of their next draw step unless they pay {M} before that step":
  // a delayed trigger at that player's next draw step, the payment asked then (effects.js runList, as Sabertooth Cobra's upkeep)
  if (/^whenever [^.]*?deals (?:combat )?damage to a player, that player loses \w+ life at the beginning of their next draw step unless they pay \{\d+\} before that (?:draw )?step\.?$/.test(lc(at).trim())) { rd.drawTax = true; rd.condRead = true; return rd; }
  if (/\bat the beginning of (?:the|their|your|its controller's) next\b/.test(w) && !rd.unread) rd.unread = 'delayed loss: ' + w.slice(0, 60);
  return rd;
}
function sibling(a, e, op, test) { for (const x of (a && a.effects) || []) if (x && x !== e && x.op === op && test(x)) return x; return null; }

module.exports = { read, parse: def => G.parse(def) };
