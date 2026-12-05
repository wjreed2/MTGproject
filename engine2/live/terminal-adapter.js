'use strict';
// engine2/live — a terminal table: prints every operation one line at a time with a pause, asks
// the human's prompts on the console, and turns typed commands into inward events. The human's
// own cards live in a HumanTable (the terminal is their physical table). For runLive (async).
//
// Typed on your turn (names may be abbreviated; "#3" picks by number from the last list shown):
//   hand | board | help
//   play <land>                       cast <card> [-> <target>, <target>]      activate <card> [what it does]
//   attack <creature>, <creature> -> <player>   (attack all -> <player>; groups separated by ';')
//   kill | exile | bounce <AI permanent>        (you removed it: "I Swords Krenko")
//   draw [n] | discard <card> | sac <own permanent> | tap <own permanent> | untap <own permanent>
//   token <name> [p/t]                life <n> | life <player> <n>             pass | concede

const readline = require('readline');
const { HumanTable } = require('./human-table');
const { emptyModel, applyOp } = require('./protocol');
const { makeScriptedHuman } = require('./fake-adapter');
const { mulberry32 } = require('../sim/run');

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * @param {object} snapshot the human's deck
 * @param {object} opts { seat, seed, paceMs (pause per unit of op weight, default 350), input, output, auto (a scripted human plays, you watch) }
 */
