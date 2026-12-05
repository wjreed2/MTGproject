// Playtest vs AI — deck menu entry (docs/30-playtest-vs-ai.md).
// Opens the open deck at a four-seat table on the tabletop app with three AI players. The server
// (POST /api/playtest/start) makes the table, seats the AI players and answers with the table's
// URL. The new tab is opened on the click itself (so no popup blocker stops it), shows progress,
// and is sent to the table once it is ready. The entry is shown only when the server has the
// feature switched on (GET /api/playtest/status).

let _ptaBusy = false;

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

function _ptaProgressPage(win, deckName) {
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
  <p id="m">${escapeHtml(deckName)} against three AI players</p>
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
  // Open the tab now, while the click still counts as the person's own action.
  let win = null;
  try { win = window.open('', '_blank'); } catch (_) { win = null; }
  if (win) _ptaProgressPage(win, deck.name || 'Your deck');
  else showNotif('Preparing your table…');
  try {
    const res = await fetch('/api/playtest/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ deckId: deck.id }),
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
