// Playtest vs AI — deck menu entry (docs/30-playtest-vs-ai.md).
// Asks how many AI opponents (1–3) and of which bracket (any, or 1–4), then opens the open deck at
// a table on the tabletop app with them. The server (POST /api/playtest/start) makes the table,
// seats the AI players and answers with the table's URL. The table is the tabletop's lite view, shown here, inside
// this page, in a full-screen overlay (an iframe under a slim bar with the way back to the deck): no new tab.
// The entry is shown only when the server has the feature switched on (GET /api/playtest/status).
// Before a table, the server checks that the rules engine can play every card of the deck (cached per deck version;
// a few seconds when it runs): a deck it cannot is listed card by card with the reason. The same check runs on its own
// from the deck menu ("Check for Playtest vs AI"). The setup says how many approved opponents there are.

let _ptaBusy = false;
const PTA_PREFS_KEY = 'playtestAi.setup';
const PTA_BRACKETS = [
  { v: '', label: 'Any', title: 'Opponents of any bracket' },
  { v: '1', label: '1', title: 'Bracket 1, Exhibition' },
  { v: '2', label: '2', title: 'Bracket 2, Core: no Game Changers' },
  { v: '3', label: '3', title: 'Bracket 3, Upgraded: up to three Game Changers' },
  { v: '4', label: '4', title: 'Bracket 4, Optimized: any number of Game Changers' },
];

/** The last setup this browser used (a convenience only: { opponents, bracket }). */
function _ptaPrefs() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PTA_PREFS_KEY) || 'null'); } catch (_) { p = null; }
  const n = p && [1, 2, 3].includes(+p.opponents) ? +p.opponents : 3;
  const b = p && ['1', '2', '3', '4'].includes(String(p.bracket)) ? String(p.bracket) : '';
  return { opponents: n, bracket: b };
}
function _ptaSavePrefs(p) { try { localStorage.setItem(PTA_PREFS_KEY, JSON.stringify(p)); } catch (_) { /* private window */ } }

function _ptaSetupBody(prefs, pool) {
  const seg = (name, items, cur) => `<div class="view-toggle pta-setup-toggle" role="group" data-pta="${name}">${items.map(it =>
    `<button type="button" class="${String(it.v) === String(cur) ? 'active' : ''}" data-v="${escapeHtml(String(it.v))}" title="${escapeHtml(it.title)}" aria-pressed="${String(it.v) === String(cur)}">${escapeHtml(it.label)}</button>`).join('')}</div>`;
  return `<div class="pta-setup">
    <div class="pta-setup-row"><div class="pta-setup-label">Opponents</div>${seg('opponents', [1, 2, 3].map(n => ({ v: n, label: String(n), title: n === 1 ? 'One AI opponent' : `${n} AI opponents` })), prefs.opponents)}</div>
    <div class="pta-setup-row"><div class="pta-setup-label">Bracket</div>${seg('bracket', PTA_BRACKETS, prefs.bracket)}</div>
    <p class="pta-setup-note">${_ptaPoolLine(pool)}</p>
    <p class="pta-setup-note">Opponents are chosen at random from the approved decks: house decks and your own decks that have been checked and judged. A bracket is read from Game Changers; when there are not enough decks of it, the nearest bracket fills in. With fewer approved decks than you ask for, the table has fewer AI players.</p>
  </div>`;
}

/** "N approved opponent decks are available" for the setup (pool: GET /api/playtest/pool, or null when unknown). */
function _ptaPoolLine(pool) {
  if (!pool || typeof pool.total !== 'number') return 'Counting the approved opponent decks&hellip;';
  if (!pool.total) return '<strong>No approved opponent decks yet.</strong> A table cannot be set up until at least one has been checked and judged.';
  return `<strong>${escapeHtml(String(pool.total))} approved opponent deck${pool.total === 1 ? ' is' : 's are'} available</strong>${pool.own ? ` (${escapeHtml(String(pool.own))} of them yours)` : ''}.`;
}
async function _ptaPool(deckId) {
  try {
    const r = await fetch('/api/playtest/pool?deckId=' + encodeURIComponent(deckId || ''), { credentials: 'include' });
    return r.ok ? await r.json() : null;
  } catch (_) { return null; }
}

