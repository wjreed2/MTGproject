// Tab navigation and shared UI utilities

function _renderGamesTab() {
  renderGames();
}

function _currentShowTabId() {
  const id = document.querySelector('.tab-content.active')?.id || '';
  return id.startsWith('tab-') ? id.slice(4) : '';
}

/** True when showTab was invoked from the bottom nav or sidebar for tab `t`. */
function _isNavChromeTabPress(t) {
  const tgt = (typeof event !== 'undefined' && event) ? event.currentTarget : null;
  if (!tgt || !tgt.classList) return false;
  if (tgt.classList.contains('mob-nav-item')) return tgt.getAttribute('data-tab') === t;
  if (tgt.classList.contains('mob-nav-row')) return tgt.getAttribute('data-tab') === t;
  if (tgt.classList.contains('sidebar-item')) {
    const oc = tgt.getAttribute('onclick') || '';
    return oc.includes(`'${t}'`) || oc.includes(`"${t}"`);
  }
  return false;
}

/**
 * Re-tapping the active tab icon should pop nested navigation back to that
 * tab's root list (e.g. All Decks). Already-at-root is a no-op. Does not run
 * for programmatic showTab calls (shared-view openers, boot paint, etc.).
 */
function _resetActiveTabToRoot(t) {
  const cardModal = document.getElementById('cardDetailModal');
  if (cardModal?.classList.contains('open') && typeof closeCardDetail === 'function') closeCardDetail();

  if (t === 'decks') {
    if (typeof activeDeckId !== 'undefined' && activeDeckId != null && typeof closeDeckDetail === 'function') {
      closeDeckDetail();
    }
    return;
  }
  if (t === 'sets') {
    if (typeof activeSetCode !== 'undefined' && activeSetCode != null && typeof closeSetDetail === 'function') {
      closeSetDetail();
    }
    return;
  }
  if (t === 'games') {
    if (typeof tabletViewGameId !== 'undefined' && tabletViewGameId && typeof closeTabletView === 'function') {
      closeTabletView();
    }
    if (typeof activeGameId !== 'undefined' && activeGameId != null) {
      activeGameId = null;
      const detail = document.getElementById('gameDetailArea');
      const active = document.getElementById('activeGameArea');
      if (detail) detail.style.display = 'none';
      if (active) active.style.display = 'none';
      if (typeof renderGames === 'function') renderGames();
    }
    return;
  }
  if (t === 'collection') {
    if (typeof _viewingSharedCollOwnerId !== 'undefined' && _viewingSharedCollOwnerId && typeof exitSharedCollectionView === 'function') {
      exitSharedCollectionView();
    }
    if (typeof _historyVisible !== 'undefined' && _historyVisible && typeof toggleCollectionHistory === 'function') {
      toggleCollectionHistory();
    }
    return;
  }
  if (t === 'wishlist') {
    if (typeof _viewingSharedWishlistOwnerId !== 'undefined' && _viewingSharedWishlistOwnerId && typeof exitSharedWishlistView === 'function') {
      exitSharedWishlistView();
    }
    return;
  }
  if (t === 'browse') {
    if (document.getElementById('publicDeckModal')?.classList.contains('open') && typeof closePublicDeckModal === 'function') {
      closePublicDeckModal();
    }
  }
}

/** @param opts.skipRender — set the active tab chrome only; the caller renders
 *  the content itself (boot paint uses this to avoid double-rendering). */
