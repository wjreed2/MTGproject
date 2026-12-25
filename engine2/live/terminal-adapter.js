'use strict';
// engine2/live — a terminal table. Prints every operation one line at a time with a pause, shows
// the person's legal actions, asks every prompt on the console, and turns typed commands into
// intents. The engine runs the rules for the person's seat: the terminal only says what they want.
// For runLive (asynchronous); piped input works as well as a keyboard (one answer per line; when
// the input runs out every question takes its default).
//
// On your turn and in a priority window (names may be abbreviated; a bare number picks from the
// last numbered list):
//   <n>                              do legal action n
//   play <land>                      cast <card> [x=N] [kick] [-> <target>, <target>] [tap <source>, <source>]
//   activate <card> [<n>]            crew <vehicle>          tap <land> [W|U|B|R|G|C]   (float mana first)
//   attack                           (then: "1,2 -> b; 3 -> a", "all -> b", "s" for the engine's suggestion)
//   pass | pass turn (pass until end of turn) | hand | board | legal | help | concede
//   by hand (the escape hatch): kill|exile|bounce <their permanent> · life <player> <n> · token <name> [p/t] · done

const readline = require('readline');
const { emptyModel, applyOp } = require('./protocol');
const { makeRandomHuman, makeReasonableHuman } = require('./fake-adapter');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * @param {object} opts { seat, seed, paceMs (pause per unit of op weight, default 350), input, output,
 *                        auto: false | 'reasonable' | 'random' (a scripted person plays your seat, you watch) }
 */
