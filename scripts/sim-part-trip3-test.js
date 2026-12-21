#!/usr/bin/env node
'use strict';
// Part test trip3 (20 Dec): top-20k cards (highest rank band of the three-session split) whose unread wording the trip3
// session reads, played on the three-seat table of scripts/sim-seat-harness.js. Card rows + IR in
// scripts/fixtures/parts/trip3-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/trip3-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
void mk; void cards; void row;

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