// ── Phone navigation menu ────────────────────────────────────────────────────
// Built from the desktop sidebar rather than written out again: same entries,
// same order, same icons, and it cannot drift when the sidebar changes. The two
// rows the sidebar has no entry for — notifications and settings — are appended.
function _mobNavExtraRows() {
  return [
    { id: 'notif', label: 'Notifications', tab: 'notifications', badge: true,
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' },
    { id: 'settings', label: 'Settings', tab: 'settings',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 008 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H2a2 2 0 110-4h.09A1.65 1.65 0 004.6 8a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 3.6 1.65 1.65 0 0010 2.09V2a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9c.14.63.68 1.1 1.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>' },
  ];
}

function buildMobNavMenu() {
  const menu = document.getElementById('mobNavMenu');
  if (!menu) return;
  const items = [...document.querySelectorAll('#sidebar .sidebar-item')].map(btn => {
    const onclick = btn.getAttribute('onclick') || '';
    const tab = (/showTab\('([^']+)'/.exec(onclick) || [])[1] || '';
    // A feature toggle that hides a sidebar entry (Deck Map) must hide it here
    // too. The toggles set display on the item itself, which is what we read:
    // the sidebar is display:none on phones, so offsetParent tells us nothing.
    const off = btn.hidden || btn.style.display === 'none';
    return { tab: off ? '' : tab, label: btn.dataset.label || tab, icon: btn.querySelector('svg')?.outerHTML || '' };
  }).filter(x => x.tab);
  const row = x => `<button type="button" class="mob-nav-row" data-tab="${x.tab || ''}" data-row="${x.id || x.tab}"
      onclick="showTab('${x.tab}')">
      <span class="mob-nav-row-icon">${x.icon}</span><span class="mob-nav-row-label">${x.label}</span>
      ${x.badge ? '<span class="topbar-notif-badge mob-nav-row-badge" id="mobNavMenuNotifBadge" hidden aria-hidden="true">0</span>' : ''}
    </button>`;
  menu.innerHTML = items.map(row).join('')
    + '<div class="mob-nav-sep"></div>'
    + _mobNavExtraRows().map(row).join('');
  if (typeof refreshNotifUnreadCount === 'function') void refreshNotifUnreadCount();
}

/**
 * Where the menu button lives. Default is beside the page title, which is what
 * the title inset and the two `data-nav-own-row` panes are there for; the
 * setting moves it to the bottom-right corner instead and undoes both.
 */
function _mobNavCornerEnabled() {
  try { return localStorage.getItem('mtg_mob_nav_corner') === '1'; }
  catch { return false; }
}

/**
 * Inner markup for an on/off row in Settings or a menu: the label, then a switch.
 * The switch reads its state from the row's own `.active` class, which every
 * renderer already sets — "Deck themes: on" text, highlighted pills and plain
 * buttons were three ways of saying the same thing.
 */
function toggleRowHtml(label) {
  // Some callers pass a label that is already HTML ("Adds &amp; Cuts"), so a bare & is
  // escaped but an existing entity is left alone.
  const esc = String(label).replace(/&(?![a-zA-Z]+;|#\d+;)/g, '&amp;').replace(/</g, '&lt;');
  return `<span class="toggle-row-label">${esc}</span><span class="toggle-switch" aria-hidden="true"></span>`;
}
globalThis.toggleRowHtml = toggleRowHtml;

function applyMobNavCorner() {
  document.body.classList.toggle('mob-nav-corner', _mobNavCornerEnabled());
}

function renderMobNavCornerSettingBtn() {
  const btn = document.getElementById('settingsMobNavCornerBtn');
  if (!btn) return;
  const on = _mobNavCornerEnabled();
  btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2"/><rect x="8.6" y="8.6" width="4" height="4" rx="1"/></svg>`
    + toggleRowHtml('Corner nav button');
  btn.classList.toggle('active', on);
}

function toggleMobNavCornerSetting() {
  const next = !_mobNavCornerEnabled();
  try { localStorage.setItem('mtg_mob_nav_corner', next ? '1' : '0'); } catch { /* private mode */ }
  applyMobNavCorner();
  renderMobNavCornerSettingBtn();
  closeMobNav();
  _placeMobNavToggle(localStorage.getItem('mtg_active_tab') || 'collection');
  if (typeof showNotif === 'function') {
    showNotif(next
      ? 'Navigation button moved to the bottom-right corner'
      : 'Navigation button back beside the page title');
  }
}

/**
 * Line the menu button up with the page's own title.
 *
 * Only its `top` moves — the button stays a fixed element in the topbar rather
 * than being inserted into the title row, because several tabs rebuild their
 * header on render and would take the button with them. The titles carry a left
 * inset on phones to leave the corner free, so lining up the row is all it
 * takes for the two to read as one. Tabs with no title keep the default corner.
 *
 * `data-nav-own-row` panes opt out of sharing a row. The deck builder is one:
 * opening a deck swaps the "Decks" title out for the deck's own header, which
 * has no room to give, so the pane pads itself down by a row (mobile.css) and
 * the button takes that row alone.
 *
 * None of it applies in corner mode, where the button has a fixed home.
 */
function _placeMobNavToggle(tab) {
  const btn = document.getElementById('mobNavToggle');
  if (!btn || getComputedStyle(btn).display === 'none') return;
  btn.style.top = '';
  if (_mobNavCornerEnabled()) return;
  const pane = document.getElementById('tab-' + tab);
  if (!pane) return;
  const size = btn.offsetHeight || 38;
  const min = 6;
  let top;
  if (pane.hasAttribute('data-nav-own-row')) {
    // Centre on the detail view's back row, which the button shares.
    const back = [...pane.querySelectorAll('.detail-back-row')].find(r => r.offsetParent !== null)?.getBoundingClientRect();
    top = back && back.height > 0
      ? Math.round(back.top + back.height / 2 - size / 2)
      : Math.round(pane.getBoundingClientRect().top - 4);
  } else {
    const r = [...pane.querySelectorAll('.page-title')].find(t => t.offsetParent !== null)?.getBoundingClientRect();
    if (!r || r.height <= 0) return;
    top = Math.round(r.top + r.height / 2 - size / 2);
  }
  if (top >= min) btn.style.top = `${top}px`;
}

/**
 * Whether a pane keeps the top row for the menu button.
 *
 * Only true while something is open inside it: on the deck list and the set
 * list the title shares the button's row like every other tab, and it is the
 * deck's or the set's own header — which starts hard against the left edge and
 * has no inset to give — that has to drop below it.
 */
function setMobNavOwnRow(tab, own) {
  const pane = document.getElementById('tab-' + tab);
  if (!pane || pane.hasAttribute('data-nav-own-row') === !!own) return;
  pane.toggleAttribute('data-nav-own-row', !!own);
  _placeMobNavToggle(localStorage.getItem('mtg_active_tab') || 'collection');
}

function _syncMobNavActive(tab) {
  document.querySelectorAll('#mobNavMenu .mob-nav-row').forEach(r => {
    r.classList.toggle('active', !!tab && r.dataset.tab === tab);
  });
}

function closeMobNav() {
  const menu = document.getElementById('mobNavMenu');
  const btn = document.getElementById('mobNavToggle');
  if (menu) menu.hidden = true;
  if (btn) { btn.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
}

function toggleMobNav(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('mobNavMenu');
  const btn = document.getElementById('mobNavToggle');
  if (!menu) return;
  if (!menu.hidden) { closeMobNav(); return; }
  buildMobNavMenu();
  _syncMobNavActive(localStorage.getItem('mtg_active_tab') || 'collection');
  menu.hidden = false;
  // Anchored to the button: below it where it sits in a title row, above it when
  // it is parked in the bottom-right corner.
  if (btn) {
    const r = btn.getBoundingClientRect();
    if (_mobNavCornerEnabled()) {
      menu.style.top = 'auto';
      menu.style.left = 'auto';
      menu.style.bottom = `${Math.round(Math.max(8, window.innerHeight - r.top + 8))}px`;
      menu.style.right = `${Math.round(Math.max(8, window.innerWidth - r.right))}px`;
    } else {
      menu.style.bottom = 'auto';
      menu.style.right = 'auto';
      menu.style.top = `${Math.round(r.bottom + 6)}px`;
      menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)))}px`;
    }
    btn.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
  }
}

globalThis.setMobNavOwnRow = setMobNavOwnRow;
globalThis.toggleMobNav = toggleMobNav;
globalThis.closeMobNav = closeMobNav;
globalThis.toggleMobNavCornerSetting = toggleMobNavCornerSetting;
globalThis.renderMobNavCornerSettingBtn = renderMobNavCornerSettingBtn;

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const menu = document.getElementById('mobNavMenu');
    if (!menu || menu.hidden) return;
    if (e.target.closest('#mobNavMenu') || e.target.closest('#mobNavToggle')) return;
    closeMobNav();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMobNav(); });
  applyMobNavCorner();
  renderMobNavCornerSettingBtn();
  // The first tab is already active in the markup, so nothing calls showTab for
  // it — seat the button against whatever is on screen once the app is up, and
  // again if the window changes shape.
  const seat = () => _placeMobNavToggle(localStorage.getItem('mtg_active_tab') || 'collection');
  window.addEventListener('load', () => setTimeout(seat, 0));
  window.addEventListener('resize', () => { closeMobNav(); seat(); });
  if (document.readyState === 'complete') setTimeout(seat, 0);
}

function showTab(t, opts) {
  opts = opts || {};
  // Same-tab re-tap from nav chrome → pop to that tab's root view. The menu has
  // to close on the way out: this path returns before the close below, and a
  // menu left open over the view it just reset reads as the tap doing nothing.
  if (!opts.skipRender && _currentShowTabId() === t && _isNavChromeTabPress(t)) {
    closeMobNav();
    _resetActiveTabToRoot(t);
    return;
  }
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.mob-nav-item').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + t).classList.add('active');
  localStorage.setItem('mtg_active_tab', t);
  const sidebarItem = document.querySelector(`.sidebar-item[onclick*="'${t}'"]`);
  if (sidebarItem) sidebarItem.classList.add('active');
  else if (typeof event !== 'undefined' && event?.currentTarget) event.currentTarget.classList.add('active');
  const mobItem = document.querySelector(`.mob-nav-item[data-tab="${t}"]`);
  if (mobItem) mobItem.classList.add('active');
  closeMobNav();
  _syncMobNavActive(t);
  // After the tab's own render, not before it: Trade and others build their
  // header in that render, so the title does not exist yet at this point.
  requestAnimationFrame(() => { _placeMobNavToggle(t); syncFolderTabFades(); });
  // Trade and Games build their tab strips after an async load.
  setTimeout(() => syncFolderTabFades(), 600);
  // Settings tab (mobile): host the web settings dropdown as a full page. The
  // element lives in the topbar dropdown; move it into the page here and move
  // it back when leaving so the topbar menu keeps working on phone and desktop.
  const _settingsDropdown = document.getElementById('settingsDropdown');
  if (_settingsDropdown) {
    if (t === 'settings') {
      document.getElementById('tab-settings')?.appendChild(_settingsDropdown);
      _settingsDropdown.classList.add('settings-as-page');
      if (typeof renderValueExcludeSlider === 'function') renderValueExcludeSlider();
      if (typeof renderPriceChangeSettings === 'function') renderPriceChangeSettings();
    } else if (_settingsDropdown.classList.contains('settings-as-page')) {
      _settingsDropdown.classList.remove('settings-as-page', 'open');
      document.querySelector('header.topbar')?.appendChild(_settingsDropdown);
    }
  }
  // Notifications tab (mobile): the same move as Settings above. The panel is
  // the page rather than a copy of it, so there is one element, one set of ids
  // and one unread count however you reach it.
  const _notifPanelEl = document.getElementById('notifPanel');
  if (_notifPanelEl) {
    if (t === 'notifications') {
      document.getElementById('tab-notifications')?.appendChild(_notifPanelEl);
      _notifPanelEl.classList.add('notif-as-page');
      _notifPanelEl.hidden = false;
      if (typeof _notifState !== 'undefined') _notifState.open = true;
      if (typeof renderNotifPanel === 'function') renderNotifPanel(true);
      if (typeof refreshNotifications === 'function') void refreshNotifications();
    } else if (_notifPanelEl.classList.contains('notif-as-page')) {
      _notifPanelEl.classList.remove('notif-as-page');
      _notifPanelEl.hidden = true;
      if (typeof _notifState !== 'undefined') _notifState.open = false;
      document.querySelector('header.topbar')?.appendChild(_notifPanelEl);
    }
  }
  if (t !== 'collection' && typeof exitSharedCollectionView === 'function' && typeof _viewingSharedCollOwnerId !== 'undefined' && _viewingSharedCollOwnerId) exitSharedCollectionView();
  if (opts.skipRender) return;
  if (t === 'collection') {
    if (typeof syncCollectionHeaderToggles === 'function') syncCollectionHeaderToggles();
    renderCollection();
  }
  if (t === 'sets') {
    if (typeof syncSetsHeaderToggles === 'function') syncSetsHeaderToggles();
    loadSets();
  }
  if (t === 'decks') renderDecks();
  if (t === 'browse') renderBrowseDecks();
  if (t === 'wishlist') renderWishlist();
  if (t === 'trade') renderTrade();
  if (t === 'stats') renderStats();
  if (t === 'games') {
    _renderGamesTab();
    if (typeof loadPlaygroupsPanel === 'function') void loadPlaygroupsPanel();
  }
  if (t === 'deckmap') renderDeckMap();
}

// ── Boot splash ───────────────────────────────────────────────────────────────
// Full-screen overlay defined in index.html; covers the app shell until the
// first data paint. Also reused as the loading state for gate logins.

function bootSplashStatus(msg) {
  const el = document.getElementById('bootSplashStatus');
  if (el && msg) el.textContent = msg;
}

function bootSplashShow(msg) {
  const s = document.getElementById('bootSplash');
  if (!s) return;
  s.style.display = 'flex';
  s.style.opacity = '1';
  if (msg) bootSplashStatus(msg);
}

function bootSplashDone() {
  const s = document.getElementById('bootSplash');
  if (!s || s.style.display === 'none') return;
  s.style.opacity = '0';
  setTimeout(() => { s.style.display = 'none'; }, 300);
}

// ── Custom confirm dialog ─────────────────────────────────────────────────────

let _confirmResolve = null;
let _promptResolve = null;

// Resolves true (OK), false (Cancel / overlay click), or 'alt' when an optional third
// action is given via altLabel — e.g. "Discard" beside "Keep scanning" / "Add".
function showConfirmModal({ title, body, okLabel = 'Continue', cancelLabel = 'Cancel', okClass = 'btn-primary', altLabel = '', altClass = 'btn-outline' } = {}) {
  document.getElementById('confirmModalTitle').textContent = title || '';
  document.getElementById('confirmModalBody').innerHTML = body || '';
  document.getElementById('confirmModalOk').textContent = okLabel;
  document.getElementById('confirmModalOk').className = `btn ${okClass}`;
  document.getElementById('confirmModalCancel').textContent = cancelLabel;
  const alt = document.getElementById('confirmModalAlt');
  if (alt) {
    alt.textContent = altLabel || '';
    alt.className = `btn ${altClass} confirm-modal-alt`;
    alt.hidden = !altLabel;
  }
  document.getElementById('confirmModal').classList.add('open');
  return new Promise(resolve => { _confirmResolve = resolve; });
}

function resolveConfirmModal(result) {
  document.getElementById('confirmModal').classList.remove('open');
  if (_confirmResolve) { _confirmResolve(result); _confirmResolve = null; }
}

function showPromptModal({
  title,
  body,
  defaultValue = '',
  placeholder = '',
  okLabel = 'Continue',
  cancelLabel = 'Cancel',
} = {}) {
  document.getElementById('promptModalTitle').textContent = title || '';
  document.getElementById('promptModalBody').innerHTML = body || '';
  const input = document.getElementById('promptModalInput');
  input.value = defaultValue || '';
  input.placeholder = placeholder || '';
  document.getElementById('promptModalOk').textContent = okLabel;
  document.getElementById('promptModalCancel').textContent = cancelLabel;
  document.getElementById('promptModal').classList.add('open');
  setTimeout(() => input.focus(), 20);
  input.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); resolvePromptModal(input.value); }
    if (e.key === 'Escape') { e.preventDefault(); resolvePromptModal(null); }
  };
  return new Promise(resolve => { _promptResolve = resolve; });
}

function resolvePromptModal(result) {
  document.getElementById('promptModal').classList.remove('open');
  if (_promptResolve) { _promptResolve(result); _promptResolve = null; }
}

function toggleSidebar() {
  document.body.classList.toggle('sidebar-collapsed');
  localStorage.setItem('mtg_sidebar_collapsed', document.body.classList.contains('sidebar-collapsed'));
}

// Map each modal overlay ID to its close/cancel function
const _modalCloseMap = {
  voiceModal:            () => closeVoice(),
  publicDeckModal:       () => closePublicDeckModal(),
  cardDetailModal:       () => closeCardDetail(),
  newDeckModal:          () => closeNewDeckModal(),
  importModal:           () => closeImport(),
  newGameModal:          () => closeNewGameModal(),
  logEventModal:         () => closeLogEventModal(),
  endGameModal:          () => closeEndGameModal(),
  archidektModal:        () => closeArchidektImport(),
  moxfieldModal:         () => closeMoxfieldImport(),
  confirmModal:          () => resolveConfirmModal(false),
  promptModal:           () => resolvePromptModal(null),
  scannerModal:          () => (typeof scnRequestClose === 'function' ? scnRequestClose() : closeScanner()),
  seedModal:             () => closeSeedModal(),
  versionPickerModal:    () => closeVersionPicker(),
  deckTagManagerModal:   () => closeDeckTagManager(),
  deckCardTagModal:      () => closeDeckCardTagPicker(),
  deckExportModal:       () => closeDeckExportModal(),
  deckCompareModal:      () => closeDeckCompare(),
  changeDeckFormatModal:   () => closeChangeDeckFormatModal(),
  deckPlanWizardModal:     () => closeDeckPlanWizard(),
  collectionShareModal:       () => closeCollectionShareModal(),
  commanderPickerModal:  () => closeCommanderEdit(),
  whatsNewModal:         () => { void closeWhatsNewModal(); },
  welcomeModal:          () => closeWelcomeModal(),
};

document.addEventListener('click', e => {
  if (!e.target.classList.contains('modal-overlay')) return;
  const fn = _modalCloseMap[e.target.id];
  if (fn) fn();
});

// ── Card detail swipe navigation (mobile) ────────────────────────────────
(function () {
  let _sx = 0, _sy = 0;
  const overlay = document.getElementById('cardDetailModal');
  if (!overlay) return;
  overlay.addEventListener('touchstart', e => {
    _sx = e.touches[0].clientX;
    _sy = e.touches[0].clientY;
  }, { passive: true });
  overlay.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - _sx;
    const dy = e.changedTouches[0].clientY - _sy;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
    if (typeof navigateCardDetailCollection === 'function') {
      navigateCardDetailCollection(dx < 0 ? 'next' : 'prev');
    }
  }, { passive: true });
})();

function showNotif(msg, isError = false) {
  const el = document.getElementById('notif');
  document.getElementById('notifText').textContent = msg;
  el.querySelector('.notif-icon').textContent = isError ? '✕' : '✓';
  el.querySelector('.notif-icon').style.color = isError ? 'var(--red)' : 'var(--green)';
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}

function applyWhatsNewUnreadUi(n) {
  const count = Math.max(0, Number(n) || 0);
  const btn = document.getElementById('topbarWhatsNewIconBtn');
  const dot = document.getElementById('topbarWhatsNewIconDot');
  const pip = document.getElementById('settingsWhatsNewMenuPip');
  if (btn) {
    btn.style.display = 'inline-flex';
    btn.title = count > 0 ? `What's new — ${count} update${count === 1 ? '' : 's'}` : 'What\'s new';
    btn.setAttribute('aria-label', count > 0 ? `App updates available, ${count}` : 'What\'s new');
  }
  if (dot) dot.hidden = count === 0;
  if (pip) pip.style.display = count > 0 ? 'block' : 'none';
}

async function refreshWhatsNewUpdateBadge() {
  if (document.body.classList.contains('auth-pending')) return;
  try {
    const m = await authFetchDigestMeta();
    applyWhatsNewUnreadUi(m.unreadCount || 0);
  } catch (_) {
    applyWhatsNewUnreadUi(0);
  }
}

async function openWhatsNewFromMenu() {
  if (typeof closeSettingsDropdown === 'function') closeSettingsDropdown();
  try {
    if (typeof isAdmin === 'function' && isAdmin()) {
      const data = await apiFetch('/admin/changelog');
      openWhatsNewModal({ adminEntries: data.entries || [] });
    } else {
      const d = await authFetchDigest();
      openWhatsNewModal(d);
    }
  } catch (_) {
    showNotif('Could not load updates', true);
  }
}

// Canonical HTML escaper for ALL user-authored / cross-user text rendered via
// innerHTML or template strings — safe for both text and attribute contexts.
// Defined here (ui.js loads early) so every later bundled file can use it.
const _HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => _HTML_ESCAPE_MAP[c]);
}

