#!/usr/bin/env node
'use strict';
// Part test T140 (12 Dec): condition wordings that were the ONLY thing between a card and "verified" (words:condition),
// each now read by one general rule and played on the three-seat table of scripts/sim-seat-harness.js: every row three
// times (the actor on me, op, op2; "d" is the next seat, "e" the third) with the same exact outcome; rows name which seat's
// card moved where, and the seats that must not be touched.
// Card rows + IR: scripts/fixtures/parts/t140-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t140-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const MANY = ['Ondu Cleric', 'Elite Vanguard'];
const ALL = cards.map(c => c.name).filter(n => !['Forest', 'Island', 'Swamp', 'Mountain', 'Plains', 'Grizzly Bears'].includes(n)).map(n => (MANY.includes(n) ? n + ' x4' : n));
const where = (H, s, n) => { for (const zn of ['battlefield', 'graveyard', 'exile', 'hand', 'library']) if (H.find(s + ':' + n, [zn])) return zn; return 'gone'; };
const toks = (H, a, d) => [a, d, NX[d]].map(s => H.G(s).bf.filter(x => x.isToken).map(x => x.def.name).sort().join('/') || 'none').join(',');
const ctr = (H, s, n, k) => { const o = H.ref(s + ':' + n).o; return o ? ((o.counters || {})[k || '+1/+1'] || 0) : 'gone'; };

// the object's stat against a count / the sacrificed creature (read/branch.js stat_q, sac_stat_q; filter.js)
const agadeem = (H, a, d, allies) => { for (let i = 0; i < allies; i++) H.put(a + ':Ondu Cleric'); H.put(a + ':Agadeem Occultist'); H.put(d + ':Hill Giant', 'graveyard'); H.ref(a + ':Agadeem Occultist').o.sick = false; H.activate(a + ':Agadeem Occultist', 0, { aim: d + ':Hill Giant' }); const o = H.find(a + ':Hill Giant', ['battlefield']); return 'giant ' + (o ? 'on ' + a + "'s battlefield" : 'in ' + d + "'s " + where(H, d, 'Hill Giant')); };
const unified = (H, a, d, sold) => { for (let i = 0; i < sold; i++) H.put(NX[d] + ':Elite Vanguard'); H.put(d + ':Hill Giant'); H.ref(d + ':Hill Giant').o.attacking = true; H.cast(a + ':Unified Strike', { aim: d + ':Hill Giant' }); return 'giant ' + where(H, d, 'Hill Giant'); };
const plea = (H, a, d, sac) => { H.put(a + ':' + sac); H.put(a + ':Hill Giant', 'graveyard'); H.cast(a + ':Desperate Plea', { aim: a + ':Hill Giant' }); return 'giant ' + where(H, a, 'Hill Giant'); };
const obscura = (H, a, d, n, sp) => { H.put(a + ':Obscura Ascendancy'); const o = H.ref(a + ':Obscura Ascendancy').o; o.counters = o.counters || {}; if (n) o.counters.soul = n; H.cast(a + ':' + sp); return 'soul ' + (o.counters.soul || 0) + ' toks ' + toks(H, a, d); };
// "Whenever you scry / surveil" filed as the trigger's condition (game.js restatedCond)
const scry = (H, a, d, n, sp, caster) => { H.put(a + ':' + n); const L0 = [a, d, NX[d]].map(s => H.G(s).you.life); H.cast((caster || a) + ':' + sp, { pool: ['U', 'U', 'U', 'C', 'C'] }); const o = H.ref(a + ':' + n).o; return H.pt(a + ':' + n) + ' fs ' + H.G(a).hasKw(o, 'first strike') + ' dl ' + [a, d, NX[d]].map((s, i) => H.G(s).you.life - L0[i]).join(','); };
// "you may pay <cost> any number of times. When you pay this cost one or more times, ..." (effects.js PAID_TIMES)
const adv = (H, a, d, n, mana) => { H.put(a + ':Elite Vanguard'); H.cast(a + ':' + n, { pool: String(mana).split('') }); return ctr(H, a, n, /Intrepid/.test(n) ? 'valor' : '+1/+1') + ' vanguard ' + H.pt(a + ':Elite Vanguard') + ' toks ' + toks(H, a, d); };
// power against this creature named by its name (read/branch.js pt_self)
const ptself = (H, a, d, host, entr) => { H.put(a + ':' + host); H.cast(a + ':' + entr); return 'host ' + ctr(H, a, host) + ' new ' + ctr(H, a, entr) + ' others ' + [d, NX[d]].map(s => H.G(s).bf.length).join(','); };