/** The cards the deck check raised, card by card (escaped), for a modal body. Advisory: no deck is refused for them. */
function _ptaProblemsBody(problems, lead) {
  const list = (problems || []).map(p => `<li class="pta-problem"><div class="pta-problem-card">${escapeHtml(p.card)}</div><ul class="pta-problem-reasons">${(p.reasons || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul></li>`).join('');
  return `<div class="pta-problems"><p class="pta-setup-note">${escapeHtml(lead)}</p><ul class="pta-problem-list">${list}</ul></div>`;
}
function _ptaShowProblems(problems) {
  const n = (problems || []).length;
  return showConfirmModal({
    title: n === 1 ? 'One card may not play right' : `${n} cards may not play right`,
    body: _ptaProblemsBody(problems, `The deck check did not see ${n === 1 ? 'this card' : 'these cards'} work. You can still start a table with this deck. ${n === 1 ? 'It has' : 'They have'} been noted for fixing.`),
    okLabel: 'OK', cancelLabel: 'Close',
  });
}

/** The setup modal: resolves { opponents, bracket } or null. */
async function _ptaAskSetup(deckName, deckId) {
  const prefs = _ptaPrefs();
  const pending = showConfirmModal({ title: `Playtest ${deckName} vs AI`, body: _ptaSetupBody(prefs, null), okLabel: 'Start' });
  const body = document.getElementById('confirmModalBody');
  _ptaPool(deckId).then(pool => {
    const el = body && body.querySelector('.pta-setup-note');
    if (el && document.getElementById('confirmModal').classList.contains('open')) el.innerHTML = _ptaPoolLine(pool || { total: null });
  });
  const onPick = e => {
    const b = e.target.closest('.pta-setup-toggle button');
    if (!b) return;
    const g = b.parentElement;
    for (const x of g.querySelectorAll('button')) { const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-pressed', String(on)); }
    prefs[g.dataset.pta] = g.dataset.pta === 'opponents' ? +b.dataset.v : b.dataset.v;
  };
  if (body) body.addEventListener('click', onPick);
  const go = await pending;
  if (body) body.removeEventListener('click', onPick);
  if (!go) return null;
  _ptaSavePrefs(prefs);
  return { opponents: prefs.opponents, bracket: prefs.bracket ? +prefs.bracket : null };
}

async function refreshPlaytestVsAiEntry() {
  const btn = document.getElementById('deckPlaytestAiBtn');
  if (!btn) return;
  try {
    const res = await fetch('/api/playtest/status', { credentials: 'include' });
    const j = res.ok ? await res.json() : null;
    const on = !!(j && j.enabled);
    btn.hidden = !on;
    btn.style.display = on ? '' : 'none';
    refreshPlaytestCheckEntry(on);
  } catch (_) { /* stays hidden */ }
}

// ── the Archive's own table (docs/31-playtest-table.md) ────────────────────
// A separate page, playtable.html, that draws the same engine's game with the Archive's own interface. The deck
// menu's entry shows when the server has it on, and opens the page in a new tab so the deck stays as it is.
async function refreshPlaytableEntry() {
  const btn = document.getElementById('deckPlaytableBtn');
  if (!btn) return;
  try {
    const res = await fetch('/api/playtable/status', { credentials: 'include' });
    const j = res.ok ? await res.json() : null;
    const on = !!(j && j.enabled);
    btn.hidden = !on;
    btn.style.display = on ? '' : 'none';
  } catch (_) { /* stays hidden */ }
}

function openPlaytable() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) { showNotif('Select a deck first', true); return; }
  const url = '/playtable.html?deck=' + encodeURIComponent(deck.id) + '&name=' + encodeURIComponent(deck.name || 'Your deck');
  if (!window.open(url, '_blank')) window.location.href = url;
}

// ── the table, inside this page ────────────────────────────────────────────
// One overlay at a time: a slim bar (back to the deck, what is being played) over the tabletop's lite table in an
// iframe. While the server sets the table up, and until the table's page says it is ready, a "Preparing" panel
// covers it. The table's page talks to this one with postMessage ({ source: 'tabletop-lite', type }).
let _ptaTable = null;   // { el, origin, onMsg, onKey }

const _PTA_BACK_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>';

