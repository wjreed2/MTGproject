#!/usr/bin/env node
'use strict';
// npm test — runs every test script below, several at a time, and prints only what matters:
// one summary line when all pass, or the full output of EVERY failing script (not just the first).
//
//   npm test                    all tests, in parallel
//   npm test -- sim playtest    only scripts whose name contains one of the words
//   npm test -- --verbose       also print the output of passing scripts
//   npm test -- --serial        one at a time (use when a failure looks load-related)
//   npm test -- --list          print the script names and exit
//   TEST_JOBS=<n>               how many run at once (default: CPU count)
//
// To add a test: append its file name (plus any arguments) to TESTS. Each script must exit
// non-zero on failure, need no DB/network, and be safe to run alongside the others.
// Other scripts read the list with require('./run-tests').TESTS.

const { spawn } = require("child_process");
const os = require("os");
const path = require("path");

const TESTS = [
  "engine-smoke-test.js",
  "engine-integration-test.js",
  "phash-smoke-test.js",
  "warp-smoke-test.js",
  "semantics-validator-test.js",
  "semantics-interactions-test.js",
  "semantics-rules-fixtures.js --snapshot",
  "semantics-quality-fixtures.js --snapshot",
  "semantics-deck-test.js",
  "semantics-recommender-test.js",
  "test-adds-scoring.js",
  "test-adds-why-edhrec.js",
  "test-adds-curve-commander.js",
  "test-adds-pool-toggle.js",
  "test-adds-token-exclusion.js",
  "test-adds-require-role-tag.js",
  "test-adds-zero-role-target.js",
  "test-deck-plan.js",
  "test-deck-themes.js",
  "test-burn-roles.js",
  "test-removal-roles.js",
  "test-deck-architecture.js",
  "test-arch-sub-menu.js",
  "test-arch-panel-menu.js",
  "test-commander-plan-ext.js",
  "test-foundation-engine.js",
  "test-foundation-deck-suite.js",
  "test-foundation-lab.js",
  "test-foundation-golden.js",
  "test-foundation.js",
  "test-archetype-role-bridge.js",
  "test-deck-cut-matching.js",
  "test-deck-planning-persist.js",
  "test-collection-wipe-guard.js",
  "test-collection-view-toggle-scope.js",
  "test-deck-planning-merge.js",
  "test-deck-decklist-text.js",
  "test-deck-ops.js",
  "test-deck-compare.js",
  "test-deck-op-clobber.js",
  "test-cors-origins.js",
  "test-oauth-providers.js",
  "test-oauth-link-policy.js",
  "test-gameplan-projected-mainboard.js",
  "test-gameplan-early-ramp.js",
  "test-plan-envelope-p25.js",
  "test-inspector-mainboard-moves.js",
  "test-deck-history-actions.js",
  "test-new-game-deck-picker.js",
  "test-game-seats.js",
  "test-game-num-wheel.js",
  "test-deck-extra-zone-stack-peek.js",
  "test-arch-card-menu.js",
  "test-arch-sort-group.js",
  "test-surge-foil-overlay.js",
  "test-collection-history.js",
  "test-card-image-loading.js",
  "test-collection-ops.js",
  "test-unsynced-save-guard.js",
  "test-price-chart-window.js",
  "test-inspector-deck-nav-order.js",
  "sim-kernel-test.js",
  "sim-playtest-cards-test.js",
  "sim-playtest-cards-2-test.js",
  "sim-playtest-cards-3-test.js",
  "sim-playtest-forms-test.js",
  "sim-playtest-k2-test.js",
  "sim-playtest-k3-test.js",
  "sim-playtest-f1-test.js",
  "sim-playtest-ev1-test.js",
  "sim-playtest-ev2-test.js",
  "sim-playtest-ev2-actions-test.js",
  "sim-playtest-damage-test.js",
  "sim-playtest-km1-test.js",
  "sim-playtest-k7-test.js",
  "sim-playtest-k7b-test.js",
  "sim-playtest-k7c-test.js",
  "sim-playtest-k7d-test.js",
  "sim-playtest-k7e-test.js",
  "sim-playtest-c1-test.js",
  "sim-playtest-c2-test.js",
  "sim-playtest-h1-test.js",
  "sim-playtest-w1-test.js",
  "sim-playtest-jy-test.js",
  "sim-playtest-ig-test.js",
  "sim-playtest-vr-test.js",
  "sim-playtest-talrand-test.js",
  "sim-playtest-sonnet-a-test.js",
  "sim-playtest-sonnet-b-test.js",
  "sim-unread-test.js",
  "live-play-test.js",
  "playtest-vs-ai-test.js",
  "playtest-deck-check-test.js",
  "playtest-coverage-test.js",
];