function makeTerminalAdapter(opts) {
  const o = Object.assign({ seed: 1, paceMs: 350, input: process.stdin, output: process.stdout, auto: false }, opts);
  const out = s => o.output.write(s + '\n');
  const bot = o.auto ? (o.auto === 'random' ? makeRandomHuman : makeReasonableHuman)({ seat: o.seat, seed: o.seed }) : null;
  const model = bot ? bot.model : emptyModel();
  let hand = [];
  // Input: a queue of lines, so piped (scripted) input works as well as a keyboard.
  const lines = [], waiting = [];
  let eof = false;
  if (!bot) {
    const rl = readline.createInterface({ input: o.input, terminal: false });
    rl.on('line', l => { if (waiting.length) waiting.shift()(l); else lines.push(l); });
    rl.on('close', () => { eof = true; while (waiting.length) waiting.shift()(null); });
  }
  const read = async q => {
    o.output.write(q);
    const l = lines.length ? lines.shift() : eof ? null : await new Promise(r => waiting.push(r));
    if (l == null) { out('(no input: default)'); return null; }
    if (!o.output.isTTY) out(l);                  // echo scripted input so a transcript reads like a session
    return l.replace(/#.*$/, '').trim();          // "# comments" in a script
  };
  const players = () => model.seats.filter(s => s && !s.eliminated);
  const playerKey = t => {
    t = String(t || '').trim().toLowerCase();
    if (!t) return null;
    if (t === 'me' || t === 'you' || t === 'myself') return 'player:' + o.seat;
    if (/^(seat ?)?\d$/.test(t)) { const s = players().find(x => x.seat === +t.replace(/\D/g, '') - 1); return s ? 'player:' + s.seat : null; }
    const s = players().find(x => x.name.toLowerCase().startsWith(t)) || players().find(x => x.name.toLowerCase().includes(t));
    return s ? 'player:' + s.seat : null;
  };
  const pick = (list, t, nameOf) => {
    t = String(t || '').trim().toLowerCase();
    if (!t) return null;
    const m = /^#?(\d+)$/.exec(t);
    if (m && list[+m[1] - 1]) return list[+m[1] - 1];
    return list.find(x => nameOf(x).toLowerCase() === t) || list.find(x => nameOf(x).toLowerCase().startsWith(t)) || list.find(x => nameOf(x).toLowerCase().includes(t)) || null;
  };
  const permanents = () => { const r = []; for (const s of players()) for (const [k, c] of s.zones.battlefield) r.push({ key: k, name: c.name, seat: s.seat }); return r; };
  /** A target typed by name: "player 2" / a player's name, else a permanent (theirs first), else the name itself. */
  const target = t => {
    const s = String(t).trim();
    const pm = /^(?:player|seat)\s*(\d)$/i.exec(s);
    if (pm) return playerKey(pm[1]);
    const perms = permanents().sort((a, b) => (a.seat === o.seat) - (b.seat === o.seat));
    const p = pick(perms, s, x => x.name);
    if (p) return p.key;
    return playerKey(s) || s;
  };
  const fmt = c => c.name + (c.token ? ' token' : '') + (c.tapped ? ' (T)' : '') + (Object.keys(c.counters || {}).length ? ' [' + Object.entries(c.counters).map(([k, n]) => n + ' ' + k).join(', ') + ']' : '');
  const showHand = () => out('  Your hand: ' + (hand.map(c => c.name).join(', ') || 'empty'));
  const showBoard = () => {
    for (const s of model.seats) {
      if (!s) continue;
      if (s.eliminated) { out(`  ${s.seat + 1}. ${s.name} — out`); continue; }
      const bf = [...s.zones.battlefield.values()].map(fmt);
      out(`  ${s.seat + 1}. ${s.seat === o.seat ? 'You' : s.name} — life ${s.life}${s.poison ? ', poison ' + s.poison : ''}, hand ${s.hand}, library ${s.library}, graveyard ${s.zones.graveyard.size}: ${summ(bf) || 'no permanents'}`);
    }
  };
  const showLegal = legal => {
    if (!legal.length) { out('    (nothing you can do right now but pass)'); return; }
    legal.forEach((a, i) => out(`    ${i + 1}. ${a.label}${a.cost ? '  ' + a.cost : ''}${a.x ? '  (X up to ' + a.x.max + ')' : ''}${a.kicker ? '  (kicker ' + a.kicker + ')' : ''}`));
  };
  let send = null;                                       // session.send, for settings typed at a prompt
  const HELP = [
    '  <n> · play <land> · cast <card> [x=N] [kick] [-> target, …] [tap source, …] · activate <card> [n] · crew <vehicle> · tap <land> [colour]',
    '  stop <step> [mine|theirs] [off] (steps: upkeep draw main1 combat attackers blockers damage main2 end) · stops',
    '  attack · pass · pass turn · hand · board · legal · concede      by hand: kill|exile|bounce <theirs> · life <player> <n> · token <name> [p/t] · done',
  ];
  /** A typed command as an intent (or null: show something and ask again). */
  const parse = (l, ctx) => {
    let m0;
    if (l == null) return { type: ctx.kind === 'manual' ? 'done' : 'pass' };
    if (!l || /^(pass|p|ok|done|d)$/i.test(l)) return { type: ctx.kind === 'manual' ? 'done' : 'pass' };
    if (/^pass (turn|eot|until)/i.test(l)) return { type: 'pass', until: 'end_of_turn' };
    if (/^help$/i.test(l)) { out(HELP.join('\n')); return null; }
    if (/^hand$/i.test(l)) { showHand(); return null; }
    if (/^board$/i.test(l)) { showBoard(); return null; }
    if (/^legal$/i.test(l)) { showLegal(ctx.legal || []); return null; }
    if (/^concede$/i.test(l)) return { type: 'concede' };
    if (/^stops$/i.test(l)) { const st = ctx.stops || { mine: [], theirs: [] }; out(`    stops — your turn: ${st.mine.join(', ') || 'none'}; opponents' turns: ${st.theirs.join(', ') || 'none'}`); return null; }
    if ((m0 = /^stop (\w+)(?: (mine|theirs|both))?( off)?$/i.exec(l))) {
      const whose = (m0[2] || 'both').toLowerCase(), on = !m0[3];
      const evs = (whose === 'both' ? ['mine', 'theirs'] : [whose]).map(w => ({ type: 'settings', stop: { step: m0[1].toLowerCase(), whose: w, on } }));
      if (send) evs.forEach(e => send(e)); else return evs[0];
      out(`    ${on ? 'stopping' : 'not stopping'} at ${m0[1]} (${whose})`); return null;
    }
    if (/^attack\b/i.test(l)) return { type: 'attack' };
    let m;
    if ((m = /^#?(\d+)$/.exec(l))) { const a = (ctx.legal || [])[+m[1] - 1]; if (!a) { out('    no such action'); return null; } return { type: a.type, id: a.id }; }
    if ((m = /^play (.+)$/i.exec(l))) return { type: 'play_land', card: { name: m[1].trim() } };
    if ((m = /^crew (.+)$/i.exec(l))) { const a = (ctx.legal || []).find(x => x.ability === 'crew' && x.card.name.toLowerCase().startsWith(m[1].trim().toLowerCase())); return a ? { type: 'activate', id: a.id } : { type: 'activate', card: { name: m[1].trim() }, ability: 'crew' }; }
    if ((m = /^tap (.+?)(?:\s+([WUBRGC]))?$/i.exec(l))) return { type: 'tap_mana', cards: [{ name: m[1].trim() }], color: m[2] ? m[2].toUpperCase() : undefined };
    if ((m = /^(activate|act|use) (.+?)(?:\s+(\d+))?$/i.exec(l))) {
      const name = m[2].trim().toLowerCase();
      const acts = (ctx.legal || []).filter(a => a.type === 'activate' && a.card.name.toLowerCase().startsWith(name));
      const a = m[3] ? acts[+m[3] - 1] : acts[0];
      return a ? { type: 'activate', id: a.id } : { type: 'activate', card: { name: m[2].trim() } };
    }
    if ((m = /^cast (.+)$/i.exec(l))) {
      let rest = m[1];
      const ev = { type: 'cast' };
      const tap = /\s+tap\s+(.+)$/i.exec(rest); if (tap) { ev.tap = tap[1].split(',').map(s => ({ name: s.trim() })); rest = rest.slice(0, tap.index); }
      const arrow = rest.split(/\s*->\s*/);
      if (arrow[1]) ev.targets = arrow[1].split(',').map(target);
      rest = arrow[0];
      const x = /\s+x=(\d+)/i.exec(rest); if (x) { ev.x = +x[1]; rest = rest.replace(x[0], ''); }
      if (/\s+kick(ed)?\b/i.test(rest)) { ev.kick = true; rest = rest.replace(/\s+kick(ed)?\b/i, ''); }
      ev.card = { name: rest.trim() };
      const alt = /\s+\((flashback|evoke|dash|blitz|overload|command)\)$/i.exec(ev.card.name); if (alt) { ev.mode = alt[1].toLowerCase(); ev.card.name = ev.card.name.slice(0, alt.index); }
      return ev;
    }
    if ((m = /^(kill|exile|bounce) (.+)$/i.exec(l))) {
      const p = pick(permanents().filter(x => x.seat !== o.seat), m[2], x => x.name);
      if (!p) { out('    no such permanent of theirs'); return null; }
      return { type: 'ai_card', key: p.key, to: { kill: 'graveyard', exile: 'exile', bounce: 'hand' }[m[1].toLowerCase()] };
    }
    if ((m = /^life (.+?) (-?\d+)$/i.exec(l))) { const pk = playerKey(m[1]); if (!pk) { out('    no such player'); return null; } return { type: 'set_life', seat: +pk.split(':')[1], life: +m[2] }; }
    if ((m = /^token (.+?)(?:\s+(\d+\/\d+))?$/i.exec(l))) {
      const mine = model.seats[o.seat];
      const bf = [...mine.zones.battlefield.values()].map(c => ({ key: c.key, name: c.name, tapped: c.tapped, counters: c.counters, token: c.token }));
      return { type: 'board', battlefield: bf.concat([{ id: 't' + Date.now(), name: m[1].trim(), token: true, pt: m[2] || null, typeLine: m[2] ? 'Token Creature' : 'Token' }]) };
    }
    out('    ? (type help)');
    return null;
  };
  /** Answer by numbers or names from a list: "1,3", "goblin, elf". */
  const listAnswer = (l, options) => String(l || '').split(/[,;]/).map(t => pick(options, t, x => x.name)).filter(Boolean);

  const A = {
    model,
    attach(fn) { send = fn; },
    async emit(op) {
      if (bot) bot.emit(op); else applyOp(model, op);
      if (op.type === 'hand' && op.seat === o.seat) { hand = op.cards; return; }     // shown on request and at your turn
      if (op.type === 'turn') { out(''); out(`═══ ${op.text} ═══`); }
      else if (op.type === 'game_start') { out(op.text); if (!bot) out(HELP.join('\n')); }
      else if (op.type === 'game_over') out(`\n*** ${op.text} ***`);
      else if (op.type === 'refused') out(`  ✗ ${op.text}`);
      else out(`${op.private ? '  (you) ' : op.type === 'say' ? '    ' : '  » '}${op.text}${op.echo ? '  (done by hand)' : ''}`);
      if (o.paceMs && op.weight && !op.echo) await sleep(op.weight * o.paceMs);
    },
    async ask(p) {
      if (bot) {
        const a = bot.ask(p);
        if (p.kind !== 'priority' || (a && a.type !== 'pass')) out(`  ? ${p.text}\n    → ${short(a, p)}`);
        return a;
      }
      out(`  ? ${p.text}`);
      switch (p.kind) {
        case 'priority': {
          if (p.stack && p.stack.length > 1) out('    stack (top first): ' + p.stack.map(s => s.label + (s.targets.length ? ' → ' + s.targets.map(t => t.label).join(', ') : '')).join(' · '));
          showLegal(p.legal);
          for (;;) { const l = await read('    respond with (number / cast … / pass / pass turn) > '); const ev = parse(l, { kind: 'priority', legal: p.legal, stops: p.stops }); if (ev) return ev; }
        }
        case 'choose': {
          p.options.forEach((x, i) => out(`      ${i + 1}. ${optText(x, model, o.seat)}`));
          const d = p.default && p.default.choose ? p.options.filter(x => p.default.choose.includes(x.key)).map(x => x.name).join(', ') : '';
          const l = await read(`    choose ${p.min === p.max ? p.min : p.min + '–' + p.max} (numbers or names; enter: ${d || 'none'}) > `);
          if (!l) return null;
          return { choose: listAnswer(l, p.options).map(x => x.key) };
        }
        case 'yesno': case 'pay': case 'discard_or_life': {
          const l = await read(`    ${p.kind === 'discard_or_life' ? '(d)iscard or lose (l)ife' : 'y/n'} (enter: default) > `);
          if (!l) return null;
          if (p.kind === 'discard_or_life') return { discard: /^d/i.test(l) };
          return p.kind === 'pay' ? { pay: /^y/i.test(l) } : { yes: /^y/i.test(l) };
        }
        case 'mulligan': { const l = await read('    keep? (y/n) > '); return l ? { keep: !/^n|^m/i.test(l) } : null; }
        case 'x': case 'number': { const l = await read(`    ${p.min}–${p.max} (enter: ${p.default.value}) > `); return l && /^\d+$/.test(l) ? { value: +l } : null; }
        case 'modes': {
          p.options.forEach(x => out(`      ${x.index + 1}. ${x.text}`));
          const l = await read(`    choose ${p.min} (numbers) > `);
          return l ? { modes: l.split(/[,\s]+/).filter(Boolean).map(n => +n - 1) } : null;
        }
        case 'attackers': {
          p.attackers.forEach((a, i) => out(`      ${i + 1}. ${a.name} ${a.power}/${a.toughness}${(a.keywords || []).length ? ' (' + a.keywords.join(', ') + ')' : ''}`));
          p.defenders.forEach((d, i) => out(`      ${LETTERS[i]}. ${d.kind === 'player' ? d.name + ' (life ' + d.life + ')' : d.kind === 'battle' ? d.name + ' (battle, defense ' + d.defense + ')' : d.name + ' (loyalty ' + d.loyalty + ')'}${d.tax ? ' — tax {' + d.tax + '} each' : ''}`));
          if (p.suggested && p.suggested.length) out(`      s. the engine's suggestion: ${p.suggested.map(x => (p.attackers.find(a => a.key === x.card) || {}).name + ' → ' + (p.defenders.find(d => d.key === x.target) || {}).name).join(', ')}`);
          const l = await read('    attack ("1,2 -> a; 3 -> b", "all -> a", "s", enter: none) > ');
          if (!l) return { attacks: [] };
          if (/^s$/i.test(l)) return { attacks: p.suggested || [] };
          const attacks = [];
          for (const grp of l.split(';')) {
            const [who, whom] = grp.split(/\s*->\s*/);
            const d = whom && (p.defenders[LETTERS.indexOf(whom.trim().toLowerCase())] || pick(p.defenders, whom, x => x.name));
            const as = /^all$/i.test((who || '').trim()) ? p.attackers : listAnswer(who, p.attackers);
            for (const a of as) attacks.push({ card: a.key, target: d ? d.key : null });
          }
          return { attacks };
        }
        case 'blocks': {
          p.attackers.forEach((a, i) => out(`      ${i + 1}. ${a.name} ${a.power}/${a.toughness}${(a.keywords || []).length ? ' (' + a.keywords.join(', ') + ')' : ''} → ${a.target ? (a.target.seat === o.seat && a.target.kind === 'player' ? 'you' : a.target.name) : '?'}`));
          p.blockers.forEach((b, i) => out(`      ${LETTERS[i]}. ${b.name} ${b.power}/${b.toughness}  can block: ${p.attackers.map((a, k) => ((p.legal[a.key] || []).includes(b.key) ? k + 1 : null)).filter(Boolean).join(',') || '—'}`));
          const l = await read('    blocks ("a -> 1; b+c -> 2", "s" suggestion, enter: none) > ');
          if (!l) return { blocks: [] };
          if (/^s$/i.test(l)) return { blocks: p.suggested || [] };
          const blocks = [];
          for (const grp of l.split(';')) {
            const [bs, a] = grp.split(/\s*->\s*/);
            const att = a && pick(p.attackers, a, x => x.name);
            const bl = String(bs || '').split(/[+,]/).map(t => p.blockers[LETTERS.indexOf(t.trim().toLowerCase())] || pick(p.blockers, t, x => x.name)).filter(Boolean);
            if (att && bl.length) blocks.push({ attacker: att.key, blockers: bl.map(b => b.key) });
          }
          return { blocks };
        }
        case 'ninjutsu': {
          p.ninjas.forEach((x, i) => out(`      ${i + 1}. ${x.name} (${x.cost})`));
          p.unblocked.forEach((x, i) => out(`      ${LETTERS[i]}. return ${x.name}`));
          const l = await read('    ninja and attacker ("1 a", enter: no) > ');
          const m = /^(\d+)\s*([a-z])$/i.exec(l || '');
          return m ? { ninja: (p.ninjas[+m[1] - 1] || {}).key, returning: (p.unblocked[LETTERS.indexOf(m[2].toLowerCase())] || {}).key } : { ninja: null };
        }
        case 'manual': {
          out(`    oracle: ${p.oracle}`);
          if (p.phase === 'before') { const l = await read('    (e)ngine resolves what it can, or (h)and? > '); return { mode: /^h/i.test(l || '') ? 'manual' : 'engine' }; }
          const l = await read('    fix it by hand now? (y/n) > '); return { fix: /^y/i.test(l || '') };
        }
        default: return null;
      }
    },
    async next(ctx) {
      if (bot) {
        const e = bot.next(ctx);
        if (e && e.type !== 'pass' && e.type !== 'done') out(`  (you) ${intentText(e, ctx)}`);
        return e;
      }
      if (ctx.kind === 'manual') out(`  ${ctx.text}: kill|exile|bounce <theirs>, life <player> <n>, token <name> [p/t]; done when finished`);
      else if (ctx.kind === 'turn') {
        out(`  — your ${ctx.phase === 'main1' ? 'first' : 'second'} main phase · mana available ${ctx.mana}${ctx.pool.length ? ' · floating ' + ctx.pool.join('') : ''}${ctx.landsLeft ? ' · land drop left' : ''}${ctx.canAttack ? ' · "attack" to go to combat' : ''}`);
        showHand(); showLegal(ctx.legal);
      }
      for (;;) {
        const l = await read(ctx.kind === 'manual' ? '  by hand > ' : '  > ');
        const ev = parse(l, ctx);
        if (ev) return ev;
      }
    },
  };
  return A;
}
function summ(names) { const m = new Map(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', '); }
function optText(x, model, seat) {
  if (x.kind === 'player') return `${x.seat === seat ? 'you' : x.name} (player, life ${x.life})`;
  const owner = x.seat === seat ? 'yours' : model.seats[x.seat] ? model.seats[x.seat].name.split(',')[0] + "'s" : '';
  return `${x.name}${x.token ? ' token' : ''}${x.power != null ? ' ' + x.power + '/' + x.toughness : ''}${x.loyalty != null ? ' (loyalty ' + x.loyalty + ')' : ''}${x.zone && x.zone !== 'battlefield' ? ' in ' + x.zone : ''}${owner ? ' — ' + owner : ''}${x.tapped ? ' (T)' : ''}`;
}
function short(a, p) {
  if (a == null) return 'default';
  const name = k => { const x = (p.options || p.attackers || []).find(y => y.key === k) || (p.defenders || []).find(y => y.key === k) || (p.blockers || []).find(y => y.key === k); return x ? x.name : k; };
  if (a.choose) return a.choose.map(name).join(', ') || 'none';
  if (a.attacks) return a.attacks.map(x => name(x.card) + ' → ' + name(x.target)).join(', ') || 'no attack';
  if (a.blocks) return a.blocks.map(b => b.blockers.map(name).join(' + ') + ' blocks ' + name(b.attacker)).join('; ') || 'no blocks';
  if (a.type) return a.type + (a.id ? ' ' + ((p.legal || []).find(x => x.id === a.id) || {}).label : '');
  return JSON.stringify(a);
}
function intentText(e, ctx) {
  const a = e.id && (ctx.legal || []).find(x => x.id === e.id);
  if (a) return a.label + (e.x ? ' (X=' + e.x + ')' : '');
  return e.type + (e.card ? ' ' + e.card.name : '');
}

module.exports = { makeTerminalAdapter };