function _ptaOpenTable(deckName, count) {
  _ptaCloseTable();
  const el = document.createElement('div');
  el.className = 'pta-table';
  el.id = 'ptaTable';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Playtest vs AI');
  el.innerHTML = `<div class="pta-table-bar">
      <button type="button" class="btn btn-ghost btn-sm pta-table-back" data-pta-act="leave">${_PTA_BACK_SVG}<span>Back to deck</span></button>
      <div class="pta-table-title"><strong>${escapeHtml(deckName)}</strong><span class="pta-table-vs" id="ptaTableVs">vs AI</span></div>
    </div>
    <div class="pta-table-stage">
      <div class="pta-table-wait" id="ptaTableWait">
        <h2>Preparing your table</h2>
        <p>${escapeHtml(deckName)} against ${count === 1 ? 'one AI player' : count === 2 ? 'two AI players' : 'three AI players'}</p>
        <p id="ptaTableStep">Seating the AI players and loading their decks&hellip;</p>
        <div class="pta-table-progress"><i></i></div>
      </div>
    </div>`;
  el.addEventListener('click', e => { if (e.target.closest('[data-pta-act="leave"]')) _ptaLeaveTable(); });
  document.body.appendChild(el);
  document.body.classList.add('pta-table-open');
  _ptaTable = { el, origin: null, onMsg: null, started: false };
  return el;
}

/** Put the table's page into the overlay; the "Preparing" panel lifts when it says it is ready (or after a while). */
function _ptaShowTable(url, opponents) {
  const t = _ptaTable;
  if (!t) return false;
  let origin;
  try { const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return false; origin = u.origin; } catch (_) { return false; }
  const vs = t.el.querySelector('#ptaTableVs');
  if (vs && opponents && opponents.length) vs.textContent = 'vs ' + opponents.map(o => o.short).join(', ');
  const step = t.el.querySelector('#ptaTableStep');
  if (step) step.textContent = 'Opening the table…';
  const frame = document.createElement('iframe');
  frame.className = 'pta-table-frame';
  frame.title = 'Playtest table';
  frame.setAttribute('allow', 'fullscreen; autoplay; clipboard-write');
  frame.src = url;
  t.el.querySelector('.pta-table-stage').appendChild(frame);
  t.origin = origin; t.started = true;
  const lift = () => { const w = t.el.querySelector('#ptaTableWait'); if (w) w.remove(); try { frame.focus(); } catch (_) { /* fine */ } };
  t.onMsg = e => {
    if (e.origin !== origin || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (!d || d.source !== 'tabletop-lite') return;
    if (d.type === 'ready') lift();
    else if (d.type === 'closed') { _ptaCloseTable(); showNotif('The table has closed'); }
  };
  window.addEventListener('message', t.onMsg);
  setTimeout(lift, 20000);
  return true;
}

function _ptaCloseTable() {
  const t = _ptaTable;
  if (!t) return;
  _ptaTable = null;
  if (t.onMsg) window.removeEventListener('message', t.onMsg);
  t.el.remove();
  document.body.classList.remove('pta-table-open');
}

/** Back to the deck: a game in progress is asked about first (leaving ends it). */
async function _ptaLeaveTable() {
  const t = _ptaTable;
  if (!t) return;
  if (t.started) {
    const go = await showConfirmModal({ title: 'Leave this game?', body: '<p>The game ends when you leave the table.</p>', okLabel: 'Leave', cancelLabel: 'Keep playing' });
    if (!go || _ptaTable !== t) return;
  }
  _ptaCloseTable();
}

async function openPlaytestVsAi() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) { showNotif('Select a deck first', true); return; }
  if (_ptaBusy) return;
  _ptaBusy = true;
  const btn = document.getElementById('deckPlaytestAiBtn');
  if (btn) btn.disabled = true;
  try {
    const setup = await _ptaAskSetup(deck.name || 'your deck', deck.id);
    if (!setup) return;
    const table = _ptaOpenTable(deck.name || 'Your deck', setup.opponents);
    const res = await fetch('/api/playtest/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ deckId: deck.id, opponents: setup.opponents, bracket: setup.bracket }),
    });
    let j = null;
    try { j = await res.json(); } catch (_) { j = null; }
    if (!res.ok || !j || !j.url) {
      const err = new Error((j && j.error) || 'Could not set up the table right now. Try again in a moment.');
      err.explain = res.status === 422 || res.status === 409 || (j && j.reason === 'pool');
      err.problems = j && j.reason === 'cards' ? j.problems : null;
      err.pool = !!(j && j.reason === 'pool');
      err.rate = res.status === 429;
      throw err;
    }
    if (j.note) showNotif(j.note);
    // (the person went back to the deck while the table was being set up: nothing to show; the table closes unused)
    if (!_ptaTable || _ptaTable.el !== table) return;
    if (!_ptaShowTable(j.url, j.opponents)) throw new Error('Could not open the table. Try again in a moment.');
  } catch (e) {
    _ptaCloseTable();
    // A deck that cannot be playtested yet gets the reason in full; anything else is a toast.
    if (e.rate) _ptaShowRate(e.message);
    else if (e.problems && e.problems.length) _ptaShowProblems(e.problems);
    else if (e.explain) showConfirmModal({ title: e.pool ? 'No AI opponents available yet' : 'This deck cannot be playtested yet', body: `<p>${escapeHtml(e.message)}</p>`, okLabel: 'OK', cancelLabel: 'Close' });
    else showNotif(e.message || 'Could not set up the table', true);
  } finally {
    _ptaBusy = false;
    if (btn) btn.disabled = false;
  }
}

