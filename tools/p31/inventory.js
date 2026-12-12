// P31 trigger events inventory. Every trigger (all events except etb, cast_spell and the P27-P30 ones) of every Commander-legal card the engine loads.
//   node tools/p31e/inventory.js --dump [<worktree>/]   read the catalogue (DB, read-only, ~2 min) -> tr-all.json
//   node tools/p31e/inventory.js [N]                    skeletons of the trigger heads, most common first, with fields
//   READ=1 node tools/p31e/inventory.js [<worktree>/]   run the worktree's read/trigger_cast_spell.js over the dump; counts unread
// Catalogue reading copied from tools/parts/build-catalog-effects.js.
const path = require('path'), fs = require('fs');
const OUT = fs.existsSync(path.join(__dirname, 'tr-all.json')) ? path.join(__dirname, 'tr-all.json') : path.join(__dirname, '../p31/tr-all.json');
const arg = process.argv.slice(2);
if (arg[0] === '--dump') {
  const R = path.resolve(arg[1] || '/Users/Will/dev/MTGproject-playtest-p31i') + '/', E = '/Users/Will/dev/MTGproject-playtest/'; process.chdir(R);
  require(E + 'node_modules/dotenv').config({ path: E + '.env', quiet: true });
  const mysql = require(E + 'node_modules/mysql2/promise');
  const { snapshotDeck } = require(R + 'lib/sim-snapshot'); const sim = require(R + 'engine2/sim');
  console.info = () => {}; console.warn = () => {};
  (async () => {
    const db = mysql.createPool({ host: '127.0.0.1', port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME, connectionLimit: 3 });
    const [rows] = await db.query("SELECT name, edhrec_rank FROM scryfall_oracle_cards WHERE (legal_commander = 1 OR commander_legal = 1) AND type_line NOT LIKE 'Basic%' ORDER BY name");
    const rank = new Map(rows.map(r => [r.name, r.edhrec_rank || 99999])); const out = [];
    for (let i = 0; i < rows.length; i += 400) {
      const chunk = rows.slice(i, i + 400).map(r => ({ name: r.name, qty: 1 }));
      let deck; try { const snap = await snapshotDeck(db, { name: 'all', commander: chunk[0].name, cards: chunk }); deck = sim.loadDeck(Object.assign({}, snap, { cards: (snap.cards || []).filter(c => c.row && c.ir) })); } catch (e) { continue; }
      for (const d of deck.unique || []) if (d && !d.noIR) for (const df of [d, d.backDef].filter(Boolean)) for (const rec of df.triggers || []) {
        const tr = rec.a.trigger || {}; const hd = String(rec.a.text || '').replace(/^[^—]*—\s*/, '').split(/,\s/)[0]; if (/^(etb|cast_spell)$/.test(tr.event)) continue;
        out.push({ c: d.name, r: rank.get(d.name) || 99999, t: String(rec.a.text || ''), tr, kw: !!rec.keyword, types: [...df.types] });
      }
    }
    await db.end(); fs.writeFileSync(OUT, JSON.stringify(out)); console.log(out.length + ' triggers on ' + new Set(out.map(x => x.c)).size + ' cards');
  })().catch(e => { console.error(e); process.exit(1); });
  return;
}
const all = require(OUT);
const head = t => String(t).replace(/^[^—]*—\s*/, '').split(/,\s/)[0];
const skel = t => head(t).toLowerCase().replace(/\{[^}]+\}/g, '{C}').replace(/\b(\d+|x|one|two|three|four|five|six|seven|ten)\b/g, 'N').replace(/\s+/g, ' ').trim();
if (process.env.READ) {
  // READ=1 [EV=upkeep,end_step] node inventory.js [<worktree>/]: run each event's reader over the dump; unread groups
  const R = path.resolve(arg[0] || '/Users/Will/dev/MTGproject-playtest-p31i') + '/';
  const evs = (process.env.EV || 'upkeep,end_step,begin_combat,draw_step').split(',');
  for (const ev of evs) {
    const RD = require(R + 'engine2/sim/read/trigger_' + ev + '.js'); const un = new Map(); let n = 0, tot = 0;
    for (const x of all) { if (x.tr.event !== ev) continue; tot++; const tr = JSON.parse(JSON.stringify(x.tr)); const rd = RD.read({ a: { text: x.t, trigger: tr }, keyword: x.kw }, { types: new Set(x.types), name: x.c }); if (rd.unread) { n++; const s = rd.unread.slice(0, 110); if (!un.has(s)) un.set(s, []); un.get(s).push(x.c); } }
    console.log(`== ${ev}: ${n} of ${tot} unread, on ${new Set([...un.values()].flat()).size} cards`);
    for (const [s, cs] of [...un].sort((a, b) => b[1].length - a[1].length).slice(0, +process.env.N || 60)) console.log(String(cs.length).padStart(5) + '  ' + s + '   [' + cs.slice(0, 4).join('; ') + ']');
  }
  return;
}
if (arg[0] === '--by-event') {
  const evs = (process.env.EV || 'becomes_tapped').split(','), N = +arg[1] || 40;
  for (const ev of evs) { const xs0 = all.filter(x => x.tr.event === ev), sk = new Map();
    for (const x of xs0) { const s = skel(x.t); if (!sk.has(s)) sk.set(s, []); sk.get(s).push(x); }
    console.log(`== ${ev}: ${xs0.length} triggers on ${new Set(xs0.map(x => x.c)).size} cards; ${sk.size} skeletons`);
    for (const [s, xs] of [...sk].sort((a, b) => b[1].length - a[1].length).slice(0, N)) { xs.sort((a, b) => a.r - b.r); console.log(String(xs.length).padStart(5) + '  ' + s.slice(0, 120) + '   [' + [...new Set(xs.map(e => e.c))].slice(0, 3).join('; ') + ']'); } }
  return;
}
const N = +arg[0] || 60, sk = new Map();
for (const x of all) { const s = skel(x.t); if (!sk.has(s)) sk.set(s, []); sk.get(s).push(x); }
console.log(`${all.length} cast triggers on ${new Set(all.map(x => x.c)).size} cards; ${sk.size} head skeletons`);
for (const [s, xs] of [...sk].sort((a, b) => b[1].length - a[1].length).slice(0, N)) { xs.sort((a, b) => a.r - b.r); console.log(String(xs.length).padStart(5) + '  ' + s.slice(0, 110) + '   [' + [...new Set(xs.map(e => e.c))].slice(0, 3).join('; ') + ']'); }
// P31c: EV=a,b node inventory.js --by-event [N]: head skeletons per event