// Started first, so the longest scripts overlap with everything else instead of running last.
const SLOW = ["live-play-test.js", "sim-kernel-test.js", "playtest-vs-ai-test.js", "playtest-deck-check-test.js", "playtest-coverage-test.js"];

module.exports = { TESTS };
if (require.main !== module) return;

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith("--")));
const words = args.filter(a => !a.startsWith("--"));
const unknown = [...flags].filter(f => !["--verbose", "--serial", "--list"].includes(f));
if (unknown.length) { console.error("Unknown option: " + unknown.join(", ")); process.exit(2); }

let tests = TESTS.filter(t => !words.length || words.some(w => t.includes(w)));
if (!tests.length) { console.error("No test script matches: " + words.join(", ")); process.exit(2); }
if (flags.has("--list")) { console.log(tests.join("\n")); process.exit(0); }

const slowRank = t => { const i = SLOW.indexOf(t.split(" ")[0]); return i < 0 ? SLOW.length : i; };
const queue = tests.map((t, i) => ({ t, i })).sort((a, b) => slowRank(a.t) - slowRank(b.t) || a.i - b.i).map(x => x.t);
const jobs = flags.has("--serial") ? 1 : Math.max(1, Math.min(queue.length, +process.env.TEST_JOBS || os.cpus().length));
const secs = ms => (ms / 1000).toFixed(1) + "s";

function run(test) {
  return new Promise(resolve => {
    const [file, ...rest] = test.split(" ");
    const started = Date.now();
    const chunks = [];
    const child = spawn(process.execPath, [path.join(__dirname, file), ...rest], { cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", d => chunks.push(d));
    child.stderr.on("data", d => chunks.push(d));
    child.on("error", err => resolve({ test, ok: false, ms: Date.now() - started, output: String(err), why: "could not start" }));
    child.on("close", (code, signal) => resolve({ test, ok: code === 0, ms: Date.now() - started, output: Buffer.concat(chunks).toString("utf8"), why: signal ? "killed by " + signal : "exit " + code }));
  });
}

(async () => {
  const started = Date.now();
  const results = [];
  const worker = async () => { while (queue.length) results.push(await run(queue.shift())); };
  await Promise.all(Array.from({ length: jobs }, worker));
  results.sort((a, b) => tests.indexOf(a.test) - tests.indexOf(b.test));

  const failed = results.filter(r => !r.ok);
  for (const r of results) {
    if (r.ok && !flags.has("--verbose")) continue;
    console.log("\n" + "=".repeat(8) + " " + (r.ok ? "PASS" : "FAIL") + " " + r.test + " (" + (r.ok ? secs(r.ms) : r.why + ", " + secs(r.ms)) + ") " + "=".repeat(8));
    console.log(r.output.trimEnd());
  }
  const slowest = results.slice().sort((a, b) => b.ms - a.ms).slice(0, 3).filter(r => r.ms >= 1000).map(r => r.test.split(" ")[0] + " " + secs(r.ms));
  const tail = " in " + secs(Date.now() - started) + " (" + jobs + " at a time)" + (slowest.length ? "; slowest: " + slowest.join(", ") : "");
  if (failed.length) {
    console.log("\nFAILED " + failed.length + " of " + results.length + " test scripts" + tail);
    for (const r of failed) console.log("  " + r.test);
    process.exit(1);
  }
  console.log("PASSED all " + results.length + " test scripts" + tail);
})();
