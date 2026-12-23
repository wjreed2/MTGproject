// Playtest vs AI — deck menu entry (docs/30-playtest-vs-ai.md).
// Asks how many AI opponents (1–3) and of which bracket (any, or 1–4), then opens the open deck at
// a table on the tabletop app with them. The server (POST /api/playtest/start) makes the table,
// seats the AI players and answers with the table's URL. The new tab is opened on the Start click
// itself (so no popup blocker stops it), shows progress, and is sent to the table once it is ready.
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

/** The setup modal: resolves { opponents, bracket } or null. Opens the table's tab on the Start click itself (`win`). */
async function _ptaAskSetup(deckName, deckId) {
  const prefs = _ptaPrefs();
  const ok = document.getElementById('confirmModalOk');
  const out = { win: null };
  // window.open must run inside the click, not after the modal's promise settles, or a popup blocker stops it.
  // Capture phase: the button's inline onclick settles the modal, and the continuation below (run as a microtask
  // between listeners) removes this listener, so a plain listener would never fire.
  const grab = () => { try { out.win = window.open('', '_blank'); } catch (_) { out.win = null; } };
  if (ok) ok.addEventListener('click', grab, { once: true, capture: true });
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
  if (ok) ok.removeEventListener('click', grab, { capture: true });
  if (!go) { if (out.win) try { out.win.close(); } catch (_) { /* gone */ } return null; }
  _ptaSavePrefs(prefs);
  return { opponents: prefs.opponents, bracket: prefs.bracket ? +prefs.bracket : null, win: out.win };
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

function _ptaProgressPage(win, deckName, count) {
  try {
    win.document.open();
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Preparing your table</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;height:100%;background:#0d1222;color:#e8ecf6;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
  main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center}
  h1{font-size:1.15rem;font-weight:700;margin:0}
  p{margin:0;color:#9aa6c4}
  .bar{width:220px;height:3px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:8px}
  .bar i{display:block;width:40%;height:100%;background:#7aa2ff;animation:s 1.4s cubic-bezier(0.4,0,0.2,1) infinite}
  @keyframes s{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
</style></head><body><main>
  <h1>Preparing your table</h1>
  <p id="m">${escapeHtml(deckName)} against ${count === 1 ? 'one AI player' : count === 2 ? 'two AI players' : 'three AI players'}</p>
  <p id="s">Checking that the rules engine can play every card in your deck&hellip;</p>
  <div class="bar"><i></i></div>
</main></body></html>`);
    win.document.close();
  } catch (_) { /* the tab went elsewhere */ }
}

async function openPlaytestVsAi() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) { showNotif('Select a deck first', true); return; }
  if (_ptaBusy) return;
  _ptaBusy = true;
  const btn = document.getElementById('deckPlaytestAiBtn');
  if (btn) btn.disabled = true;
  let win = null;
  try {
    const setup = await _ptaAskSetup(deck.name || 'your deck', deck.id);
    if (!setup) return;
    win = setup.win;
    if (win) _ptaProgressPage(win, deck.name || 'Your deck', setup.opponents);
    else showNotif('Preparing your table…');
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
    if (win && !win.closed) {
      win.location.href = j.url;
    } else {
      // The popup was blocked: one more click opens it.
      const go = await showConfirmModal({
        title: 'Your table is ready',
        body: `<p>${escapeHtml(deck.name || 'Your deck')} against ${escapeHtml((j.opponents || []).map(o => o.short).join(', '))}.</p>`,
        okLabel: 'Open the table',
      });
      if (go) window.open(j.url, '_blank');
    }
  } catch (e) {
    if (win && !win.closed) win.close();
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
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshPlaytestVsAiEntry);
  else refreshPlaytestVsAiEntry();
}
