#!/usr/bin/env node
'use strict';
/**
 * Per-deck pilot tuning by self-play (docs/27-goldfish-sim.md, "Learning").
 *
 * For one deck: play it in four-player pods against the rest of the pool, vary one judgment
 * call at a time (engine2/sim/pilot.js PARAM_CANDIDATES), and keep a change only when it wins
 * more on the tuning games AND again on a fresh set of games. The same pods and shuffles are
 * used for both sides of every comparison. A last set of games nothing was chosen on gives
 * the honest gain; a deck whose learned settings do not beat the defaults there keeps the defaults.
 *
 *   node scripts/sim-tune.js --dir <fixtures> --out <learned.json>            # every deck
 *   node scripts/sim-tune.js --dir <fixtures> --out <learned.json> --deck krenko-goblins
 *   options: --pods 150 (tuning pods, 4 games each) --confirm 250 --holdout 400 --jobs 6 --seed 1
 *
 * Opponents always play the default settings, so every deck learns against the same field.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const sim = require('../engine2/sim');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : dflt; };
const dir = arg('--dir', path.join(__dirname, '..', 'engine2', 'sim', 'fixtures'));
const out = arg('--out', path.join(process.cwd(), 'learned.json'));
const PODS = +arg('--pods', 150), CONFIRM = +arg('--confirm', 250), HOLDOUT = +arg('--holdout', 400), JOBS = +arg('--jobs', 6), SEED = +arg('--seed', 1);
const only = arg('--deck', null);

const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
const slugOf = f => f.replace(/\.json$/, '');

function tuneOne(slug) {
  const pool = files.map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const me = pool[files.indexOf(slug + '.json')];
  if (!me) throw new Error('no such deck: ' + slug);
  const others = pool.filter(d => d !== me);
  // Wins for this deck over `pods` pods (4 games each, every seat once) with these settings.
  const score = (params, pods, salt) => {
    const rng = sim.mulberry32(SEED * 7919 + salt);
    let wins = 0;
    for (let p = 0; p < pods; p++) {
      const a = others.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      const r = sim.simulatePod([me, a[0], a[1], a[2]], { games: 4, seed: salt * 100000 + p, params: [params, null, null, null] });
      wins += r.decks[0].wins;
    }
    return wins;
  };
  const t0 = Date.now(), log = [];
  let cur = {}, curTune = score(null, PODS, 11), curConf = null;
  const baseTune = curTune;
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const knob of Object.keys(sim.PARAM_CANDIDATES)) {
      let best = null;
      for (const v of sim.PARAM_CANDIDATES[knob].concat(cur[knob] != null ? [sim.PARAM_DEFAULTS[knob]] : [])) {
        if ((cur[knob] != null ? cur[knob] : sim.PARAM_DEFAULTS[knob]) === v) continue;
        const cand = Object.assign({}, cur, { [knob]: v });
        if (v === sim.PARAM_DEFAULTS[knob]) delete cand[knob];
        const w = score(cand, PODS, 11);
        if (!best || w > best.w) best = { cand, v, w };
      }
      // Worth a second look only if it won at least 1.5 points more of the tuning games.
      if (!best || best.w - curTune < 0.015 * PODS * 4) continue;
      if (curConf == null) curConf = score(Object.keys(cur).length ? cur : null, CONFIRM, 23);
      const conf = score(best.cand, CONFIRM, 23);
      const ok = conf - curConf >= 0.01 * CONFIRM * 4;
      log.push({ knob, value: best.v, tuning: [curTune, best.w, PODS * 4], confirm: [curConf, conf, CONFIRM * 4], kept: ok });
      if (ok) { cur = best.cand; curTune = best.w; curConf = conf; changed = true; }
    }
    if (!changed) break;
  }
  const hold0 = score(null, HOLDOUT, 37), hold1 = Object.keys(cur).length ? score(cur, HOLDOUT, 37) : hold0;
  const keep = Object.keys(cur).length > 0 && hold1 > hold0;
  return { slug, commander: me.commander || me.name, params: keep ? cur : {}, tried: cur, baseline: baseTune / (PODS * 4),
    holdout: { games: HOLDOUT * 4, default: hold0 / (HOLDOUT * 4), learned: hold1 / (HOLDOUT * 4) }, kept: keep, steps: log, seconds: Math.round((Date.now() - t0) / 1000) };
}

if (arg('--worker', null)) {
  const slug = arg('--worker');
  const r = tuneOne(slug);
  fs.writeFileSync(arg('--result'), JSON.stringify(r, null, 1));
  process.exit(0);
}

const tmp = out + '.parts';
fs.mkdirSync(tmp, { recursive: true });
const todo = files.map(slugOf).filter(s => !only || s === only).filter(s => !fs.existsSync(path.join(tmp, s + '.json')));
console.log(`tuning ${todo.length} deck(s), ${PODS * 4} tuning / ${CONFIRM * 4} confirmation / ${HOLDOUT * 4} holdout games each, ${JOBS} at a time`);
let running = 0;
const merge = () => {
  const learned = {}, report = [];
  for (const f of fs.readdirSync(tmp).filter(x => x.endsWith('.json')).sort()) {
    const r = JSON.parse(fs.readFileSync(path.join(tmp, f), 'utf8'));
    if (r.kept) learned[r.commander] = r.params;
    report.push(r);
  }
  fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), defaults: sim.PARAM_DEFAULTS, learned, report }, null, 1));
  console.log(`learned settings for ${Object.keys(learned).length} of ${report.length} decks → ${out}`);
};
const next = () => {
  if (!todo.length) { if (!running) merge(); return; }
  const slug = todo.shift(); running++;
  const c = spawn(process.execPath, [__filename, '--worker', slug, '--result', path.join(tmp, slug + '.json'), '--dir', dir, '--pods', PODS, '--confirm', CONFIRM, '--holdout', HOLDOUT, '--seed', SEED], { stdio: ['ignore', 'inherit', 'inherit'] });
  c.on('exit', code => {
    running--;
    if (code === 0) { const r = JSON.parse(fs.readFileSync(path.join(tmp, slug + '.json'), 'utf8')); console.log(`${slug}: ${r.kept ? JSON.stringify(r.params) : 'defaults kept'} · holdout ${(r.holdout.default * 100).toFixed(1)}% → ${(r.holdout.learned * 100).toFixed(1)}% · ${r.seconds}s`); }
    else console.log(`${slug}: failed (exit ${code})`);
    next();
  });
};
for (let i = 0; i < JOBS; i++) next();