// ── Card-image fade bookkeeping ───────────────────────────────────────────────
// Card grids fade images in on first decode (.card-img-wrap img / .stack-main /
// .deck-search-art img CSS). Grids re-render via innerHTML, which recreates
// every <img> and used to replay that fade — reading as a full "reload" of all
// card art on each edit. URLs that have already faded in once this session are
// tracked here so rebuilt tiles render with .loaded (visible) immediately.
// Already-seen URLs also use loading=eager: keeping lazy under .loaded left blank
// tiles until near-viewport decode (inspector exit / scroll read as a re-pop).
const _imgFadeSeen = new Set();

// The seen set survives reloads: sw.js serves these images from disk on the
// next visit, so replaying a 100-tile fade cascade over instant cache hits
// read as "everything loads again" every session. Cap mirrors the service
// worker's image cache (MAX_ENTRIES 4000) — the two age out together-ish.
const _IMG_FADE_SEEN_LS = 'mtg_img_seen_v1';
const _IMG_FADE_SEEN_MAX = 4000;
let _imgFadeSaveTimer = null;
try {
  const stored = JSON.parse(localStorage.getItem(_IMG_FADE_SEEN_LS) || '[]');
  if (Array.isArray(stored)) for (const u of stored) { if (typeof u === 'string' && u) _imgFadeSeen.add(u); }
} catch (_) { /* private mode / quota */ }