function makeTerminalAdapter(snapshot, opts) {
  const o = Object.assign({ seed: 1, paceMs: 350, input: process.stdin, output: process.stdout, auto: false }, opts);
  const out = s => o.output.write(s + '\n');
  const bot = o.auto ? makeScriptedHuman(snapshot, { seat: o.seat, seed: o.seed }) : null;
  const table = bot ? bot.table : new HumanTable(snapshot, { seat: o.seat, rng: mulberry32(o.seed * 31 + 7) });
  const model = bot ? bot.model : emptyModel();
  // Input: a queue of lines, so piped (scripted) input works as well as a keyboard.
  const lines = [], waiting = [];
  let eof = false, lastList = [];
  if (!bot) {
    const rl = readline.createInterface({ input: o.input, terminal: false });
    rl.on('line', l => { if (waiting.length) waiting.shift()(l); else lines.push(l); });
    rl.on('close', () => { eof = true; while (waiting.length) waiting.shift()(null); });
  }
  const ask = async q => {
    o.output.write(q);
    const l = lines.length ? lines.shift() : eof ? null : await new Promise(r => waiting.push(r));
    if (l == null) { out('(input ended)'); return null; }
    if (!o.output.isTTY) out(l);                  // echo scripted input so a transcript reads like a session
    return l.trim();
  };
  const who = s => (s === o.seat ? 'you' : ((model.seats[s] && model.seats[s].name) || 'seat ' + (s + 1)).split(',')[0]);
  const players = () => model.seats.filter(s => s && !s.human && !s.eliminated);
  const findPlayer = t => { t = String(t || '').trim().toLowerCase(); if (/^\d$/.test(t)) return players().find(s => s.seat === +t - 1) || null; return players().find(s => s.name.toLowerCase().startsWith(t)) || players().find(s => s.name.toLowerCase().includes(t)) || null; };
  const pickFrom = (list, t, nameOf) => {
    t = String(t || '').trim().toLowerCase();
    if (!t) return null;
    const m = /^#?(\d+)$/.exec(t);
    if (m && list[+m[1] - 1]) return list[+m[1] - 1];
    return list.find(x => nameOf(x).toLowerCase() === t) || list.find(x => nameOf(x).toLowerCase().startsWith(t)) || list.find(x => nameOf(x).toLowerCase().includes(t)) || null;
  };
  const aiPermanents = () => { const r = []; for (const s of players()) for (const [k, c] of s.zones.battlefield) r.push({ key: k, name: c.name, seat: s.seat, tapped: c.tapped }); return r; };
  const showHand = () => { lastList = table.inZone('hand'); out('  Your hand: ' + (lastList.map((c, i) => `#${i + 1} ${c.name}${c.isLand ? ' (land)' : ' (' + c.mv + ')'}`).join(', ') || 'empty')); };
  const showBoard = () => {
    for (const s of model.seats) {
      if (!s) continue;
      if (s.human) {
        const bf = table.inZone('battlefield').map(c => c.name + (c.token ? ' token' : '') + (c.tapped ? ' (T)' : '') + (Object.keys(c.counters).length ? ' [' + Object.entries(c.counters).map(([k, n]) => n + ' ' + k).join(', ') + ']' : ''));
        out(`  You — life ${table.life}${table.poison ? ', poison ' + table.poison : ''}, hand ${table.z.hand.length}, library ${table.z.library.length}, graveyard ${table.z.graveyard.length}: ${bf.join(', ') || 'no permanents'}`);
        continue;
      }
      if (s.eliminated) { out(`  ${s.name} — out`); continue; }
      const bf = [...s.zones.battlefield.values()].map(c => c.name + (c.token ? ' token' : '') + (c.tapped ? ' (T)' : '') + (Object.keys(c.counters || {}).length ? ' [' + Object.entries(c.counters).map(([k, n]) => n + ' ' + k).join(', ') + ']' : ''));
      out(`  ${s.seat + 1}. ${s.name} — life ${s.life}${s.poison ? ', poison ' + s.poison : ''}, hand ${s.hand}, library ${s.library}, graveyard ${s.zones.graveyard.size}: ${summ(bf) || 'no permanents'}`);
    }
  };
  const HELP = [
    'On your turn:  play <land> · cast <card> [-> <target>] · attack <creature>, … -> <player> (attack all -> <player>) · activate <card> [text]',
    '               kill|exile|bounce <their permanent> · draw [n] · discard <card> · sac <yours> · tap|untap <yours> · token <name> [p/t]',
    '               life <n> · life <player> <n> · hand · board · pass · concede          (names may be abbreviated; #n picks from the last list)',
  ];

  const A = {
    table, model,
    attach() {},
    async emit(op) {
      if (bot) bot.emit(op); else { applyOp(model, op); table.applyOp(op); if (op.type === 'game_start') table.start(); }
      const mine = (op.seat === o.seat || op.toSeat === o.seat) && !op.echo && op.type !== 'turn' && op.type !== 'say';
      if (op.type === 'turn') {
        out('');
        out(`═══ ${op.text} ═══`);
        if (op.seat === o.seat && !bot) {
          table.untapAll();
          const before = table.z.hand.length; table.draw(1);
          out(`  You untap${table.z.hand.length > before ? ' and draw ' + table.inZone('hand')[table.z.hand.length - 1].name : ''}.`);
          showBoard(); showHand();
          A.pendingBoard = true;
        }
      } else if (op.type === 'game_start') { out(op.text); if (!bot) { showHand(); out(HELP.join('\n')); } }
      else if (op.type === 'game_over') out(`\n*** ${op.text} ***`);
      else out(`${mine ? '  ! ' : op.type === 'say' ? '    ' : '  » '}${op.text}${op.echo ? '  (done at the table)' : ''}`);
      if (o.paceMs && op.weight && !op.echo) await sleep(op.weight * o.paceMs);
    },
    async ask(p) {
      if (bot) { const a = bot.ask(p); out(`  ? ${p.text}\n    → ${JSON.stringify(a)}`); return a; }
      out(`  ? ${p.text}`);
      switch (p.kind) {
        case 'blocks': {
          p.attackers.forEach((a, i) => out(`      attacker ${i + 1}: ${a.name} ${a.power}/${a.toughness}${a.keywords.length ? ' (' + a.keywords.join(', ') + ')' : ''}`));
          p.blockers.forEach((b, i) => out(`      your ${i + 1}: ${b.name} ${b.power}/${b.toughness}`));
          const l = await ask('    blocks ("1=2" attacker 1 blocked by your 2, "1=2+3, 2=1", or enter for none) > ');
          const blocks = [];
          for (const part of String(l || '').split(/[,;]/)) {
            const m = /^\s*(\S+)\s*=\s*(.+)$/.exec(part);
            if (!m) continue;
            const a = pickFrom(p.attackers, m[1], x => x.name); if (!a) continue;
            const bl = m[2].split('+').map(t => pickFrom(p.blockers, t, x => x.name)).filter(Boolean);
            if (bl.length) blocks.push({ attacker: a.key, blockers: bl.map(b => b.ext || b.key) });
          }
          return { blocks };
        }
        case 'sacrifice': {
          p.options.forEach((x, i) => out(`      ${i + 1}: ${x.name}`));
          const l = await ask(`    sacrifice which? > `);
          const picks = String(l || '').split(/[,;]/).map(t => pickFrom(p.options, t, x => x.name)).filter(Boolean);
          return { choose: picks.map(x => x.ext || x.key) };
        }
        case 'discard': {
          showHand();
          const l = await ask(`    discard which ${p.n === 1 ? 'card' : p.n + ' cards'}? > `);
          const hand = table.inZone('hand');
          const picks = String(l || '').split(/[,;]/).map(t => pickFrom(hand, t, c => c.name)).filter(Boolean).slice(0, p.n);
          return { cards: picks.map(c => ({ id: c.id, name: c.name })) };
        }
        case 'pay': { const l = await ask('    pay? (y/n) > '); const y = /^y/i.test(l || ''); if (y) table.tapLands(p.amount); return { pay: y }; }
        case 'discard_or_life': { const l = await ask('    (d)iscard or lose (l)ife? > '); return { discard: /^d/i.test(l || '') }; }
        case 'respond': { const l = await ask('    respond? (y/n) > '); return { respond: /^y/i.test(l || '') }; }
        default: return null;
      }
    },
    async next(ctx) {
      if (bot) { const e = bot.next(ctx); if (e.type !== 'board') out(`  (you) ${JSON.stringify(e).slice(0, 160)}`); return e; }
      if (A.pendingBoard) { A.pendingBoard = false; return table.board(); }
      for (;;) {
        const l = await ask(ctx.kind === 'respond' ? '  respond> (cast <card> [-> target] · done) ' : `  turn ${ctx.round}> `);
        if (l == null) return { type: ctx.kind === 'respond' ? 'done' : 'pass' };
        const ev = command(l, ctx);
        if (ev) return ev;
      }
    },
  };
  function command(l, ctx) {
    const m = /^(\S+)\s*(.*)$/.exec(l);
    if (!m) return null;
    const verb = m[1].toLowerCase(), rest = m[2].trim();
    const own = z => table.inZone(z);
    switch (verb) {
      case 'help': case '?': out(HELP.join('\n')); return null;
      case 'hand': case 'h': showHand(); return null;
      case 'board': case 'b': showBoard(); return null;
      case 'pass': case 'end': case 'p': return { type: ctx.kind === 'respond' ? 'done' : 'pass' };
      case 'done': return { type: 'done' };
      case 'concede': return { type: 'concede' };
      case 'play': case 'land': {
        const c = pickFrom(own('hand').filter(x => x.isLand), rest, x => x.name) || pickFrom(own('hand'), rest, x => x.name);
        if (!c) { out('    no such card in your hand'); return null; }
        return table.playLand(c);
      }
      case 'cast': {
        const [what, tg] = rest.split(/\s*->\s*/);
        const c = pickFrom(own('hand').concat(own('command')), what, x => x.name);
        if (!c) { out('    no such card in your hand or command zone'); return null; }
        const targets = [];
        for (const t of String(tg || '').split(',').filter(s => s.trim())) { const p = pickFrom(aiPermanents(), t, x => x.name); if (p) targets.push(p.key); else out(`    (no permanent "${t.trim()}" at the table — cast without that target)`); }
        return table.cast(c, targets);
      }
      case 'attack': {
        const list = [];
        for (const group of rest.split(';')) {
          const [cs, pl] = group.split(/\s*->\s*/);
          const p = findPlayer(pl);
          if (!p) { out(`    who? (${players().map(s => (s.seat + 1) + '. ' + s.name).join(', ')})`); return null; }
          const able = own('battlefield').filter(c => table.canAttack(c) || (c.isCreature && !c.tapped));
          const picks = /^all$/i.test((cs || '').trim()) ? able.filter(c => table.canAttack(c)) : String(cs || '').split(',').map(t => pickFrom(able, t, x => x.name)).filter(Boolean);
          for (const c of picks) if (!list.some(x => x.card.id === c.id)) list.push({ card: table.ref(c), seat: p.seat });
        }
        if (!list.length) { out('    no creatures that can attack'); return null; }
        return table.attack(list);
      }
      case 'activate': { const [nm, ...txt] = rest.split(/\s*:\s*|\s+-\s+/); const c = pickFrom(own('battlefield'), nm, x => x.name); return { type: 'activate', card: c ? table.ref(c) : { name: nm }, text: txt.join(': ') || undefined }; }
      case 'kill': case 'destroy': case 'exile': case 'bounce': {
        const p = pickFrom(aiPermanents(), rest, x => x.name);
        if (!p) { out('    no such permanent at the table'); return null; }
        return { type: 'ai_card', key: p.key, to: verb === 'exile' ? 'exile' : verb === 'bounce' ? 'hand' : 'graveyard' };
      }
      case 'draw': table.draw(Math.max(1, +rest || 1)); showHand(); return table.board();
      case 'discard': { const c = pickFrom(own('hand'), rest, x => x.name); if (!c) return null; table.put(c.id, 'graveyard'); return table.board(); }
      case 'sac': case 'die': { const c = pickFrom(own('battlefield'), rest, x => x.name); if (!c) return null; table.put(c.id, c.commander ? 'command' : 'graveyard'); return table.board(); }
      case 'tap': case 'untap': { const c = pickFrom(own('battlefield'), rest, x => x.name); if (!c) return null; c.tapped = verb === 'tap'; return table.board(); }
      case 'token': {
        const mm = /^(.*?)(?:\s+(\d+\/\d+))?$/.exec(rest);
        const c = table.make({ name: mm[1] || 'Token', typeLine: 'Token Creature — ' + (mm[1] || 'Token'), pt: mm[2] || null, token: true });
        table.z.battlefield.push(c.id); c.zone = 'battlefield'; c.entered = table.round;
        return table.board();
      }
      case 'life': {
        const parts = rest.split(/\s+/);
        if (parts.length >= 2) { const p = findPlayer(parts.slice(0, -1).join(' ')); if (p) return { type: 'set_life', seat: p.seat, life: +parts[parts.length - 1] }; out('    who?'); return null; }
        table.life = +parts[0]; return table.board();
      }
      default: out(`    ? "${verb}" — type help`); return null;
    }
  }
  return A;
}
function summ(names) { const m = new Map(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', '); }

module.exports = { makeTerminalAdapter };