/** This deck version: its cards and commander, as the server's list hash sees them (a changed list is checked again). */
function _ptaDeckSig(deck) {
  const lines = (deck.cards || []).map(c => `${Math.max(1, Math.floor(Number(c.qty) || 1))} ${String(c.name || '').trim().toLowerCase()}`).sort();
  return deck.id + '|' + String(deck.commander || '').toLowerCase() + '|' + lines.join(';');
}
// The last verdict per deck version (kept two minutes): the menu item shows it again without asking the server.
const _ptaVerdicts = new Map();
const _PTA_VERDICT_MS = 2 * 60 * 1000;

/** "Too many tries": a limit, not a problem with the deck. */
function _ptaShowRate(message) {
  return showConfirmModal({ title: 'Too many tries for now', body: `<p>${escapeHtml(message || 'Wait a minute, then try again.')}</p><p>Nothing is wrong with your deck.</p>`, okLabel: 'OK', cancelLabel: 'Close' });
}

/** The deck menu's "Check for Playtest vs AI": the deck check alone (cached per deck version), its result in a modal. */
async function checkDeckForPlaytest() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) { showNotif('Select a deck first', true); return; }
  if (_ptaBusy) return;
  const sig = _ptaDeckSig(deck);
  const known = _ptaVerdicts.get(deck.id);
  if (known && known.sig === sig && Date.now() - known.at < _PTA_VERDICT_MS) { _ptaShowVerdict(deck, known.j); return; }
  _ptaBusy = true;
  showNotif('Checking your deck…');
  try {
    const res = await fetch('/api/playtest/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ deckId: deck.id }) });
    let j = null;
    try { j = await res.json(); } catch (_) { j = null; }
    if (res.status === 429) { _ptaShowRate(j && j.error); return; }
    if (!res.ok || !j) { showNotif((j && j.error) || 'Could not check the deck right now', true); return; }
    _ptaVerdicts.set(deck.id, { sig, j, at: Date.now() });
    _ptaShowVerdict(deck, j);
  } finally { _ptaBusy = false; }
}

function _ptaShowVerdict(deck, j) {
  if (j.error) { showConfirmModal({ title: 'This deck cannot be playtested yet', body: `<p>${escapeHtml(j.error)}</p>`, okLabel: 'OK', cancelLabel: 'Close' }); return; }
  if (j.ok) showConfirmModal({ title: 'Ready for Playtest vs AI', body: `<p>The rules engine can play every card in ${escapeHtml(deck.name || 'this deck')}.</p>`, okLabel: 'OK', cancelLabel: 'Close' });
  else _ptaShowProblems(j.problems);
}

async function refreshPlaytestCheckEntry(on) {
  const b = document.getElementById('deckPlaytestCheckBtn');
  if (b) { b.hidden = !on; b.style.display = on ? '' : 'none'; }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { refreshPlaytestVsAiEntry(); refreshPlaytableEntry(); });
  else { refreshPlaytestVsAiEntry(); refreshPlaytableEntry(); }
}