function _imgFadeScheduleSave() {
  if (_imgFadeSaveTimer) return;
  _imgFadeSaveTimer = setTimeout(() => {
    _imgFadeSaveTimer = null;
    try {
      // Insertion order = oldest first; keep the newest MAX entries.
      const list = [..._imgFadeSeen];
      localStorage.setItem(_IMG_FADE_SEEN_LS, JSON.stringify(list.slice(Math.max(0, list.length - _IMG_FADE_SEEN_MAX))));
    } catch (_) { /* private mode / quota */ }
  }, 1500);
}

/** Normalize so el.src (absolute) matches the URL string we put in markup. */
function _imgFadeNormUrl(u) {
  if (!u) return '';
  try {
    const x = new URL(String(u), typeof location !== 'undefined' ? location.href : 'https://local.invalid/');
    return x.origin + x.pathname;
  } catch (_) {
    return String(u);
  }
}

function imgFadeHasSeen(...urls) {
  for (const u of urls) {
    if (u && _imgFadeSeen.has(_imgFadeNormUrl(u))) return true;
  }
  return false;
}

/** onload hook for card <img> tags: record that this URL has been shown. */
function imgFadeSeenMark(el) {
  const u = el && (el.currentSrc || el.src);
  if (!u) return;
  _imgFadeSeen.add(_imgFadeNormUrl(u));
  _imgFadeScheduleSave();
}