const ROWS = [
  ['Agadeem Occultist: 4 Allies, the mv-4 card returns under the activator', (H, a, d) => agadeem(H, a, d, 3), a => "giant on " + a + "'s battlefield"],
  ['Agadeem Occultist: 3 Allies, the mv-4 card stays', (H, a, d) => agadeem(H, a, d, 2), (a, d) => "giant in " + d + "'s graveyard"],
  ["Unified Strike: 3 Soldiers (the third seat's) count, the 3-power attacker exiled", (H, a, d) => unified(H, a, d, 3), () => 'giant exile'],
  ['Unified Strike: 1 Soldier, the attacker stays', (H, a, d) => unified(H, a, d, 1), () => 'giant battlefield'],
  ['Desperate Plea: a 6-power creature sacrificed, the 3-power card returns', (H, a, d) => plea(H, a, d, 'Colossal Dreadmaw'), () => 'giant battlefield'],
  ['Desperate Plea: a 1-power creature sacrificed, the 3-power card stays', (H, a, d) => plea(H, a, d, 'Llanowar Elves'), () => 'giant graveyard'],
  ['Obscura Ascendancy: 0 counters, a mv-1 spell, a counter and a Spirit', (H, a, d) => obscura(H, a, d, 0, 'Opt'), () => 'soul 1 toks Spirit,none,none'],
  ['Obscura Ascendancy: 1 counter, a mv-1 spell, nothing', (H, a, d) => obscura(H, a, d, 1, 'Opt'), () => 'soul 1 toks none,none,none'],
  ['Obscura Ascendancy: 2 counters, a mv-3 spell, a counter and a Spirit', (H, a, d) => obscura(H, a, d, 2, 'Divination'), () => 'soul 3 toks Spirit,none,none'],
  ['Flamespeaker Adept: its controller scries, +2/+0 and first strike', (H, a, d) => scry(H, a, d, 'Flamespeaker Adept', 'Opt'), () => '4/3 fs true dl 0,0,0'],
  ['Flamespeaker Adept: its controller surveils, nothing', (H, a, d) => scry(H, a, d, 'Flamespeaker Adept', 'Consider'), () => '2/3 fs false dl 0,0,0'],
  ['Flamespeaker Adept: the next seat scries, nothing', (H, a, d) => scry(H, a, d, 'Flamespeaker Adept', 'Opt', d), () => '2/3 fs false dl 0,0,0'],
  ['Nimrodel Watcher: its controller scries, +1/+0', (H, a, d) => scry(H, a, d, 'Nimrodel Watcher', 'Opt'), () => '3/1 fs false dl 0,0,0'],
  ['Knowledge and Power: its controller scries, pays {2}, 2 damage to the next seat', (H, a, d) => scry(H, a, d, 'Knowledge and Power', 'Opt'), () => '0/0 fs false dl 0,-2,0'],
  ['Thoughtbound Phantasm: its controller surveils, a counter', (H, a, d) => scry(H, a, d, 'Thoughtbound Phantasm', 'Consider'), () => '3/3 fs false dl 0,0,0'],
  ['Thoughtbound Phantasm: its controller scries, nothing', (H, a, d) => scry(H, a, d, 'Thoughtbound Phantasm', 'Opt'), () => '2/2 fs false dl 0,0,0'],
  ['Intrepid Adversary: {1}{W} paid three times, three valor counters, its Vanguard +3/+3', (H, a, d) => adv(H, a, d, 'Intrepid Adversary', 'WWWWWWCC'), () => '3 vanguard 5/4 toks none,none,none'],
  ['Intrepid Adversary: no mana left, no payment, nothing', (H, a, d) => adv(H, a, d, 'Intrepid Adversary', 'WC'), () => '0 vanguard 2/1 toks none,none,none'],
  ['Tainted Adversary: {2}{B} paid three times, three counters and six Zombies for its controller', (H, a, d) => adv(H, a, d, 'Tainted Adversary', 'BBBBBBCCCCCC'), () => '3 vanguard 2/1 toks Zombie/Zombie/Zombie/Zombie/Zombie/Zombie,none,none'],
  ['Shelinda: a smaller creature enters, the counter on it', (H, a, d) => ptself(H, a, d, 'Shelinda, Yevon Acolyte', 'Llanowar Elves'), () => 'host 0 new 1 others 0,0'],
  ['Shelinda: a bigger creature enters, the counter on Shelinda', (H, a, d) => ptself(H, a, d, 'Shelinda, Yevon Acolyte', 'Colossal Dreadmaw'), () => 'host 1 new 0 others 0,0'],
  ['Yorvo: a small green creature, one counter', (H, a, d) => ptself(H, a, d, 'Yorvo, Lord of Garenbrig', 'Llanowar Elves'), () => 'host 5 new 0 others 0,0'],
  ['Yorvo: a green creature bigger than Yorvo, two counters', (H, a, d) => ptself(H, a, d, 'Yorvo, Lord of Garenbrig', 'Colossal Dreadmaw'), () => 'host 6 new 0 others 0,0'],
  ['Ensign Harry Kim: an equal-power creature, nothing', (H, a, d) => ptself(H, a, d, 'Ensign Harry Kim, Operations', 'Llanowar Elves'), () => 'host 0 new 0 others 0,0'],
  ['Ensign Harry Kim: a bigger creature, a counter', (H, a, d) => ptself(H, a, d, 'Ensign Harry Kim, Operations', 'Colossal Dreadmaw'), () => 'host 1 new 0 others 0,0'],
];
let fails = 0;
for (const [name, act, wantF] of ROWS) {
  for (const a of S) {
    const d = NX[a];
    const want = wantF(a, d);
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, d));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (err) { got = 'ERR ' + err.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [actor ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
// the person's seat: "how many times" is asked (pay_times), and the answer is what is paid
{
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards });
  H.ans.pay_times = 1; H.put('me:Elite Vanguard'); H.cast('me:Intrepid Adversary', { pool: 'WWWWWWCC'.split('') });
  const got = ctr(H, 'me', 'Intrepid Adversary', 'valor') + ' asked ' + H.asked.some(q => /^pay_times: Intrepid Adversary: pay \{1\}\{W\} how many times\? \(up to 3/.test(q));
  if (got !== '1 asked true') { fails++; console.log('FAIL Intrepid Adversary, the person answers 1\n  want: 1 asked true\n  got:  ' + got + ' ' + H.asked.join(' | ')); }
}
console.log(`sim-part-t140: ${ROWS.length} rows x 3 seats + 1 person row, ${fails} failures`);
process.exit(fails ? 1 : 0);
