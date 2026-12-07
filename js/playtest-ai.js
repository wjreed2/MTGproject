// Playtest vs AI — deck menu entry (docs/30-playtest-vs-ai.md).
// Asks how many AI opponents (1–3) and of which bracket (any, or 1–4), then opens the open deck at
// a table on the tabletop app with them. The server (POST /api/playtest/start) makes the table,
// seats the AI players and answers with the table's URL. The new tab is opened on the Start click
// itself (so no popup blocker stops it), shows progress, and is sent to the table once it is ready.
// The entry is shown only when the server has the feature switched on (GET /api/playtest/status).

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

function _ptaSetupBody(prefs) {
  const seg = (name, items, cur) => `<div class="view-toggle pta-setup-toggle" role="group" data-pta="${name}">${items.map(it =>
    `<button type="button" class="${String(it.v) === String(cur) ? 'active' : ''}" data-v="${escapeHtml(String(it.v))}" title="${escapeHtml(it.title)}" aria-pressed="${String(it.v) === String(cur)}">${escapeHtml(it.label)}</button>`).join('')}</div>`;
  return `<div class="pta-setup">
    <div class="pta-setup-row"><div class="pta-setup-label">Opponents</div>${seg('opponents', [1, 2, 3].map(n => ({ v: n, label: String(n), title: n === 1 ? 'One AI opponent' : `${n} AI opponents` })), prefs.opponents)}</div>
    <div class="pta-setup-row"><div class="pta-setup-label">Bracket</div>${seg('bracket', PTA_BRACKETS, prefs.bracket)}</div>
    <p class="pta-setup-note">Opponents are chosen at random from your other Commander decks and the house decks the AI can play. A bracket is read from Game Changers; when there are not enough decks of it, the nearest bracket fills in.</p>
  </div>`;
}

/** The setup modal: resolves { opponents, bracket } or null. Opens the table's tab on the Start click itself (`win`). */
async function _ptaAskSetup(deckName) {
  const prefs = _ptaPrefs();
  const ok = document.getElementById('confirmModalOk');
  const out = { win: null };
  // window.open must run inside the click, not after the modal's promise settles, or a popup blocker stops it
  const grab = () => { try { out.win = window.open('', '_blank'); } catch (_) { out.win = null; } };
  if (ok) ok.addEventListener('click', grab, { once: true });
  const pending = showConfirmModal({ title: `Playtest ${deckName} vs AI`, body: _ptaSetupBody(prefs), okLabel: 'Start' });
  const body = document.getElementById('confirmModalBody');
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
  if (ok) ok.removeEventListener('click', grab);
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
  <p id="s">Choosing opponents and loading their decks&hellip;</p>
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
    const setup = await _ptaAskSetup(deck.name || 'your deck');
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
      err.explain = res.status === 422 || res.status === 409;
      throw err;
    }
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
    if (e.explain) showConfirmModal({ title: 'This deck cannot be playtested yet', body: `<p>${escapeHtml(e.message)}</p>`, okLabel: 'OK', cancelLabel: 'Close' });
    else showNotif(e.message || 'Could not set up the table', true);
  } finally {
    _ptaBusy = false;
    if (btn) btn.disabled = false;
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshPlaytestVsAiEntry);
  else refreshPlaytestVsAiEntry();
}