/** Render-time check: 'loaded' when any candidate URL already faded in. */
function imgFadeLoadedCls(...urls) {
  return imgFadeHasSeen(...urls) ? 'loaded' : '';
}

/** Prefer eager for already-shown art so rebuilds paint immediately. */
function imgFadeLoadingAttr(...urls) {
  return imgFadeHasSeen(...urls) ? 'eager' : 'lazy';
}

/**
 * Cap a Scryfall image at `normal` (488px wide).
 *
 * A card carries `image` (small) and `imageLarge` (normal) by this app's
 * convention, but decks that arrived from an import can hold a whole size
 * bigger in each — normal in `image`, large in `imageLarge`. Nothing in the app
 * draws a card wider than about 300 CSS px, so `large` is never the right
 * answer: opening one such deck pulled 13.9 MB of card art, most of it
 * resolution no tile can show. Its own decks looked faster only because that
 * art was already in the browser's cache.
 */
function cardImgCapNormal(url) {
  const u = String(url || '');
  if (!u) return u;
  // Scryfall serves `normal` as .jpg ONLY — png/… needs its extension swapped too,
  // or the rewrite points at a URL that does not exist and the tile renders broken.
  if (/^https:\/\/cards\.scryfall\.io\/png\//.test(u)) {
    return u.replace(/^(https:\/\/cards\.scryfall\.io\/)png\//, '$1normal/').replace(/\.png(\?|$)/, '.jpg$1');
  }
  return u.replace(/^(https:\/\/cards\.scryfall\.io\/)(large|border_crop)\//, '$1normal/');
}

/**
 * Build the src/srcset/loading/decoding attributes for a card thumbnail.
 * Cards carry both `image` (Scryfall small ~146px) and `imageLarge` (normal ~488px).
 * Small-tile grids serve the small image on standard displays and only upgrade to
 * normal on hi-DPR screens via the 2x descriptor — big bandwidth/decode win, no
 * visible quality loss. The 'large' view (220px tiles) needs normal even at 1x.
 * Returns '' when the card has no image (caller should render its placeholder).
 * Includes class="loaded" for already-seen images (fade bookkeeping above), so
 * callers must not add their own class attribute.
 */
function cardThumbAttrs(card, view) {
  const small = card && card.image;
  const normal = card && card.imageLarge;
  const big = normal || small, lil = small || normal;
  if (!big) return '';
  const useSmall = view !== 'large';
  const src = useSmall ? lil : big;
  const srcset = (useSmall && lil && big && lil !== big)
    ? ` srcset="${escapeHtml(lil)} 1x, ${escapeHtml(big)} 2x"` : '';
  const seen = imgFadeHasSeen(src, srcset ? big : '');
  return `src="${escapeHtml(src)}"${srcset} loading="${seen ? 'eager' : 'lazy'}" decoding="async"${seen ? ' class="loaded"' : ''}`;
}

function _escapeWhatsNewHtml(s) {
  return escapeHtml(s);
}

function openWhatsNewModal(digest) {
  const overlay = document.getElementById('whatsNewModal');
  const body = document.getElementById('whatsNewModalBody');
  const adminNote = document.getElementById('whatsNewAdminNote');
  if (!overlay || !body || !digest) return;

  const esc = _escapeWhatsNewHtml;
  const isAdminView = Array.isArray(digest.adminEntries);
  if (adminNote) adminNote.hidden = !isAdminView;

  const parts = [];

  const renderEntry = (f, opts = {}) => {
    const area = f.area ? ` <span class="whats-new-area">${esc(f.area)}</span>` : '';
    const at = f.at != null ? f.at : f.published_at;
    const when = at ? new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
    const deleteBtn = opts.adminId
      ? `<button type="button" class="btn btn-danger-ghost btn-sm whats-new-delete-btn" title="Remove from database" onclick="deleteChangelogEntry(event, ${opts.adminId})">Delete</button>`
      : '';
    return `<li class="whats-new-item-row">${deleteBtn}<div class="whats-new-item-body"><span class="whats-new-item-title">${esc(f.title)}</span>${area}`
      + `<div class="whats-new-item-summary">${esc(f.summary || '')}</div>`
      + (when ? `<div class="whats-new-item-date">${esc(when)}</div>` : '')
      + `</div></li>`;
  };

  if (isAdminView) {
    const entries = digest.adminEntries;
    parts.push('<p class="whats-new-lead">All release notes — delete removes the row from the database for every user.</p>');
    if (entries.length) {
      parts.push('<ul class="whats-new-list whats-new-list--admin">');
      for (const e of entries) {
        parts.push(renderEntry({
          title: e.title,
          summary: e.summary,
          area: e.area,
          at: e.published_at,
        }, { adminId: e.id }));
      }
      parts.push('</ul>');
    } else {
      parts.push('<p class="whats-new-lead" style="color:var(--text3)">No changelog entries in the database.</p>');
    }
  } else {
    if (digest.features && digest.features.length) {
      parts.push('<div class="whats-new-section"><h3 class="whats-new-h">What\'s new</h3><ul class="whats-new-list">');
      for (const f of digest.features) parts.push(renderEntry(f));
      parts.push('</ul></div>');
    }

    if (digest.older && digest.older.length) {
      parts.push('<div class="whats-new-section"><h3 class="whats-new-h" style="color:var(--text3)">Previously</h3><ul class="whats-new-list whats-new-list--older">');
      for (const f of digest.older) parts.push(renderEntry(f));
      parts.push('</ul></div>');
    }

    if (!parts.length) {
      parts.push('<p class="whats-new-lead" style="color:var(--text3)">No updates yet.</p>');
    }
  }

  body.innerHTML = parts.join('');
  overlay.classList.add('open');
}

async function deleteChangelogEntry(ev, id) {
  ev?.stopPropagation?.();
  ev?.preventDefault?.();
  if (typeof isAdmin !== 'function' || !isAdmin()) return;
  const entryId = parseInt(String(id), 10);
  if (!Number.isFinite(entryId) || entryId <= 0) return;
  const ok = await showConfirmModal({
    title: 'Delete release note?',
    body: 'This permanently removes the entry from the database. Users will no longer see it in What\'s new.',
    okLabel: 'Delete',
    okClass: 'btn-danger',
  });
  if (!ok) return;
  try {
    await apiDelete(`/admin/changelog/${entryId}`);
    showNotif('Release note deleted');
    const data = await apiFetch('/admin/changelog');
    openWhatsNewModal({ adminEntries: data.entries || [] });
    void refreshWhatsNewUpdateBadge();
  } catch (e) {
    showNotif(e.message || 'Could not delete entry', true);
  }
}
window.deleteChangelogEntry = deleteChangelogEntry;

async function closeWhatsNewModal() {
  document.getElementById('whatsNewModal')?.classList.remove('open');
  try {
    await authChangelogAck();
    if (currentUser && typeof currentUser === 'object') currentUser.changelogAckAt = Date.now();
  } catch (_) {}
  void refreshWhatsNewUpdateBadge();
}

// ── First-time mobile welcome modal ──────────────────────────────────────
// Shown the first time an account opens the app on a phone/tablet, then never
// again (tracked server-side via accounts.mobile_welcome_seen_at). Opening on a
// desktop neither shows nor marks it, so a later phone visit still triggers it.

/** True on touch-primary devices (phones/tablets), false on desktops/laptops. */
function _isMobileWelcomeDevice() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

function maybeShowWelcome() {
  if (!currentUser || typeof currentUser !== 'object') return;
  if (currentUser.mobileWelcomeSeenAt != null) return;
  if (!_isMobileWelcomeDevice()) return;
  openWelcomeModal();
}

function openWelcomeModal() {
  document.getElementById('welcomeModal')?.classList.add('open');
}

async function closeWelcomeModal() {
  document.getElementById('welcomeModal')?.classList.remove('open');
  if (!currentUser || typeof currentUser !== 'object' || currentUser.mobileWelcomeSeenAt != null) return;
  // Mark seen in-memory immediately so it can't reappear this session, then
  // persist. (If the persist call fails — e.g. server not yet restarted — it
  // simply re-shows on a future fresh session, which is the intended fallback.)
  currentUser.mobileWelcomeSeenAt = Date.now();
  try { await authWelcomeAck(); } catch (_) {}
}

/* ── (i) help tooltips ──────────────────────────────────────────────────────
   These live inside scrolling, backdrop-filtered panels (settings menu, deck
   options menu, card inspector). Those panels clip an absolutely-positioned
   tooltip, and backdrop-filter makes them the containing block for `fixed`
   too — so the tooltip is moved to <body> while shown and clamped to the
   viewport, then put back exactly where it came from. */
(function initHelpTooltips() {
  if (typeof document === 'undefined') return;
  let shown = null;
  let placeholder = null;

  function hide() {
    if (!shown) return;
    // The anchor's panel can re-render while the tooltip is parked in <body>,
    // which detaches the placeholder. Drop the tooltip instead of leaving it
    // orphaned there; the next render rebuilds it anyway.
    if (!placeholder.isConnected) shown.remove();
    else placeholder.replaceWith(shown);
    shown.classList.remove('help-tip-portal');
    shown.removeAttribute('style');
    shown = null;
    placeholder = null;
  }

  function show(wrap) {
    const tip = wrap.querySelector('.deck-cut-help-tooltip, .tooltip');
    if (!tip) return;
    if (tip === shown) return;
    hide();
    shown = tip;
    placeholder = document.createComment('help-tip');
    tip.replaceWith(placeholder);
    document.body.appendChild(tip);
    tip.classList.add('help-tip-portal');

    const r = wrap.getBoundingClientRect();
    tip.style.visibility = 'hidden';
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const pad = 8;
    let left = Math.min(r.left, window.innerWidth - w - pad);
    if (left < pad) left = pad;
    let top = r.bottom + pad;
    // Flip above when there is no room below.
    if (top + h > window.innerHeight - pad) {
      const above = r.top - h - pad;
      top = above >= pad ? above : Math.max(pad, window.innerHeight - h - pad);
    }
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    tip.style.visibility = '';
  }

  document.addEventListener('pointerover', e => {
    const wrap = e.target.closest && e.target.closest('.deck-cut-help');
    if (wrap) show(wrap);
    else if (shown && !(e.target.closest && e.target.closest('.help-tip-portal'))) hide();
  });
  document.addEventListener('focusin', e => {
    const wrap = e.target.closest && e.target.closest('.deck-cut-help');
    if (wrap) show(wrap);
  });
  document.addEventListener('focusout', e => {
    if (e.target.closest && e.target.closest('.deck-cut-help')) hide();
  });
  // A portaled tooltip would otherwise hang in place while its anchor moves.
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
})();

/* ── Card reference lists ───────────────────────────────────────────────────
   Cards referenced in the UI are plain text links inside a collapsible list —
   click one to open the inspector. Collapsed by default so long lists never
   dominate a panel. */
function cardRefLinkHtml(name, opts) {
  const o = opts || {};
  const label = String(name || '');
  const qty = Number(o.qty) > 1 ? `<span class="card-link-qty">&times;${Number(o.qty)}</span>` : '';
  return `<button type="button" class="card-link${o.className ? ' ' + o.className : ''}"`
    + ` title="${escapeHtml(label)}" ${o.attrs || ''}>${escapeHtml(label)}${qty}</button>`;
}


/* ── Data disclosure ────────────────────────────────────────────────────────
   Every page credits the upstream data the app fetches. Defined once here and
   mounted into each page shell: `[data-data-disclosure]` hosts under <main> and
   in the sign-in gate (index.html), plus the public deck page (_pdvDeckHtml in
   browse.js). Keep the list honest — it must match what the app actually calls:
   Scryfall (api/cards/svgs), EDHREC (json.edhrec.com), MTGJSON price snapshots
   feeding card_price_daily, the TCGplayer API, and the Archidekt/Moxfield
   import proxies in server.js. */
const DATA_DISCLOSURE_LINKS = {
  scryfall:    'https://scryfall.com',
  edhrec:      'https://edhrec.com',
  mtgjson:     'https://mtgjson.com',
  tcgplayer:   'https://www.tcgplayer.com',
  cardkingdom: 'https://www.cardkingdom.com',
  cardmarket:  'https://www.cardmarket.com',
  archidekt:   'https://archidekt.com',
  moxfield:    'https://www.moxfield.com',
  fanContent:  'https://company.wizards.com/en/legal/fancontentpolicy',
};

function _dataDisclosureLink(key, label) {
  return `<a href="${DATA_DISCLOSURE_LINKS[key]}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

/**
 * Footer markup for the data disclosure.
 * @param {{compact?: boolean, className?: string}} [opts] compact drops the
 *        legal paragraph (tight shells like the sign-in gate).
 */
function dataDisclosureHtml(opts) {
  const o = opts || {};
  const L = _dataDisclosureLink;
  const sources =
    `Card data, images and mana symbols from ${L('scryfall', 'Scryfall')}. `
    + `Deck and commander statistics from ${L('edhrec', 'EDHREC')}. `
    + `Market prices from ${L('mtgjson', 'MTGJSON')} daily snapshots and the `
    + `${L('tcgplayer', 'TCGplayer')} API, covering TCGplayer, `
    + `${L('cardkingdom', 'Card Kingdom')} and ${L('cardmarket', 'Cardmarket')}. `
    + `Deck imports are fetched from ${L('archidekt', 'Archidekt')} and `
    + `${L('moxfield', 'Moxfield')} when you start one.`;
  const legal =
    `MTG Archive is unofficial Fan Content permitted under the Wizards of the Coast `
    + `${L('fanContent', 'Fan Content Policy')}. Not approved or endorsed by Wizards. `
    + `Portions of the materials used are property of Wizards of the Coast. `
    + `&copy;Wizards of the Coast LLC. The sources above are independent services; `
    + `they neither endorse nor are affiliated with MTG Archive.`;
  // No role="contentinfo": the app footer lives inside <main>, where that landmark
  // is invalid, and the gate/public-page copies would duplicate it.
  return `<footer class="app-footer${o.className ? ' ' + o.className : ''}">`
    + `<p class="app-footer-sources">${sources}</p>`
    + (o.compact ? '' : `<p class="app-footer-legal">${legal}</p>`)
    + `</footer>`;
}

/** Fill every `[data-data-disclosure]` host in the static shell. Idempotent. */
function mountDataDisclosure() {
  document.querySelectorAll('[data-data-disclosure]').forEach(host => {
    if (host.dataset.disclosureMounted === '1') return;
    host.innerHTML = dataDisclosureHtml({ compact: host.dataset.dataDisclosure === 'compact' });
    host.dataset.disclosureMounted = '1';
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountDataDisclosure);
else mountDataDisclosure();

// ── Folder-tab strips: show which way there is more to scroll ────────────────
// A strip that overflows (Trade's five tabs on a phone) gets an edge fade on the
// side with more tabs, and the selected tab is scrolled into view when picked, so
// a tab cut off at the edge never reads as the end of the row.
function syncFolderTabFades(root) {
  (root || document).querySelectorAll('.deck-folder-tabs').forEach(strip => {
    if (!strip.offsetParent) return;
    const max = strip.scrollWidth - strip.clientWidth;
    strip.classList.toggle('has-more-right', max > 2 && strip.scrollLeft < max - 2);
    strip.classList.toggle('has-more-left', max > 2 && strip.scrollLeft > 2);
  });
}
globalThis.syncFolderTabFades = syncFolderTabFades;
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', e => {
    if (e.target?.classList?.contains('deck-folder-tabs')) syncFolderTabFades(e.target.parentElement);
  }, true);
  document.addEventListener('click', e => {
    const tab = e.target?.closest?.('.deck-ftab');
    if (!tab) return;
    requestAnimationFrame(() => {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      syncFolderTabFades();
    });
  }, true);
  window.addEventListener('resize', () => syncFolderTabFades());
}

// ── Add cards → Search: fold the quick filters on phones ─────────────────────
// Type, Color, My sets only, All printings and Sort stay one tap away behind a
// "Filters" button, which counts the ones in use so a filtered search never
// looks unfiltered.
function _findActiveFilterCount() {
  let n = 0;
  ['findTypeMenuBtn', 'findColorMenuBtn', 'findMySetsOnlyBtn'].forEach(id => {
    if (document.getElementById(id)?.classList.contains('active')) n++;
  });
  if (document.getElementById('findAllPrintingsChk')?.checked) n++;
  if (document.getElementById('findCardSort')?.value) n++;
  return n;
}
function syncFindFiltersToggle() {
  const row = document.querySelector('.find-quick-row');
  const btn = document.getElementById('findFiltersToggleBtn');
  const label = document.getElementById('findFiltersToggleLabel');
  if (!row || !btn || !label) return;
  const n = _findActiveFilterCount();
  label.textContent = n ? `Filters (${n})` : 'Filters';
  btn.classList.toggle('active', row.classList.contains('is-expanded') || n > 0);
  btn.setAttribute('aria-expanded', row.classList.contains('is-expanded') ? 'true' : 'false');
}
function toggleFindQuickFilters() {
  document.querySelector('.find-quick-row')?.classList.toggle('is-expanded');
  syncFindFiltersToggle();
}
globalThis.toggleFindQuickFilters = toggleFindQuickFilters;
globalThis.syncFindFiltersToggle = syncFindFiltersToggle;
if (typeof document !== 'undefined') {
  ['click', 'change'].forEach(type => document.addEventListener(type, e => {
    if (e.target?.closest?.('.find-quick-row, .glass-menu')) setTimeout(syncFindFiltersToggle, 0);
  }, true));
}
