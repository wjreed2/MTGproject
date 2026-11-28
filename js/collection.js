// Collection tab — rendering, filtering, card detail modal

// ── Shared collection view state ──────────────────────────────────────────────
let _viewingSharedCollOwnerId = null;

function _getCollectionSource() {
  if (!_viewingSharedCollOwnerId) return collection;
  const sc = (typeof sharedCollections !== 'undefined' ? sharedCollections : [])
    .find(s => s.ownerId === _viewingSharedCollOwnerId);
  return sc ? sc.cards : collection;
}

function viewSharedCollection(ownerId) {
  _viewingSharedCollOwnerId = ownerId;
  // The owner changed, so any cached history is someone else's. With the panel
  // open, the old render would otherwise keep showing YOUR events — undo
  // buttons included — under another person's collection.
  _sharedCollHistory = null;
  closeCollectionShareModal();
  showTab('collection');
  _syncSharedCollectionBanner();
  renderCollection();
  if (_historyVisible) {
    renderCollectionHistory();
    _fetchSharedCollHistory(ownerId);
  }
  updateStats();
}

function exitSharedCollectionView() {
  _viewingSharedCollOwnerId = null;
  _sharedCollHistory = null;
  _syncSharedCollectionBanner();
  renderCollection();
  if (_historyVisible) renderCollectionHistory();
  updateStats();
}

function _syncSharedCollectionBanner() {
  const banner = document.getElementById('sharedCollViewBanner');
  if (!banner) return;
  if (!_viewingSharedCollOwnerId) {
    banner.style.display = 'none';
    return;
  }
  const sc = (typeof sharedCollections !== 'undefined' ? sharedCollections : [])
    .find(s => s.ownerId === _viewingSharedCollOwnerId);
  banner.style.display = 'flex';
  document.getElementById('sharedCollBannerLabel').textContent =
    `Viewing ${sc?.ownerEmail ?? 'shared'} collection`;
}

// ── Scryfall-like query parser ────────────────────────────────────────────────
const NEW_CARD_WINDOW_MS = 30 * 60 * 1000;
let _collectionTagSearchDebounce = null;

function isRecentlyAdded(card) {
  const addedAt = Number(card?.addedAt || 0);
  return addedAt > 0 && (Date.now() - addedAt) <= NEW_CARD_WINDOW_MS;
}

/**
 * Lowercase blob for collection search: main oracle + each face (MDFC / lessons).
 * Memoized per card object (WeakMap, keyed on the oracleText source so metadata
 * hydrates invalidate) — the search filter used to rebuild + lowercase this per
 * name term, per card, per keystroke.
 */
const _oracleHaystackCache = new WeakMap();
function _collectionOracleHaystack(c) {
  if (!c || typeof c !== 'object') return '';
  const src = String(c.oracleText || '');
  const hit = _oracleHaystackCache.get(c);
  if (hit && hit.src === src) return hit.text;
  const parts = [];
  const main = src.trim();
  if (main) parts.push(main);
  if (Array.isArray(c.cardFaces)) {
    for (const f of c.cardFaces) {
      const t = String(f?.oracleText || '').trim();
      if (t && !main.includes(t)) parts.push(t);
    }
  }
  const text = parts.join('\n').toLowerCase();
  _oracleHaystackCache.set(c, { src, text });
  return text;
}

function _cmpNum(a, op, b) {
  if (op === ':' || op === '=')  return a === b;
  if (op === '>')                return a > b;
  if (op === '>=')               return a >= b;
  if (op === '<')                return a < b;
  if (op === '<=')               return a <= b;
  if (op === '!=' || op === '<>') return a !== b;
  return true;
}

// Matches key:value, key>=value, key:"quoted value", with optional spaces around operator
const _SEARCH_TOKEN_RE = /(-?)(\w+)\s*(>=|<=|!=|<>|[:=><])\s*(?:"([^"]*)"|((?:[^\s"]+)))/g;

function _parseSearchGroup(group) {
  const tokens = [];
  const nameTerms = [];
  const cleaned = group.replace(/\bAND\b/gi, ' ').replace(_SEARCH_TOKEN_RE, (_f, neg, key, op, qv, bv) => {
    tokens.push({ neg: neg === '-', key: key.toLowerCase(), op, val: (qv !== undefined ? qv : bv ?? '').toLowerCase() });
    return ' ';
  });
  cleaned.trim().split(/\s+/).filter(w => w && !/^AND$/i.test(w)).forEach(t => nameTerms.push(t.toLowerCase()));
  return { tokens, nameTerms };
}

function parseSearchQuery(raw) {
  const orGroups = raw.split(/\bOR\b/i).map(_parseSearchGroup);
  return { tokens: orGroups[0]?.tokens || [], nameTerms: orGroups[0]?.nameTerms || [], orGroups };
}

function matchToken(card, tok) {
  const { neg, key, op, val } = tok;
  const typeLine = (card.type || '').toLowerCase();
  let hit = false;

  if (key === 't' || key === 'type') {
    hit = typeLine.includes(val);
  } else if (key === 'is' || key === 'has') {
    if (val === 'legendary')              hit = typeLine.includes('legendary');
    else if (val === 'foil')              hit = !!card.foil;
    else if (val === 'nonfoil')           hit = !card.foil;
    else if (val === 'new' || val === 'recent') hit = isRecentlyAdded(card);
    else if (val === 'multicolor' || val === 'multi') hit = (card.colors||[]).length > 1;
    else if (val === 'colorless')         hit = (card.colors||[]).length === 0;
    else if (val === 'token')             hit = typeLine.includes('token');
    else if (val === 'spell')             hit = !typeLine.includes('land');
    else hit = true;
  } else if (key === 'cmc' || key === 'mv' || key === 'manavalue') {
    hit = _cmpNum(card.cmc || 0, op, parseFloat(val));
  } else if (key === 'qty' || key === 'q') {
    hit = _cmpNum(card.qty || 1, op, parseFloat(val));
  } else if (key === 'r' || key === 'rarity') {
    const rm = { c:'common', u:'uncommon', r:'rare', m:'mythic' };
    hit = (card.rarity||'').toLowerCase() === (rm[val] || val);
  } else if (key === 's' || key === 'e' || key === 'set') {
    hit = (card.set||'').toLowerCase() === val;
  } else if (key === 'c' || key === 'color' || key === 'ci') {
    const _CN = { white:'W', blue:'U', black:'B', red:'R', green:'G', colorless:'C', multicolor:'M', multi:'M' };
    const resolved = _CN[val] || val;
    if (resolved === 'M') {
      hit = (card.colors||[]).length > 1;
    } else {
      const parsed = resolved.toUpperCase().replace(/[^WUBRGC]/g, '').split('').filter((ch, i, a) => a.indexOf(ch) === i);
      const cardColors = [...new Set((card.colors || []).filter(Boolean).map(x => String(x).toUpperCase()))];
      const hasColorless = parsed.includes('C');
      const parsedColors = parsed.filter(ch => ch !== 'C');
      if (hasColorless) {
        if (cardColors.length === 0) hit = true;
        else if (!parsedColors.length) hit = false;
        else hit = cardColors.every(ch => parsedColors.includes(ch));
      } else {
        hit = parsed.length > 0
          && cardColors.length > 0
          && cardColors.every(ch => parsed.includes(ch));
      }
    }
  } else if (key === 'name' || key === 'n') {
    hit = (card.name||'').toLowerCase().includes(val);
  } else if (key === 'o' || key === 'oracle') {
    // Match the locally-stored oracle text, OR the server-resolved set of collection
    // uids whose catalog oracle text contains the term (fills the gap for cards whose
    // stored blob has no oracleText). See scheduleOracleMatchFetch().
    const serverSet = _oracleMatchSets.get(val);
    hit = _collectionOracleHaystack(card).includes(val)
       || (serverSet instanceof Set && serverSet.has(card.uid));
  } else if (key === 'tag' || key === 'tags') {
    const stored = Array.isArray(card.roleTags)
      ? card.roleTags.map(t => String(t || '').toLowerCase()).filter(Boolean)
      : [];
    const live = (typeof _roleTagsForCard === 'function')
      ? _roleTagsForCard(card).map(t => String(t || '').toLowerCase()).filter(Boolean)
      : [];
    const tags = [...new Set([...stored, ...live])];
    if (val === 'untagged') hit = tags.length === 0;
    else hit = tags.some(t => t.includes(val));
  } else {
    hit = true; // unknown key — don't filter out
  }

  return neg ? !hit : hit;
}

/**
 * Does a card match a collection-style search query (name terms + t:/o:/r:/mv:/
 * is:/s:/qty:/tag: operators, OR groups)? Extracted so other views (the Trade
 * tab's tradelist & wishlist filters) search exactly like the collection bar.
 */
let _lastParsedSearch = { q: null, orGroups: null };
function cardMatchesSearchQuery(c, query) {
  const q = String(query || '').trim();
  if (!q) return true;
  // The filter loop calls this once per card with an identical query string —
  // parse (regex split + tokenization) once per distinct query, not per card.
  if (_lastParsedSearch.q !== q) {
    _lastParsedSearch = { q, orGroups: parseSearchQuery(q).orGroups };
  }
  const orGroups = _lastParsedSearch.orGroups;
  return orGroups.some(({ tokens, nameTerms }) => {
    if (nameTerms.length && !nameTerms.every(t =>
      (c.name||'').toLowerCase().includes(t) ||
      (c.set||'').toLowerCase().includes(t) ||
      (c.setName||'').toLowerCase().includes(t) ||
      (c.type||'').toLowerCase().includes(t) ||
      _collectionOracleHaystack(c).includes(t)
    )) return false;
    return tokens.every(tok => matchToken(c, tok));
  });
}

/**
 * Apply the collection's filter set to any card list. `f` is a plain state
 * object: { starred, searchQ, colors:Set, rarity, types:Set, flags:Set,
 * cmcMin, cmcMax }. Shared so the Trade tab filters cards identically.
 */
function applyCardFilters(cards, f) {
  let out = cards;
  if (f.starred) out = out.filter(c => c.starred);

  // Scryfall-like text search (name + t:/o:/r:/mv:/is:/s:/qty: operators).
  if (String(f.searchQ || '').trim()) out = out.filter(c => cardMatchesSearchQuery(c, f.searchQ));

  // Color pills (mono-subset allowed; C = colorless).
  if (f.colors && f.colors.size > 0) {
    const selected = [...f.colors];
    const selectedHasColorless = selected.includes('C');
    const selectedColors = selected.filter(c => c !== 'C');
    out = out.filter(c => {
      const cardColors = [...new Set((c.colors || []).filter(Boolean).map(x => String(x).toUpperCase()))];
      if (selectedHasColorless) {
        if (cardColors.length === 0) return true;
        if (!selectedColors.length) return false;
        return cardColors.every(col => selectedColors.includes(col));
      }
      if (!cardColors.length) return false;
      return cardColors.every(col => selected.includes(col));
    });
  }

  if (f.rarity) out = out.filter(c => c.rarity === f.rarity);

  if (f.types && f.types.size > 0) {
    out = out.filter(c => {
      const t = (c.type || '').toLowerCase();
      return [...f.types].some(type => t.includes(type));
    });
  }
  if (f.flags && f.flags.has('legendary')) out = out.filter(c => (c.type || '').toLowerCase().includes('legendary'));
  if (f.flags && f.flags.has('foil'))      out = out.filter(c => !!c.foil);
  if (f.flags && f.flags.has('nonfoil'))   out = out.filter(c => !c.foil);
  if (f.flags && f.flags.has('new'))       out = out.filter(c => isRecentlyAdded(c));
  if (f.cmcMin != null)                    out = out.filter(c => (c.cmc || 0) >= f.cmcMin);
  if (f.cmcMax != null)                    out = out.filter(c => (c.cmc || 0) <= f.cmcMax);
  // The collection picks discrete values instead of a range. QUICK_CMC_MAX is
  // the last option and stands for "that much or more", so nothing above it
  // becomes unreachable.
  if (f.cmcValues && f.cmcValues.size) {
    out = out.filter(c => {
      const v = Math.max(0, Math.round(Number(c.cmc) || 0));
      return f.cmcValues.has(v) || (v > QUICK_CMC_MAX && f.cmcValues.has(QUICK_CMC_MAX));
    });
  }
  return out;
}

/** Sort a card list by the collection's sort keys (returns a new array). */
function sortCardList(cards, sortKey) {
  if (sortKey === 'change_pct' || sortKey === 'change_usd') {
    const mode = sortKey === 'change_pct' ? 'pct' : 'usd';
    const dir = currentChangeDirection === 'low' ? 'low' : 'high';
    const vendors = typeof getPriceChangeVendorEnabled === 'function'
      ? getPriceChangeVendorEnabled()
      : { tcg: true, ck: true };
    return [...cards].sort((a, b) => {
      const ka = _cardChangeSortKey(a, mode, vendors);
      const kb = _cardChangeSortKey(b, mode, vendors);
      const aMiss = ka == null;
      const bMiss = kb == null;
      if (aMiss && bMiss) return (a.name || '').localeCompare(b.name || '');
      if (aMiss) return 1;
      if (bMiss) return -1;
      const cmp = dir === 'low' ? ka - kb : kb - ka;
      return cmp || (a.name || '').localeCompare(b.name || '');
    });
  }
  const sorts = {
    name:      (a,b) => (a.name||'').localeCompare(b.name||''),
    cmc:       (a,b) => (a.cmc||0) - (b.cmc||0),
    price_tcg: (a,b) => getTCGPriceForCard(b) - getTCGPriceForCard(a),
    price_ck:  (a,b) => getCKPriceForCard(b) - getCKPriceForCard(a),
    set:       (a,b) => (a.set||'').localeCompare(b.set||'') || (a.number - b.number),
    added:     (a,b) => (b.addedAt||0) - (a.addedAt||0),
  };
  return [...cards].sort(sorts[sortKey] || sorts.name);
}

function _cardCompareDateForTimeframe(card, timeframe, customDate) {
  if (timeframe === 'since_added') {
    return typeof msToUtcDateString === 'function'
      ? msToUtcDateString(card?.firstAddedAt || card?.addedAt)
      : null;
  }
  return typeof resolvePriceChangeCompareDate === 'function'
    ? resolvePriceChangeCompareDate(timeframe, customDate)
    : null;
}

function _cardChangeSortKey(card, mode, vendors) {
  const date = _cardCompareDateForTimeframe(card, currentChangeTimeframe, currentChangeCustomDate);
  if (!date || !card?.scryfallId) return null;
  const rec = typeof getCachedPriceAt === 'function' ? getCachedPriceAt(card.scryfallId, date) : null;
  if (!rec) return null;
  const vals = [];
  if (vendors.tcg) {
    const d = getCardVendorDelta(card, 'tcg', rec);
    if (d) vals.push(mode === 'pct' ? d.pct : d.usd);
  }
  if (vendors.ck) {
    const d = getCardVendorDelta(card, 'ck', rec);
    if (d) vals.push(mode === 'pct' ? d.pct : d.usd);
  }
  if (!vals.length) return null;
  return currentChangeDirection === 'low' ? Math.min(...vals) : Math.max(...vals);
}

function _htmlVendorPriceDelta(card, vendor, timeframe, customDate, mode) {
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { show: true };
  if (prefs.show === false) return '';
  const vendors = typeof getPriceChangeVendorEnabled === 'function'
    ? getPriceChangeVendorEnabled()
    : { tcg: true, ck: true };
  if (vendor === 'tcg' && !vendors.tcg) return '';
  if (vendor === 'ck' && !vendors.ck) return '';
  const date = _cardCompareDateForTimeframe(card, timeframe, customDate);
  if (!date || !card?.scryfallId) return '';
  const rec = typeof getCachedPriceAt === 'function' ? getCachedPriceAt(card.scryfallId, date) : null;
  const delta = getCardVendorDelta(card, vendor, rec);
  if (!delta) return '';
  const cls = priceDeltaClass(delta);
  const text = formatPriceDeltaText(delta, mode);
  const titleTf = timeframe === 'custom' ? (typeof escapeHtml === 'function' ? escapeHtml(customDate || 'custom') : String(customDate || 'custom'))
    : timeframe === 'since_added' ? 'since added' : `past ${timeframe}`;
  return `<span class="price-delta ${cls}" title="${vendor.toUpperCase()} change (${titleTf})">${text}</span>`;
}

function _htmlCardPriceBadges(card, ctx) {
  // Card badges show only the selected primary source (Settings → Displayed price source).
  // `ctx` {primary, prefs} lets renderCollection resolve settings once per pass instead
  // of several localStorage reads per card on the hottest render path.
  const primary = ctx?.primary
    || (typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg');
  const price = primary === 'ck' ? getCKPriceForCard(card) : getTCGPriceForCard(card);
  const prefs = ctx?.prefs || (typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { mode: 'pct', timeframe: 'month', customDate: '' });
  const delta = price
    ? _htmlVendorPriceDelta(card, primary, prefs.timeframe, prefs.customDate, prefs.mode)
    : '';
  return `
    <div class="card-prices">
      ${price ? `<span class="price-badge ${primary === 'ck' ? 'price-ck' : 'price-tcg'}">${card.foil ? '✦ ' : ''}$${price.toFixed(2)}${delta}</span>` : ''}
      ${card.qty > 1 ? `<span class="price-badge price-qty" style="margin-left:auto">x${card.qty}</span>` : ''}
    </div>`;
}

let _priceChangeLoadGen = 0;

/** Ensure compare prices are cached for display + optional sort timeframe. Re-renders when done. */
async function ensureCollectionPriceChangeData(cards) {
  const list = cards || _getCollectionSource() || [];
  if (!list.length) return;
  if (typeof fetchPricesAt !== 'function') return;
  // Never compete with boot /collection hydrate — heavy price joins were starving loads
  // and leaving the UI stuck on an empty collection shell.
  if (typeof isAppDataSynced === 'function' && !isAppDataSynced()) return;

  const gen = ++_priceChangeLoadGen;
  const display = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { mode: 'pct', timeframe: 'month', customDate: '' };
  const needSort = currentSort === 'change_pct' || currentSort === 'change_usd';

  const jobs = [];
  let willFetch = false;

  const cacheHas = (sid, date) => {
    if (!sid || !date) return true;
    if (typeof _pricesAtCacheHas === 'function') return _pricesAtCacheHas(String(sid).toLowerCase(), date);
    return false;
  };

  const enqueueFixed = (tf, custom) => {
    if (tf === 'since_added') return;
    const date = resolvePriceChangeCompareDate(tf, custom);
    if (!date) return;
    const ids = list.map(c => c.scryfallId).filter(Boolean);
    if (ids.some(id => !cacheHas(id, date))) willFetch = true;
    jobs.push(fetchPricesAt(ids, date));
  };

  const enqueueSinceAdded = () => {
    const items = list
      .filter(c => c?.scryfallId)
      .map(c => ({
        scryfallId: c.scryfallId,
        date: msToUtcDateString(c.firstAddedAt || c.addedAt),
      }))
      .filter(it => it.date);
    if (!items.length) return;
    if (items.some(it => !cacheHas(it.scryfallId, it.date))) willFetch = true;
    jobs.push(fetchPricesAtItems(items));
  };

  // Always load latest snapshot prices so tile “now” matches the inspector / price-log
  // (stored blob prices are often stale and inflated deltas).
  if (typeof getLatestPricesRequestDate === 'function') {
    enqueueFixed('custom', getLatestPricesRequestDate());
  }

  enqueueFixed(display.timeframe, display.customDate);
  if (display.timeframe === 'since_added') enqueueSinceAdded();

  if (needSort) {
    if (currentChangeTimeframe === 'since_added') {
      if (display.timeframe !== 'since_added') enqueueSinceAdded();
    } else {
      const sameAsDisplay = currentChangeTimeframe === display.timeframe
        && (currentChangeTimeframe !== 'custom'
          || currentChangeCustomDate === display.customDate);
      if (!sameAsDisplay) enqueueFixed(currentChangeTimeframe, currentChangeCustomDate);
    }
  }

  // Even when everything is already cached, still overlay latest prices onto rows —
  // a mid-session hydrate can leave stale blob deltas. But only REPAINT when the
  // overlay actually changed a row (or fresh data arrived): the unconditional
  // repaint used to make every collection render run twice.
  const runApplyAndPaint = (opts) => {
    const onlyIfChanged = !!(opts && opts.onlyIfChanged);
    let changed = 0;
    if (typeof applyLatestPriceLogToCards === 'function') {
      changed = applyLatestPriceLogToCards(list);
      if (changed > 0 && typeof save === 'function' && !_viewingSharedCollOwnerId) {
        save('collection');
      }
    }
    if (onlyIfChanged && changed === 0) return; // grid already reflects these prices
    if (typeof renderCollection === 'function') renderCollection({ skipPriceFetch: true });
    else if (typeof updateStats === 'function') updateStats();
    if (_cardDetailCurrentCard && document.getElementById('cardDetailModal')?.classList.contains('open')) {
      const owned = !!(collection || []).find(c => c.uid === _cardDetailCurrentUid);
      if (typeof _patchCardDetailInspectorDom === 'function') {
        _patchCardDetailInspectorDom(_cardDetailCurrentCard, owned);
      }
    }
  };

  if (!jobs.length || !willFetch) {
    runApplyAndPaint({ onlyIfChanged: true });
    return;
  }

  try {
    await Promise.all(jobs);
  } catch (_) { /* cache helpers swallow */ }
  if (gen !== _priceChangeLoadGen) return;
  runApplyAndPaint();
}

function syncCollectionChangeSortControls() {
  const sortSel = document.getElementById('collectionSortSelect');
  if (sortSel && sortSel.value !== currentSort) sortSel.value = currentSort;
  const wrap = document.getElementById('collectionChangeSortControls');
  if (!wrap) return;
  const active = currentSort === 'change_pct' || currentSort === 'change_usd';
  wrap.hidden = !active;
  const tfSel = document.getElementById('collectionChangeTf');
  if (tfSel && tfSel.value !== currentChangeTimeframe) tfSel.value = currentChangeTimeframe;
  const dirSel = document.getElementById('collectionChangeDir');
  if (dirSel && dirSel.value !== currentChangeDirection) dirSel.value = currentChangeDirection;
  const custom = document.getElementById('collectionChangeCustomDate');
  if (custom) {
    custom.hidden = currentChangeTimeframe !== 'custom';
    if (currentChangeCustomDate && custom.value !== currentChangeCustomDate) {
      custom.value = currentChangeCustomDate;
    }
  }
}

function onCollectionChangeTf(v) {
  currentChangeTimeframe = v || 'month';
  localStorage.setItem('mtg_sort_change_tf', currentChangeTimeframe);
  syncCollectionChangeSortControls();
  renderCollection();
}

function onCollectionChangeDir(v) {
  currentChangeDirection = v === 'low' ? 'low' : 'high';
  localStorage.setItem('mtg_sort_change_dir', currentChangeDirection);
  renderCollection();
}

function onCollectionChangeCustomDate(v) {
  currentChangeCustomDate = String(v || '').trim();
  if (currentChangeCustomDate) localStorage.setItem('mtg_sort_change_custom', currentChangeCustomDate);
  else localStorage.removeItem('mtg_sort_change_custom');
  renderCollection();
}

function getFilteredCollection() {
  const cards = applyCardFilters([..._getCollectionSource()], {
    starred: showStarredCardsOnly, searchQ,
    colors: colorFilters, rarity: currentRarity,
    types: quickFilters.types, flags: quickFilters.flags,
    cmcValues: quickFilters.cmc,
  });
  return sortCardList(cards, currentSort);
}

/** Resolve oracle ids + batch-load Scryfall tags so `tag:` search can use `_roleTagsForCard` (collection never runs deck tag refresh). */
async function hydrateOracleTagsForCollectionIfNeeded() {
  if (!collection.length) return;
  if (typeof _resolveOracleIdForCard !== 'function' || typeof _fetchScryfallTagsForDeckOracleIds !== 'function') return;
  if (typeof loadTagOverrides === 'function') await loadTagOverrides();

  const needResolve = [];
  for (const c of collection) {
    const raw = c?.oracleId || (typeof _scryOracleByPrintId !== 'undefined' && c?.scryfallId ? _scryOracleByPrintId.get(c.scryfallId) : null) || '';
    const hasOid = raw && typeof _isUuidLike === 'function' && _isUuidLike(String(raw));
    if (!hasOid && (c?.scryfallId || (c?.set && c?.number) || c?.name)) needResolve.push(c);
  }
  const CHUNK = 12;
  for (let i = 0; i < needResolve.length; i += CHUNK) {
    await Promise.all(needResolve.slice(i, i + CHUNK).map(c => _resolveOracleIdForCard(c)));
  }

  const oidsMissingTags = new Set();
  for (const c of collection) {
    const raw = c?.oracleId || (typeof _scryOracleByPrintId !== 'undefined' && c?.scryfallId ? _scryOracleByPrintId.get(c.scryfallId) : null) || '';
    const oid = raw && typeof _isUuidLike === 'function' && _isUuidLike(String(raw)) ? String(raw).toLowerCase() : '';
    if (oid && typeof _scryTagsByOracleId !== 'undefined' && _scryTagsByOracleId && !_scryTagsByOracleId.has(oid)) {
      oidsMissingTags.add(oid);
    }
  }
  const batch = [...oidsMissingTags];
  if (batch.length) await _fetchScryfallTagsForDeckOracleIds(batch);
}

function _collectionNeedsOracleTextBackfill() {
  if (!collection.length) return false;
  for (const c of collection) {
    if ((c?.oracleText || '').trim()) continue;
    if (c?.scryfallId || (c?.set && c?.number) || c?.name) return true;
  }
  return false;
}

/** Resolve print metadata from Scryfall so `oracleText` is filled (for `o:` search and older rows). */
async function hydrateCollectionOracleTextBackfill() {
  if (!collection.length) return;
  if (typeof _resolveOracleIdForCard !== 'function') return;
  if (typeof loadTagOverrides === 'function') await loadTagOverrides();
  const need = [];
  for (const c of collection) {
    if ((c?.oracleText || '').trim()) continue;
    if (!c?.scryfallId && !(c?.set && c?.number) && !c?.name) continue;
    need.push(c);
  }
  const CHUNK = 12;
  for (let i = 0; i < need.length; i += CHUNK) {
    await Promise.all(need.slice(i, i + CHUNK).map(c => _resolveOracleIdForCard(c)));
  }
}

function _collectionNeedsTagHydrate() {
  if (!collection.length) return false;
  if (typeof _isUuidLike !== 'function') return false;
  for (const c of collection) {
    const raw = c?.oracleId || (typeof _scryOracleByPrintId !== 'undefined' && c?.scryfallId ? _scryOracleByPrintId.get(c.scryfallId) : null);
    if (raw && _isUuidLike(String(raw))) {
      const oid = String(raw).toLowerCase();
      if (typeof _scryTagsByOracleId !== 'undefined' && _scryTagsByOracleId && !_scryTagsByOracleId.has(oid)) return true;
    } else if (c?.scryfallId && typeof _scryOracleByPrintId !== 'undefined' && !_scryOracleByPrintId.has(c.scryfallId)) {
      return true;
    }
  }
  return false;
}

function scheduleCollectionTagHydrateIfNeeded() {
  const q = String(searchQ || '');
  const wantsTags = /\b(tag|tags)\s*:/i.test(q);
  if (!wantsTags) return;
  if (!_collectionNeedsTagHydrate()) return;
  clearTimeout(_collectionTagSearchDebounce);
  const pending = q;
  _collectionTagSearchDebounce = setTimeout(async () => {
    if (pending !== searchQ) return;
    if (/\b(tag|tags)\s*:/i.test(searchQ) && _collectionNeedsTagHydrate()) {
      try { await hydrateOracleTagsForCollectionIfNeeded(); } catch (_) {}
    }
    if (pending !== searchQ) return;
    renderCollection();
  }, 320);
}

// ── Server-side oracle-text (`o:`) search ─────────────────────────────────────
// The client can't match oracle text it doesn't have (collection blobs often omit it),
// and shipping the whole catalog's text to the browser is too heavy. Instead, when an
// `o:` query is typed we ask the server which of THIS account's collection cards have
// catalog oracle text matching the term, cache the resulting uid set per term, and union
// it into matchToken. Runs on demand only — never on the collection-load path.
let _oracleMatchSets = new Map();     // term(lowercased) -> Set<uid>
let _oracleMatchPending = new Set();  // terms currently being fetched
let _oracleMatchDebounce = null;

function _extractOracleTerms(q) {
  const terms = [];
  const re = /\b(?:o|oracle)\s*:\s*(?:"([^"]*)"|([^\s"]+))/gi;
  let m;
  while ((m = re.exec(String(q || ''))) !== null) {
    const v = (m[1] !== undefined ? m[1] : (m[2] || '')).toLowerCase().trim();
    if (v.length >= 2) terms.push(v);
  }
  return [...new Set(terms)];
}

async function _fetchOracleMatchSet(term) {
  if (_oracleMatchSets.has(term) || _oracleMatchPending.has(term)) return;
  _oracleMatchPending.add(term);
  try {
    const data = await apiFetch(`/collection/oracle-search?q=${encodeURIComponent(term)}`);
    _oracleMatchSets.set(term, new Set(data?.uids || []));
  } catch (_) {
    // leave unset → matchToken falls back to the client-side haystack only
  } finally {
    _oracleMatchPending.delete(term);
  }
}

function scheduleOracleMatchFetch(q) {
  const missing = _extractOracleTerms(q)
    .filter(t => !_oracleMatchSets.has(t) && !_oracleMatchPending.has(t));
  if (!missing.length) return;
  clearTimeout(_oracleMatchDebounce);
  _oracleMatchDebounce = setTimeout(async () => {
    await Promise.all(missing.map(_fetchOracleMatchSet));
    renderCollection();
  }, 300);
}

// ── Quick-filter chip helpers ─────────────────────────────────────────────────

function toggleQuickType(type, btn) {
  if (quickFilters.types.has(type)) quickFilters.types.delete(type);
  else quickFilters.types.add(type);
  btn.classList.toggle('active', quickFilters.types.has(type));
  _syncQuickFilterUI(); renderCollection();
}

function toggleQuickFlag(flag, btn) {
  if (quickFilters.flags.has(flag)) quickFilters.flags.delete(flag);
  else {
    // Foil/nonfoil are mutually exclusive
    if (flag === 'foil')    quickFilters.flags.delete('nonfoil');
    if (flag === 'nonfoil') quickFilters.flags.delete('foil');
    quickFilters.flags.add(flag);
  }
  document.querySelectorAll('[data-qflag]').forEach(b =>
    b.classList.toggle('active', quickFilters.flags.has(b.dataset.qflag))
  );
  _syncQuickFilterUI(); renderCollection();
}

const QUICK_CMC_MAX = 12;
const QUICK_CMC_OPTIONS = Array.from({ length: QUICK_CMC_MAX + 1 }, (_, i) => i);

function _syncQuickCmcUi() {
  const btn = document.getElementById('cmcFilterMenuBtn');
  if (!btn) return;
  const n = quickFilters.cmc.size;
  btn.textContent = n > 0 ? `Mana Value (${n})` : 'Mana Value';
  btn.classList.toggle('active', n > 0);
}

function toggleQuickCmc(v) {
  if (quickFilters.cmc.has(v)) quickFilters.cmc.delete(v);
  else quickFilters.cmc.add(v);
  _syncQuickCmcUi();
  _syncQuickFilterUI();
  renderCollection();
}

function closeCmcFilterMenu() {
  document.querySelectorAll('.cmc-menu').forEach(m => m.remove());
  document.getElementById('cmcFilterMenuBtn')?.setAttribute('aria-expanded', 'false');
}

function toggleCmcFilterMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  const open = !!document.querySelector('.cmc-menu');
  closeQuickFilterMenu();
  closeColorFilterMenu();
  closeCmcFilterMenu();
  if (!open) _openCmcFilterMenu();
}

function _openCmcFilterMenu() {
  const btn = document.getElementById('cmcFilterMenuBtn');
  if (!btn) return;
  const menu = document.createElement('div');
  menu.className = 'glass-menu qf-menu cmc-menu';
  for (const v of QUICK_CMC_OPTIONS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'glass-menu-item' + (quickFilters.cmc.has(v) ? ' selected' : '');
    item.textContent = v === QUICK_CMC_MAX ? `${v}+` : String(v);
    item.addEventListener('click', e => {
      e.stopPropagation();
      toggleQuickCmc(v);
      const scroll = menu.scrollTop;
      setTimeout(() => {
        closeCmcFilterMenu();
        _openCmcFilterMenu();
        const next = document.querySelector('.cmc-menu');
        if (next) next.scrollTop = scroll;
      }, 0);
    });
    menu.appendChild(item);
  }
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  const margin = 8;
  const maxH = Math.min(320, window.innerHeight - margin * 2);
  menu.style.maxHeight = maxH + 'px';
  const h = Math.min(menu.offsetHeight, maxH);
  const w = menu.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below >= h + 12 ? r.bottom + 6 : Math.max(margin, r.top - h - 6);
  menu.style.top = Math.min(top, window.innerHeight - h - margin) + 'px';
  menu.style.left = Math.min(Math.max(margin, r.left), window.innerWidth - w - margin) + 'px';
  btn.setAttribute('aria-expanded', 'true');

  const drop = e => {
    if (!menu.isConnected) {
      window.removeEventListener('resize', drop, true);
      window.removeEventListener('scroll', drop, true);
      return;
    }
    if (e && e.target && menu.contains(e.target)) return;
    closeCmcFilterMenu();
    window.removeEventListener('resize', drop, true);
    window.removeEventListener('scroll', drop, true);
  };
  window.addEventListener('resize', drop, true);
  window.addEventListener('scroll', drop, true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', () => closeCmcFilterMenu());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCmcFilterMenu(); });
}

function clearQuickFilters() {
  quickFilters.types.clear(); quickFilters.flags.clear();
  quickFilters.cmc.clear();
  // The collection's type/flag chips are gone — they are the "Type & more" menu
  // now, which reads its ticks from quickFilters on each repaint. The old
  // `.filter-chip` sweep here was unscoped, so with no collection chips left it
  // would only have reached the find-card modal's chips and cleared those.
  _syncQuickCmcUi();
  colorFilters.clear();
  _syncColorFilterUi();
  // Rarity and Starred live on the same row and filter the same grid, but Clear
  // used to leave both applied — so clearing "everything" still hid most of the
  // collection, with the rarity dropdown still reading Rare and no way to get
  // back except reselecting All Rarities by hand.
  currentRarity = '';
  const rarity = document.getElementById('rarityFilterSelect');
  if (rarity) {
    rarity.value = '';
    // The native select is hidden behind a glass trigger; without this the
    // button keeps the old label while the filter underneath is gone.
    if (typeof _glassSelectSyncLabels === 'function') _glassSelectSyncLabels();
  }
  showStarredCardsOnly = false;
  document.getElementById('starFilterBtn')?.classList.remove('active');
  _syncQuickFilterUI(); renderCollection();
}

function _syncQuickFilterUI() {
  const total = quickFilters.types.size + quickFilters.flags.size +
    quickFilters.cmc.size +
    (currentRarity ? 1 : 0) + (showStarredCardsOnly ? 1 : 0) + colorFilters.size;
  const btn = document.getElementById('clearChipsBtn');
  if (btn) { btn.style.display = total > 0 ? '' : 'none'; btn.textContent = `✕ Clear (${total})`; }
  _syncQuickFilterMenuUi();
  _syncColorFilterUi();
  _syncQuickCmcUi();
}

// ── Phone quick filters: one multi-select menu ───────────────────────────────
// The chip row is nowrap inside an overflow-x container, so on a phone most of
// the eleven type/flag chips sat off-screen behind a scroll almost nobody finds.
// Phones get a single trigger instead, opening a checklist of the same options
// that stays open while you pick several.
// Built to match the card inspector's pin-to-deck menu exactly: the same
// .glass-menu / .glass-menu-item markup, the same .selected tick for what is on,
// the same body-anchored fixed positioning, and the same repaint-after-toggle so
// several can be picked without reopening. See _openCardDetailPinMenu.
const QUICK_FILTER_OPTIONS = [
  ['type', 'creature', 'Creature'],
  ['type', 'instant', 'Instant'],
  ['type', 'sorcery', 'Sorcery'],
  ['type', 'artifact', 'Artifact'],
  ['type', 'enchantment', 'Enchantment'],
  ['type', 'planeswalker', 'Planeswalker'],
  ['type', 'land', 'Land'],
  ['flag', 'legendary', 'Legendary'],
  ['flag', 'foil', 'Foil'],
  ['flag', 'nonfoil', 'Non-foil'],
  ['flag', 'new', 'New'],
];

function _quickFilterSelectedCount() {
  return quickFilters.types.size + quickFilters.flags.size;
}

/** Trigger label only — the menu itself repaints rather than syncing in place. */
function _syncQuickFilterMenuUi() {
  const btn = document.getElementById('quickFilterMenuBtn');
  if (!btn) return;
  const n = _quickFilterSelectedCount();
  btn.textContent = n > 0 ? `Type & more (${n})` : 'Type & more';
  btn.classList.toggle('active', n > 0);
}

function closeQuickFilterMenu() {
  // `.qf-menu` is the shared glass-menu LOOK (colour, CMC, find, wishlist, sets, trade
  // all wear it). Matching on it here removed — and reported as "already open" — any of
  // those, which left the Type & more button dead while another filter menu was up.
  document.querySelectorAll('.quick-filter-menu').forEach(m => m.remove());
  document.getElementById('quickFilterMenuBtn')?.setAttribute('aria-expanded', 'false');
}

function toggleQuickFilterMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  const open = !!document.querySelector('.quick-filter-menu');
  // The toggles stopPropagation, so the document-click closers never fire for a tap on a
  // sibling filter button — without this the two menus sit stacked on top of each other.
  closeCmcFilterMenu();
  closeColorFilterMenu();
  closeQuickFilterMenu();
  if (!open) _openQuickFilterMenu();
}

function _openQuickFilterMenu() {
  const btn = document.getElementById('quickFilterMenuBtn');
  if (!btn) return;

  const menu = document.createElement('div');
  menu.className = 'glass-menu qf-menu quick-filter-menu';
  for (const [kind, value, label] of QUICK_FILTER_OPTIONS) {
    const on = kind === 'type' ? quickFilters.types.has(value) : quickFilters.flags.has(value);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'glass-menu-item' + (on ? ' selected' : '');
    item.textContent = label;
    item.addEventListener('click', e => {
      e.stopPropagation();
      if (kind === 'type') toggleQuickType(value, item);
      else toggleQuickFlag(value, item);
      // Repaint so the new tick shows and several can be picked in one visit.
      // The list scrolls on a phone, and a fresh menu starts at the top — so
      // toggling anything below the fold threw you back up and the next tap
      // landed on the wrong row. Carry the scroll offset across the repaint.
      const scroll = menu.scrollTop;
      setTimeout(() => {
        closeQuickFilterMenu();
        _openQuickFilterMenu();
        const next = document.querySelector('.quick-filter-menu');
        if (next) next.scrollTop = scroll;
      }, 0);
    });
    menu.appendChild(item);
  }

  // Body-anchored: the filter row is overflow-x:auto, so a menu positioned
  // inside it would grow that row's scroll area instead of overlaying the page.
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  const margin = 8;
  const maxH = Math.min(320, window.innerHeight - margin * 2);
  menu.style.maxHeight = maxH + 'px';
  const h = Math.min(menu.offsetHeight, maxH);
  const w = menu.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below >= h + 12 ? r.bottom + 6 : Math.max(margin, r.top - h - 6);
  menu.style.top = Math.min(top, window.innerHeight - h - margin) + 'px';
  menu.style.left = Math.min(Math.max(margin, r.left), window.innerWidth - w - margin) + 'px';
  btn.setAttribute('aria-expanded', 'true');

  // Anchored to a rect, so scrolling the page or resizing invalidates it — but
  // scrolling WITHIN the menu must not close it, and a menu already replaced by
  // the repaint above must retire its own listener rather than close the new one.
  const drop = e => {
    if (!menu.isConnected) {
      window.removeEventListener('resize', drop, true);
      window.removeEventListener('scroll', drop, true);
      return;
    }
    if (e && e.target && menu.contains(e.target)) return;
    closeQuickFilterMenu();
    window.removeEventListener('resize', drop, true);
    window.removeEventListener('scroll', drop, true);
  };
  window.addEventListener('resize', drop, true);
  window.addEventListener('scroll', drop, true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', () => closeQuickFilterMenu());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeQuickFilterMenu(); });
}

// ── Chunked grid rendering (M1) ──────────────────────────────────────────────
// The grid used to be built as ONE innerHTML string for the entire filtered
// collection — a multi-hundred-ms parse + layout stall on every render for
// large collections. Now: the first screenful-plus-buffer renders synchronously
// and the remainder streams in rAF-sized chunks, generation-guarded so a newer
// render cancels the tail. Offscreen tiles additionally skip layout/paint via
// content-visibility (see the #cardGrid .card-item rule in main.css).
let _collectionRenderGen = 0;
const _COLLECTION_RENDER_FIRST = 150;
// 400 is a measured balance, not a guess. On a 4x-throttled phone with a
// 5,000-card collection the tail costs ~725ms of scripting whatever the chunk
// size; the size only decides how it is spread. 100 splits it into 34 chunks
// whose per-chunk overhead dominates (2235ms total), 1200 finishes soonest
// (746ms) but with 150-200ms frames that swallow taps. 400 sits between: 907ms
// total, worst frame 96ms. Making this smaller "for phones" measurably hurts.
const _COLLECTION_RENDER_CHUNK = 400;
// Phone-only: how many tiles to build before waiting for the reader to scroll.
// Several screenfuls at any column count, so the pause is never visible.
const _COLLECTION_LAZY_BUDGET = 400;

let _collectionLazyObserver = null;
/**
 * Watch for the end of the grid coming into view, then hand control back to the
 * streaming step. Generation-guarded like the stream itself, so a filter change
 * mid-scroll cannot resume rendering the list it just replaced.
 */
function _armCollectionLazyTail(grid, gen, resume) {
  if (_collectionLazyObserver) { _collectionLazyObserver.disconnect(); _collectionLazyObserver = null; }
  if (typeof IntersectionObserver !== 'function') { requestAnimationFrame(resume); return; }
  const sentinel = grid.lastElementChild;
  if (!sentinel) { requestAnimationFrame(resume); return; }
  const io = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    io.disconnect();
    if (_collectionLazyObserver === io) _collectionLazyObserver = null;
    if (gen !== _collectionRenderGen) return;
    resume();
  }, { root: null, rootMargin: '800px 0px' }); // start early enough to feel seamless
  io.observe(sentinel);
  _collectionLazyObserver = io;
}

function _renderCollectionTiles(grid, cards, tileHtml) {
  const gen = ++_collectionRenderGen;
  // Retire any pending lazy-tail watcher up front: its sentinel is about to be
  // replaced. (The generation check would make it a no-op anyway; this just
  // avoids leaving an observer attached to a detached node until it fires.)
  if (_collectionLazyObserver) { _collectionLazyObserver.disconnect(); _collectionLazyObserver = null; }
  // Hold the grid's height while the tail streams in so a mid-scroll re-render
  // (e.g. the price repaint) doesn't collapse the page and yank the scroll.
  const prevH = grid.offsetHeight;
  if (prevH > 0 && cards.length > _COLLECTION_RENDER_FIRST) {
    grid.style.minHeight = prevH + 'px';
  }
  grid.innerHTML = cards.slice(0, _COLLECTION_RENDER_FIRST).map(tileHtml).join('');
  if (cards.length <= _COLLECTION_RENDER_FIRST) {
    grid.style.minHeight = '';
    return;
  }
  let idx = _COLLECTION_RENDER_FIRST;
  // Phones stop after a few screenfuls and resume as you approach the end.
  // Building every tile up front is the single biggest main-thread cost of
  // opening this tab — ~690ms of blocked scripting for 5,000 cards at 4x CPU
  // throttle, which on a real phone is seconds of the app not answering taps.
  // Desktop keeps streaming to completion, where it was never a problem.
  const lazy = _gamesIsPhone();
  const step = () => {
    if (gen !== _collectionRenderGen) return; // superseded by a newer render
    const tab = document.getElementById('tab-collection');
    if (tab && !tab.classList.contains('active')) return; // tab re-entry re-renders fully
    const end = Math.min(idx + _COLLECTION_RENDER_CHUNK, cards.length);
    let html = '';
    for (let i = idx; i < end; i++) html += tileHtml(cards[i]);
    grid.insertAdjacentHTML('beforeend', html);
    idx = end;
    if (idx >= cards.length) { grid.style.minHeight = ''; return; }
    if (lazy && idx >= _COLLECTION_LAZY_BUDGET) {
      grid.style.minHeight = '';
      _armCollectionLazyTail(grid, gen, () => { idx += 0; step(); });
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderCollection(opts) {
  const skipPriceFetch = !!(opts && opts.skipPriceFetch);
  const grid = document.getElementById('cardGrid');
  const empty = document.getElementById('collectionEmpty');
  if (!grid || !empty) return;

  // Rebuilding the grid while the Collection tab is hidden is pure waste — the
  // scanner/voice/import flows used to trigger it per added card. showTab and
  // renderHydratedAppShell both re-render on every tab entry, so skip the DOM
  // work and only refresh the always-visible topbar stats.
  const tab = document.getElementById('tab-collection');
  if (tab && !tab.classList.contains('active')) {
    try { updateStats(); } catch (_) {}
    return;
  }

  let cards;
  try {
    cards = getFilteredCollection();
  } catch (e) {
    console.warn('[collection] filter/sort failed, showing unsorted:', e);
    cards = [...(_getCollectionSource() || [])];
  }
  const isSharedView = !!_viewingSharedCollOwnerId;
  const source = _getCollectionSource();

  try {
    syncCollectionChangeSortControls();
    _syncCollectionViewControls();
  } catch (_) {}

  if (!source || source.length === 0) {
    grid.style.display = 'none';
    empty.style.display = isSharedView ? 'none' : 'block';
    try { updateStats(); } catch (_) {}
    return;
  }
  grid.style.display = 'grid';
  empty.style.display = 'none';

  // Resolve price display settings once per render pass (see _htmlCardPriceBadges)
  const _badgeCtx = {
    primary: typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg',
    prefs: typeof getPriceDeltaDisplayPrefs === 'function'
      ? getPriceDeltaDisplayPrefs()
      : { mode: 'pct', timeframe: 'month', customDate: '' },
  };

  try {
    const isListView = currentView === 'list';
    const tileHtml = (c) => {
      const tileImg = c.imageLarge || c.image;
      const setCode = String(c.set || '').toUpperCase();
      const placeholder = isListView
        ? '<div class="card-img-placeholder">?</div>'
        : `<div class="card-img-placeholder"><svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="1"><rect x="2" y="2" width="20" height="20" rx="2"/><path d="M8 12h8M12 8v8"/></svg><span>${setCode}</span></div>`;
      const setLine = isListView
        ? `<div style="font-size:0.78rem;color:var(--text3)">${setCode} • ${(typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(c) : (c.type || '')).split('—')[0].trim()}</div>`
        : '';
      return `
      <div class="card-item" onclick="openCardDetail('${c.uid}')">
        <div class="card-img-wrap${c.foil ? ' foil' : ''}">
          ${tileImg ? `<img ${cardThumbAttrs(c, currentView)} alt="${escapeHtml(c.name)}" onload="this.classList.add('loaded');imgFadeSeenMark(this)" onerror="this.classList.add('loaded')">` : placeholder}
          ${_htmlFoilOverlay(c)}
          ${!isSharedView && isRecentlyAdded(c) ? `<div class="card-new-badge" title="New card"></div>` : ''}
          ${!isSharedView ? `<button type="button" class="collection-card-star${c.starred ? ' is-starred' : ''}" data-card-uid="${c.uid}" onclick="toggleCardStar('${c.uid}',event)" aria-pressed="${c.starred ? 'true' : 'false'}" aria-label="${c.starred ? 'Unstar card' : 'Star card'}">${c.starred ? '★' : '☆'}</button>` : ''}
        </div>
        <div class="card-meta">
          <div class="card-name">${escapeHtml(c.name)}</div>
          ${setLine}
          ${_htmlCardPriceBadges(c, _badgeCtx)}
        </div>
      </div>`;
    };
    _renderCollectionTiles(grid, cards, tileHtml);
  } catch (e) {
    console.error('[collection] render failed:', e);
  }

  try { updateStats(cards); } catch (_) {}
  if (!skipPriceFetch) {
    // Defer so paint + collection hydrate aren't blocked by price-history work.
    setTimeout(() => { void ensureCollectionPriceChangeData(source); }, 0);
  }
}

/** One “unique” per printing: foil + non-foil of the same Scryfall card share one key. */
function _collectionUniqueCardKey(c) {
  if (!c) return '';
  let sid = c.scryfallId;
  if (!sid && c.uid) {
    const u = String(c.uid);
    if (/_f$|_n$/.test(u)) sid = u.replace(/_[fn]$/, '');
    else sid = u;
  }
  if (sid) return 'sid:' + String(sid).toLowerCase();
  const nm = String(c.name || '').split('//')[0].trim().toLowerCase();
  return nm ? 'nm:' + nm : '';
}

function _rowExcludedFromValueTotalsByThreshold(c, floorArg) {
  const floor = floorArg !== undefined
    ? floorArg
    : (typeof getValueExcludeBelowUsd === 'function' ? getValueExcludeBelowUsd() : 0);
  if (!floor || floor <= 0) return false;
  const unit = typeof getUnitMarketMaxUsd === 'function'
    ? getUnitMarketMaxUsd(c)
    : Math.max(getTCGPriceForCard(c), getCKPriceForCard(c));
  return unit < floor;
}

function _priceChangeTfShortLabel(tf, customDate) {
  const t = String(tf || 'month');
  if (t === 'day') return '1 day';
  if (t === 'week') return '1 week';
  if (t === 'month') return '1 month';
  if (t === 'year') return '1 year';
  if (t === 'since_added') return 'Since added';
  if (t === 'custom') return customDate || 'Custom';
  return t;
}

/** Greatest enabled-vendor change for display prefs (High / max). */
function _cardTopMoverChange(card, mode, vendors, timeframe, customDate) {
  const date = _cardCompareDateForTimeframe(card, timeframe, customDate);
  if (!date || !card?.scryfallId) return null;
  const rec = typeof getCachedPriceAt === 'function' ? getCachedPriceAt(card.scryfallId, date) : null;
  if (!rec) return null;
  const deltas = [];
  if (vendors.tcg) {
    const d = getCardVendorDelta(card, 'tcg', rec);
    if (d) deltas.push(d);
  }
  if (vendors.ck) {
    const d = getCardVendorDelta(card, 'ck', rec);
    if (d) deltas.push(d);
  }
  if (!deltas.length) return null;
  let best = deltas[0];
  let bestKey = mode === 'pct' ? best.pct : best.usd;
  for (let i = 1; i < deltas.length; i++) {
    const d = deltas[i];
    const k = mode === 'pct' ? d.pct : d.usd;
    if (k > bestKey) { best = d; bestKey = k; }
  }
  return { delta: best, key: bestKey };
}

let _statValueTotals = { tcg: 0, ck: 0, enabled: { tcg: true, ck: true } };
let _priceModalSliderActive = false;

function openPriceInfoModal(event) {
  if (event) event.stopPropagation();
  const modal = document.getElementById('priceInfoModal');
  if (!modal) return;
  // Refresh totals before opening (modal not yet open, so the updateStats hook no-ops)
  if (typeof updateStats === 'function') { try { updateStats(); } catch (_) {} }
  _renderPriceInfoModal();
  modal.classList.add('open');
}

function closePriceInfoModal() {
  document.getElementById('priceInfoModal')?.classList.remove('open');
}

function _refreshPriceInfoModalIfOpen() {
  if (_priceModalSliderActive) return; // don't rebuild the slider mid-drag
  if (document.getElementById('priceInfoModal')?.classList.contains('open')) _renderPriceInfoModal();
}

/** Top movers for the modal table, by current delta prefs. */
function _priceModalMoverRows(limit) {
  const rows = typeof getFilteredCollection === 'function' ? getFilteredCollection() : collection;
  const prefs = getPriceDeltaDisplayPrefs();
  const vendors = getPriceChangeVendorEnabled();
  const scored = [];
  for (const c of rows || []) {
    const hit = _cardTopMoverChange(c, prefs.mode, vendors, prefs.timeframe, prefs.customDate);
    if (!hit || hit.key == null || !Number.isFinite(hit.key)) continue;
    scored.push({ card: c, delta: hit.delta, key: hit.key });
  }
  scored.sort((a, b) => b.key - a.key || String(a.card.name || '').localeCompare(String(b.card.name || '')));
  return scored.slice(0, limit || 10);
}

function _renderPriceInfoModal() {
  const body = document.getElementById('priceInfoModalBody');
  if (!body) return;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (s => String(s ?? ''));
  const t = _statValueTotals;
  const primary = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  const prefs = getPriceDeltaDisplayPrefs();
  const floor = typeof getValueExcludeBelowUsd === 'function' ? getValueExcludeBelowUsd() : 0;
  const tfLabel = _priceChangeTfShortLabel(prefs.timeframe, prefs.customDate);

  const valueRows = [];
  if (t.enabled.tcg) valueRows.push({ key: 'tcg', name: 'TCGplayer', val: t.tcg });
  if (t.enabled.ck) valueRows.push({ key: 'ck', name: 'Card Kingdom', val: t.ck });

  // Deltas are scored across all enabled vendors (same as the old movers strip), so the
  // table shows name + delta only — pairing a cross-vendor delta with the primary
  // vendor's price read as broken data ($0.00 next to a real move).
  const showDeltas = prefs.show !== false;
  const movers = showDeltas ? _priceModalMoverRows(10) : [];
  const moverRowsHtml = movers.map(({ card, delta }) => {
    const uid = card.uid || (card.scryfallId ? card.scryfallId + (card.foil ? '_f' : '_n') : '');
    const uidJs = esc(String(uid).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
    const usdText = typeof formatPriceDeltaText === 'function' ? formatPriceDeltaText(delta, 'usd') : '';
    const pctText = typeof formatPriceDeltaText === 'function' ? formatPriceDeltaText(delta, 'pct') : '';
    const cls = typeof priceDeltaClass === 'function' ? priceDeltaClass(delta) : '';
    return `<tr class="price-modal-mover-row" onclick="closePriceInfoModal();openCardDetail('${uidJs}')">
      <td>${esc(card.name || '')}${card.foil ? ' ✦' : ''}</td>
      <td>${esc(usdText)}</td>
      <td class="${cls}">${esc(pctText)}</td>
    </tr>`;
  }).join('');

  // Two columns when there is a movers list: stacked, a full movers table pushed
  // the modal past 88vh on an 800px-tall laptop and it scrolled. Side by side the
  // height is the taller column rather than the sum. Collapses back to one column
  // on narrow viewports (see .price-modal-grid).
  const moversHtml = showDeltas
    ? `<div class="price-modal-section-title">Top movers · ${esc(tfLabel)}</div>
       ${movers.length ? `
       <table class="price-table price-modal-movers">
         <tr class="price-modal-head"><td>Card</td><td>Δ $</td><td>Δ %</td></tr>
         ${moverRowsHtml}
       </table>` : '<div style="font-size:0.8rem;color:var(--text3)">No price-change data yet for this timeframe.</div>'}`
    : '';

  body.innerHTML = `
    <div class="price-modal-grid${moversHtml ? '' : ' is-single'}">
    <div class="price-modal-col">
    <div class="price-modal-section-title">Estimated value</div>
    <table class="price-table" style="margin-bottom:1.1rem">
      ${valueRows.map(r => `
        <tr>
          <td>${r.name}${r.key === primary ? ' <span class="price-modal-shown-tag">shown</span>' : ''}</td>
          <td>$${r.val.toFixed(2)}</td>
        </tr>`).join('')}
    </table>
    <div class="price-modal-section-title">Settings</div>
    <div class="price-modal-settings">
      <label>Displayed price source
        <select onchange="onPricePrimaryVendorChange(this.value)">
          <option value="tcg"${primary === 'tcg' ? ' selected' : ''}>TCGplayer</option>
          <option value="ck"${primary === 'ck' ? ' selected' : ''}>Card Kingdom</option>
        </select>
      </label>
      ${showDeltas ? `<label>Movers timeframe
        <select onchange="onPriceDeltaTfChange(this.value)">
          ${['day', 'week', 'month', 'year', 'since_added'].map(v =>
            `<option value="${v}"${prefs.timeframe === v ? ' selected' : ''}>${_priceChangeTfShortLabel(v, '')}</option>`).join('')}
          ${prefs.timeframe === 'custom' ? `<option value="custom" selected>${esc(_priceChangeTfShortLabel('custom', prefs.customDate))}</option>` : ''}
        </select>
      </label>` : ''}
      ${(() => {
        const pos = Math.min(100, Math.max(0, Math.round(floor * 10)));
        return `<label>Minimum price — omit rows under <strong id="priceModalMinLabel">${floor <= 0 ? 'Off' : '$' + floor.toFixed(2)}</strong> from totals
        <input id="priceModalMinSlider" type="range" min="0" max="100" step="1" value="${pos}"
          style="--range-fill:${pos}%"
          oninput="onPriceModalMinPriceInput(this.value)">
      </label>`;
      })()}
    </div>
    </div>
    ${moversHtml ? `<div class="price-modal-col">${moversHtml}</div>` : ''}
    </div>`;
}

let _priceModalSliderTimer = null;
function onPriceModalMinPriceInput(sliderVal) {
  // Raise the guard BEFORE anything that can repaint. onValueExcludeThresholdInput
  // runs updateStats synchronously, which refreshes this modal — so on the first
  // input of a drag the slider was rebuilt under the pointer and the drag died
  // there. That is why it only ever moved to wherever you clicked: one input
  // event, then `change`. The flag was being set at the end of this function,
  // which is too late to protect the event that sets it.
  _priceModalSliderActive = true;
  if (typeof onValueExcludeThresholdInput === 'function') onValueExcludeThresholdInput(sliderVal);
  if (typeof renderValueExcludeSlider === 'function') renderValueExcludeSlider(); // sync Settings menu copy
  const v = typeof getValueExcludeBelowUsd === 'function' ? getValueExcludeBelowUsd() : 0;
  const label = document.getElementById('priceModalMinLabel');
  if (label) label.textContent = v <= 0 ? 'Off' : ('$' + v.toFixed(2));
  // The track is drawn by us (see .price-modal-settings input[type=range]), so
  // the filled span is a gradient stop rather than the UA's native fill — it has
  // to be told where the thumb is.
  const slider = document.getElementById('priceModalMinSlider');
  if (slider) {
    const max = Number(slider.max) || 100;
    const pct = Math.min(100, Math.max(0, (Number(sliderVal) || 0) / max * 100));
    slider.style.setProperty('--range-fill', pct + '%');
  }
  // Debounce the stats pass: one recompute + modal refresh shortly after the drag
  // settles. The timer ALWAYS clears the guard raised at the top (a drag ending at
  // its start value fires no change event, which previously left the flag stuck
  // and refreshes disabled).
  if (_priceModalSliderTimer) clearTimeout(_priceModalSliderTimer);
  _priceModalSliderTimer = setTimeout(() => {
    _priceModalSliderActive = false;
    _priceModalSliderTimer = null;
    if (typeof updateStats === 'function') updateStats();
  }, 250);
}

function updateStats(precomputedRows) {
  // renderCollection passes the rows it just filtered/sorted so a render costs one
  // getFilteredCollection() pass, not two.
  const rows = precomputedRows || getFilteredCollection();
  const total = rows.reduce((s, c) => s + (c.qty || 1), 0);
  const unique = new Set(rows.map(_collectionUniqueCardKey).filter(Boolean)).size;
  const sets = new Set(rows.map(c => c.set)).size;
  const vendors = typeof getPriceVendorEnabled === 'function'
    ? getPriceVendorEnabled()
    : { tcg: true, ck: true };
  // One localStorage read per stats pass, not one per card in the reduces below
  const _floor = typeof getValueExcludeBelowUsd === 'function' ? getValueExcludeBelowUsd() : 0;
  const valTCG = vendors.tcg ? rows.reduce((s, c) => {
    if (_rowExcludedFromValueTotalsByThreshold(c, _floor)) return s;
    return s + getTCGPriceForCard(c) * (c.qty || 1);
  }, 0) : 0;
  const valCK = vendors.ck ? rows.reduce((s, c) => {
    if (_rowExcludedFromValueTotalsByThreshold(c, _floor)) return s;
    return s + getCKPriceForCard(c) * (c.qty || 1);
  }, 0) : 0;
  document.getElementById('statCards').textContent = total.toLocaleString();
  document.getElementById('statUnique').textContent = unique.toLocaleString();
  document.getElementById('statSets').textContent = sets;
  const valueCard = document.getElementById('statValueCard');
  if (valueCard) valueCard.style.display = (vendors.tcg || vendors.ck) ? '' : 'none';
  const primary = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  const valEl = document.getElementById('statValue');
  if (valEl) valEl.textContent = '$' + (primary === 'ck' ? valCK : valTCG).toFixed(0);
  const labelEl = document.getElementById('statValueLabel');
  if (labelEl) labelEl.textContent = `Est. Value (${primary === 'ck' ? 'CK' : 'TCG'})`;
  _statValueTotals = { tcg: valTCG, ck: valCK, enabled: vendors };
  _refreshPriceInfoModalIfOpen();
  const fullTcg = vendors.tcg ? collection.reduce((s, c) => {
    if (_rowExcludedFromValueTotalsByThreshold(c, _floor)) return s;
    return s + getTCGPriceForCard(c) * (c.qty || 1);
  }, 0) : 0;
  recordValueSnapshot(fullTcg);
}

let _lastValueSnapshot = { date: '', value: 0 };
function recordValueSnapshot(value) {
  if (!value || value <= 0) return;
  const today = new Date().toISOString().slice(0, 10);
  // updateStats runs on every collection render — skip the synchronous localStorage
  // JSON round-trip unless today's snapshot value actually changed.
  if (_lastValueSnapshot.date === today && _lastValueSnapshot.value === value) return;
  let history = [];
  try { history = JSON.parse(localStorage.getItem('mtg_value_history') || '[]'); } catch (_) {}
  const idx = history.findIndex(h => h.date === today);
  if (idx >= 0) history[idx].value = value;
  else history.push({ date: today, value });
  localStorage.setItem('mtg_value_history', JSON.stringify(history.slice(-60)));
  _lastValueSnapshot = { date: today, value };
}

let _filterCardsDebounce = null;
function filterCards(q) {
  searchQ = q;
  // The full filter+sort+grid rebuild is the expensive part — debounce it so fast
  // typing costs one render, not one per keystroke. The schedule* helpers below
  // debounce themselves, so they can fire immediately.
  clearTimeout(_filterCardsDebounce);
  _filterCardsDebounce = setTimeout(() => {
    _filterCardsDebounce = null;
    renderCollection();
  }, 150);
  scheduleCollectionTagHydrateIfNeeded();
  scheduleOracleMatchFetch(q);
}
function sortCards(v) {
  currentSort = (typeof _COLLECTION_SORT_KEYS !== 'undefined' && _COLLECTION_SORT_KEYS.has(v)) ? v : (v || 'name');
  localStorage.setItem('mtg_collection_sort', currentSort);
  syncCollectionChangeSortControls();
  renderCollection();
}
function changeRarity(v) { currentRarity = v; _syncQuickFilterUI(); renderCollection(); }

function toggleColor(c, el) {
  if (colorFilters.has(c)) { colorFilters.delete(c); el?.classList.remove('active'); }
  else { colorFilters.add(c); el?.classList.add('active'); }
  _syncColorFilterUi();
  renderCollection();
}

// ── Collection header: Filter and Info collapse the two blocks below ─────────
// Filter mirrors the deck list's: the bar starts collapsed and the button lights
// while it is open. Info hides the totals. Both remember their state, because a
// panel you deliberately closed reopening on every visit is the annoying half of
// a collapse control.
const COLLECTION_FILTER_KEY = 'mtg_collection_filter_open';
const COLLECTION_STATS_KEY = 'mtg_collection_stats_open';
/** Totals start collapsed on phones, where the four tiles filled almost half the
 *  first screen; the Info button opens them and the choice is remembered. */
function _collectionStatsDefaultOpen() {
  try { return !window.matchMedia('(max-width: 768px)').matches; } catch (_) { return true; }
}

function _prefOpen(key, dflt) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? dflt : v === '1';
  } catch (_) { return dflt; }
}
function _setPrefOpen(key, on) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch (_) { /* private mode */ }
}

function _applyCollectionFilterBarState(open) {
  const bar = document.getElementById('collectionFilterBar');
  const btn = document.getElementById('collectionFilterToggleBtn');
  if (bar) bar.style.display = open ? '' : 'none';
  if (btn) {
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

function toggleCollectionFilterBar() {
  const open = !_prefOpen(COLLECTION_FILTER_KEY, false);
  _setPrefOpen(COLLECTION_FILTER_KEY, open);
  _applyCollectionFilterBarState(open);
  if (open) document.getElementById('searchInput')?.focus();
}

function _applyCollectionStatsState(open) {
  const bar = document.getElementById('statsBar');
  const btn = document.getElementById('collectionStatsToggleBtn');
  if (bar) bar.style.display = open ? '' : 'none';
  if (btn) {
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

function toggleCollectionStats() {
  const open = !_prefOpen(COLLECTION_STATS_KEY, _collectionStatsDefaultOpen());
  _setPrefOpen(COLLECTION_STATS_KEY, open);
  _applyCollectionStatsState(open);
}

/** Seed both from the stored preference whenever the tab is shown. */
function syncCollectionHeaderToggles() {
  _applyCollectionFilterBarState(_prefOpen(COLLECTION_FILTER_KEY, false));
  _applyCollectionStatsState(_prefOpen(COLLECTION_STATS_KEY, _collectionStatsDefaultOpen()));
}
globalThis.toggleCollectionFilterBar = toggleCollectionFilterBar;
globalThis.toggleCollectionStats = toggleCollectionStats;
globalThis.syncCollectionHeaderToggles = syncCollectionHeaderToggles;

// ── Colour filter: the same multi-select menu as Type & more ─────────────────
// Six always-visible pips were a second interaction for the same job, and they
// cost the row more width than the menu button does.
const COLOR_FILTER_OPTIONS = [
  ['W', 'White'], ['U', 'Blue'], ['B', 'Black'],
  ['R', 'Red'], ['G', 'Green'], ['C', 'Colorless'],
];

function _syncColorFilterUi() {
  const btn = document.getElementById('colorFilterMenuBtn');
  if (!btn) return;
  const n = colorFilters.size;
  btn.textContent = n > 0 ? `Color (${n})` : 'Color';
  btn.classList.toggle('active', n > 0);
}

function closeColorFilterMenu() {
  document.querySelectorAll('.color-menu').forEach(m => m.remove());
  document.getElementById('colorFilterMenuBtn')?.setAttribute('aria-expanded', 'false');
}

function toggleColorFilterMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  const open = !!document.querySelector('.color-menu');
  closeQuickFilterMenu();
  closeCmcFilterMenu();
  closeColorFilterMenu();
  if (!open) _openColorFilterMenu();
}

function _openColorFilterMenu() {
  const btn = document.getElementById('colorFilterMenuBtn');
  if (!btn) return;
  const menu = document.createElement('div');
  menu.className = 'glass-menu qf-menu color-menu';
  for (const [code, label] of COLOR_FILTER_OPTIONS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'glass-menu-item color-menu-item' + (colorFilters.has(code) ? ' selected' : '');
    item.innerHTML = `<img src="https://svgs.scryfall.io/card-symbols/${code}.svg" alt="" aria-hidden="true">${label}`;
    item.addEventListener('click', e => {
      e.stopPropagation();
      toggleColor(code, null);
      const scroll = menu.scrollTop;
      setTimeout(() => {
        closeColorFilterMenu();
        _openColorFilterMenu();
        const next = document.querySelector('.color-menu');
        if (next) next.scrollTop = scroll;
      }, 0);
    });
    menu.appendChild(item);
  }
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  const margin = 8;
  const maxH = Math.min(320, window.innerHeight - margin * 2);
  menu.style.maxHeight = maxH + 'px';
  const h = Math.min(menu.offsetHeight, maxH);
  const w = menu.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below >= h + 12 ? r.bottom + 6 : Math.max(margin, r.top - h - 6);
  menu.style.top = Math.min(top, window.innerHeight - h - margin) + 'px';
  menu.style.left = Math.min(Math.max(margin, r.left), window.innerWidth - w - margin) + 'px';
  btn.setAttribute('aria-expanded', 'true');

  const drop = e => {
    if (!menu.isConnected) {
      window.removeEventListener('resize', drop, true);
      window.removeEventListener('scroll', drop, true);
      return;
    }
    if (e && e.target && menu.contains(e.target)) return;
    closeColorFilterMenu();
    window.removeEventListener('resize', drop, true);
    window.removeEventListener('scroll', drop, true);
  };
  window.addEventListener('resize', drop, true);
  window.addEventListener('scroll', drop, true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', () => closeColorFilterMenu());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeColorFilterMenu(); });
}

function setView(v, btn) {
  currentView = (typeof _COLLECTION_VIEW_KEYS !== 'undefined' && _COLLECTION_VIEW_KEYS.has(v)) ? v : (v || 'grid');
  localStorage.setItem('mtg_collection_view', currentView);
  _syncCollectionViewControls(btn);
  renderCollection();
}

/** Collection layout buttons only — never page-wide `.view-toggle` (Add Cards Deck/Adds, pool, deck list, …). */
function _collectionViewToggleButtons() {
  const byId = document.getElementById('collectionViewToggle');
  if (byId) return byId.querySelectorAll('button');
  const tab = document.getElementById('tab-collection');
  return tab ? tab.querySelectorAll('.view-toggle button') : [];
}

function _syncCollectionViewControls(activeBtn) {
  const buttons = _collectionViewToggleButtons();
  buttons.forEach(b => b.classList.remove('active'));
  if (activeBtn) {
    activeBtn.classList.add('active');
  } else {
    buttons.forEach(b => {
      const onclick = b.getAttribute('onclick') || '';
      if (onclick.includes(`'${currentView}'`) || onclick.includes(`"${currentView}"`)) b.classList.add('active');
    });
  }
  const g = document.getElementById('cardGrid');
  if (!g) return;
  g.className = 'card-grid';
  if (currentView !== 'grid') g.classList.add('view-' + currentView);
}

let _cardDetailFaces = [];
let _cardDetailFaceIdx = 0;
let _cardDetailBase = null;
let _cardDetailCurrentUid = null;
/** The card object currently shown in the inspector — used as a fallback template when adding to collection. */
let _cardDetailCurrentCard = null;
/** 'collection' | 'deck' — controls prev/next in the universal card inspector */
let _cardDetailNavMode = 'collection';
/** Page scroll position captured when the inspector first opens, restored on close
    so you land back where you were in the list (mobile especially). */
let _cardDetailReturnScrollY = null;
/** Bumps on each successful open start — stale async work must not repaint the modal */
let _cardDetailOpenSession = 0;
function _prefetchDetailArt(url) {
  const u = String(url || '').trim();
  if (!u) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    const finish = () => {
      clearTimeout(t);
      if (typeof img.decode === 'function') {
        img.decode().then(resolve).catch(resolve);
      } else resolve();
    };
    const t = setTimeout(finish, 2800);
    img.onload = finish;
    img.onerror = finish;
    img.src = u;
  });
}

function _peekCardForDetailArt(uid) {
  const deckCards = decks.flatMap(d => d.cards || []);
  const sourceCard = window.Ownership?.resolveFromPools
    ? window.Ownership.resolveFromPools(uid, [collection, wishlist, deckCards])
    : (
      collection.find(c => c.uid === uid || c.scryfallId === uid) ||
      wishlist.find(c => c.scryfallId === uid || c.uid === uid) ||
      deckCards.find(c => c.uid === uid || c.scryfallId === uid)
    );
  if (!sourceCard) return '';
  const ownedCard = window.Ownership?.resolveOwnedCard
    ? window.Ownership.resolveOwnedCard(collection, sourceCard)
    : (
      collection.find(c => c.uid === sourceCard.uid) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId && !!c.foil === !!sourceCard.foil) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId)
    );
  const card = ownedCard || sourceCard;
  return String(card.imageLarge || card.image || '').trim();
}

function _prefetchCardDetailNeighborArts(uid) {
  // Search results are not in any pool — their art comes off the payloads.
  if (_cardDetailNavMode === 'wlsearch') {
    const arts = typeof wlSearchNeighborArt === 'function' ? wlSearchNeighborArt() : [];
    for (const u of arts) void _prefetchDetailArt(u);
    return;
  }
  const nav = _cardDetailNavMode === 'deck'
    ? _getCardDetailDeckNavState(uid)
    : _getCardDetailCollectionNavState(uid);
  const urls = [nav.prevUid, nav.nextUid]
    .filter(Boolean)
    .map(id => _peekCardForDetailArt(id))
    .filter(Boolean);
  for (const u of urls) void _prefetchDetailArt(u);
}

/**
 * Price for the type line: just "($1.75)", coloured green/red by its change
 * over the user's chosen timeframe. No vendor label — the source is whatever
 * Settings designates as primary, and the links under the art cover the rest.
 */
function _htmlCardDetailInlinePrice(card) {
  // The span is emitted even with nothing to put in it. It is the mount a later
  // hydrate patches by id, and a card arrowed to arrives with no price at all —
  // rendering nothing here deleted the node, so when the hydrate came back with
  // the price a moment later it had nowhere to land and was dropped in silence.
  const mount = '<span id="cardDetailInlinePrice" class="card-detail-inline-price"></span>';
  if (!card) return mount;
  const primary = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  const now = primary === 'ck'
    ? (typeof getCKPriceForCard === 'function' ? getCKPriceForCard(card) : 0)
    : (typeof getTCGPriceForCard === 'function' ? getTCGPriceForCard(card) : 0);
  if (!(Number(now) > 0)) return mount;
  let cls = 'price-delta-flat';
  try {
    const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
      ? getPriceDeltaDisplayPrefs()
      : { timeframe: 'month', customDate: '' };
    const date = _cardCompareDateForTimeframe(card, prefs.timeframe, prefs.customDate);
    const rec = (date && card.scryfallId && typeof getCachedPriceAt === 'function')
      ? getCachedPriceAt(card.scryfallId, date) : null;
    const delta = typeof getCardVendorDelta === 'function' ? getCardVendorDelta(card, primary, rec) : null;
    if (delta && typeof priceDeltaClass === 'function') cls = priceDeltaClass(delta) || cls;
  } catch (_) { /* no comparison point — stays neutral */ }
  // Foil prices run far above the non-foil of the same printing (a surge foil can be
  // 25x), so the number is misleading without the ✦ every other price surface carries.
  const mark = card.foil ? '✦ ' : '';
  return `<span id="cardDetailInlinePrice" class="card-detail-inline-price ${cls}">(${mark}$${Number(now).toFixed(2)})</span>`;
}

function _htmlCardDetailPriceRows(card) {
  const foil = !!card.foil;
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { mode: 'pct', timeframe: 'month', customDate: '' };
  // Only the displayed (primary) source renders here — picked in Settings,
  // falls back to an enabled vendor. The vendor link buttons under the art
  // still cover the other stores.
  const primary = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  if (primary === 'ck') {
    const ckDelta = _htmlVendorPriceDelta(card, 'ck', prefs.timeframe, prefs.customDate, prefs.mode);
    const ckNow = getCKPriceForCard(card);
    return `<tr><td>${foil ? 'Card Kingdom Foil' : 'Card Kingdom'}</td><td style="color:var(--green)">$${ckNow.toFixed(2)}${ckDelta}</td></tr>`;
  }
  const tcgDelta = _htmlVendorPriceDelta(card, 'tcg', prefs.timeframe, prefs.customDate, prefs.mode);
  const tcgNow = getTCGPriceForCard(card);
  return foil
    ? `<tr><td>TCGPlayer Foil</td><td style="color:var(--gold)">$${tcgNow.toFixed(2)}${tcgDelta}</td></tr>`
    : `<tr><td>TCGPlayer</td><td style="color:var(--blue2)">$${tcgNow.toFixed(2)}${tcgDelta}</td></tr>`;
}

function _mergeFetchedCardIntoDetailCard(card, entry) {
  if (!card || !entry) return;
  // We hydrate a card by its own scryfallId, but the server may answer from the local oracle
  // DB with a *representative* printing's art/set when that exact printing isn't stored. If the
  // card already has its own printing, keep it — only oracle-level fields (text/type/cmc/price)
  // should change, not the displayed printing.
  const keepPrinting = (card.imageLarge || card.image)
    ? { image: card.image, imageLarge: card.imageLarge, set: card.set, setName: card.setName, number: card.number, rarity: card.rarity }
    : null;
  if (typeof applyEntryMetadataToCard === 'function') {
    applyEntryMetadataToCard(card, entry);
  }
  if (keepPrinting) Object.assign(card, keepPrinting);
  if (entry.priceTCG > 0) card.priceTCG = entry.priceTCG;
  if (entry.priceTCGFoil > 0) card.priceTCGFoil = entry.priceTCGFoil;
  if (entry.priceCK > 0) card.priceCK = entry.priceCK;
  if (entry.priceCKFoil > 0) card.priceCKFoil = entry.priceCKFoil;
  if (typeof ensureCardMetadata === 'function') ensureCardMetadata(card);
}

function _patchCardDetailInspectorDom(card, isOwned) {
  if (!card) return;
  const img = document.getElementById('cardDetailMainImg');
  const url = card.imageLarge || card.image || '';
  if (img && url) {
    if (img.getAttribute('src') !== url) img.src = url;
    img.alt = card.name || '';
  }
  const nameEl = document.getElementById('cardDetailName');
  if (nameEl) {
    nameEl.textContent = typeof resolveCardDisplayName === 'function'
      ? resolveCardDisplayName(card)
      : (card.name || '');
  }
  const typeEl = document.getElementById('cardDetailType');
  if (typeEl) typeEl.textContent = typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(card) : (card.type || '');
  const oracleEl = document.getElementById('cardDetailOracle');
  if (oracleEl) {
    if (card.oracleText) {
      oracleEl.style.display = '';
      oracleEl.innerHTML = String(card.oracleText).replace(/\n/g, '<br>');
    } else {
      oracleEl.style.display = 'none';
      oracleEl.innerHTML = '';
    }
  }
  const ptEl = document.getElementById('cardDetailPT');
  if (ptEl) {
    if (card.power && card.toughness) {
      ptEl.style.display = '';
      ptEl.textContent = `${card.power}/${card.toughness}`;
    } else ptEl.style.display = 'none';
  }
  const loyEl = document.getElementById('cardDetailLoyalty');
  if (loyEl) {
    if (card.loyalty) {
      loyEl.style.display = '';
      loyEl.textContent = `Loyalty: ${card.loyalty}`;
    } else loyEl.style.display = 'none';
  }
  const priceTable = document.getElementById('cardDetailPriceTable');
  if (priceTable) priceTable.innerHTML = _htmlCardDetailPriceRows(card);
  // Inline price on the type line (replaces the price table in the inspector)
  const inlinePrice = document.getElementById('cardDetailInlinePrice');
  if (inlinePrice) inlinePrice.outerHTML = _htmlCardDetailInlinePrice(card);
  const cmcInput = document.getElementById('cardDetailCustomCmcInput');
  if (cmcInput) {
    const baseCmc = card.cmc ?? 0;
    cmcInput.dataset.defaultCmc = String(baseCmc);
    cmcInput.placeholder = String(baseCmc);
    if (card.customCmc == null) cmcInput.value = baseCmc ? String(baseCmc) : '';
    const resetBtn = document.querySelector('.card-detail-cmc-reset');
    const scryLabel = document.getElementById('cardDetailCmcScryLabel');
    if (scryLabel) scryLabel.textContent = `(Scryfall: ${baseCmc})`;
    if (resetBtn) resetBtn.title = `Reset to Scryfall default (${baseCmc})`;
  }
}

async function _deferredHydrateCardDetail(card, openSession, actionUid, isOwned) {
  if (!card?.scryfallId) return;
  try {
    const fresh = await fetchCardById(card.scryfallId);
    if (openSession !== _cardDetailOpenSession || actionUid !== _cardDetailCurrentUid) return;
    if (!fresh) return;
    const entry = cardToEntry(fresh, card.qty || 1);
    _mergeFetchedCardIntoDetailCard(card, entry);
    if (isOwned) save('collection');
    if (openSession !== _cardDetailOpenSession || actionUid !== _cardDetailCurrentUid) return;
    _patchCardDetailInspectorDom(card, isOwned);
    const modalFaces = Array.isArray(card.cardFaces) ? card.cardFaces : [];
    _setupCardDetailFaces({
      name: card.name,
      type: card.type,
      oracleText: card.oracleText || '',
      image: card.imageLarge || card.image || '',
    }, modalFaces);
    void _loadCardDetailDefaultTags(card);
  } catch (_) {}
}

/** True when a default/role tag has been given a primary/secondary tier (also shown in MY TAGS). */
function _cardDetailDefaultTagIsTiered(card, t) {
  return typeof _getCardCustomTagTierRaw === 'function'
    && !!_getCardCustomTagTierRaw(card, t, card && card.oracleId);
}

/** Interactive inspector chip for DEFAULT TAGS / MY TAGS rows. */
function _inspectorTagChipHtml(tag, opts = {}) {
  const kind = opts.kind === 'my' ? 'my' : 'default';
  const card = opts.card;
  const safe = escapeHtml(tag);
  let cls = 'tag-primary';
  if (typeof _tagClassForTier === 'function') cls = _tagClassForTier(tag, { card });
  else if (kind === 'default') cls = 'tag-scryfall';
  const isAuto = !!(card && typeof _isAutoDisplayTierForDefaultTag === 'function'
    && _isAutoDisplayTierForDefaultTag(card, tag));
  const label = isAuto
    ? `${safe}<span class="tag-auto-suffix"> (auto)</span>`
    : safe;
  // In a shared collection the chips are someone else's; render them as plain
  // labels so there is nothing to click, rather than a control that would act on
  // the wrong card.
  if (_cardDetailIsSharedCollection()) {
    return `<span class="tag ${cls}" style="font-size:0.84rem">${label}</span>`;
  }
  const title = isAuto
    ? 'Auto-assigned from default tags · click to set manually · long-press or right-click for options'
    : 'Click to change importance · long-press or right-click for options';
  return `<span class="tag ${cls} cd-tag-chip--interactive" style="font-size:0.84rem" data-cd-tag="${safe}" data-cd-tag-kind="${kind}" role="button" tabindex="0" title="${title}">${label}</span>`;
}

/** @deprecated Use _inspectorTagChipHtml — kept for any external callers. */
function _cardDetailDefaultTagChipHtml(card, t) {
  return _inspectorTagChipHtml(t, { kind: 'default', card });
}

/**
 * Tags the promoted half of the merged row will render. A default tag given a
 * primary/secondary tier still IS a default tag in storage — it just moves to
 * that half so it shows once, in its new colour, instead of twice.
 */
function _inspectorPromotedTagKeys(card) {
  const myTags = card && typeof _getGlobalCustomTagsForCard === 'function' ? _getGlobalCustomTagsForCard(card) : [];
  const tiered = card && typeof _tieredDefaultTagsForCard === 'function' ? _tieredDefaultTagsForCard(card) : [];
  return new Set([...myTags, ...tiered].map(t => String(t || '').toLowerCase()));
}

function _renderCardDetailDefaultTagsInitialHtml(card) {
  // Empty states are handled once for the whole merged row (_syncCardDetailTagsEmptyHint).
  if (!card || (!card.scryfallId && !card.oracleId)) return '';
  const tags = typeof _defaultTagsForCardInspector === 'function'
    ? _defaultTagsForCardInspector(card)
    : (typeof _roleTagsForCard === 'function' ? _roleTagsForCard(card) : []);
  const promoted = _inspectorPromotedTagKeys(card);
  const shown = (tags || []).filter(t => t && t !== 'Commander' && !promoted.has(String(t).toLowerCase()));
  if (shown.length) {
    return shown.map(t => _inspectorTagChipHtml(t, { kind: 'default', card })).join('');
  }
  // Nothing to show here is two different things: the tags haven't loaded yet (hold the space
  // with a placeholder), or this card genuinely has no unpromoted default tag (show nothing).
  // Rendering the placeholder for the second case left a grey block sitting in front of the
  // first MY TAGS chip — and which of the two async tag loads finished last decided whether
  // it appeared, so it came and went.
  const resolved = typeof _defaultTagsResolvedForCard === 'function'
    ? _defaultTagsResolvedForCard(card)
    : true;
  return resolved ? '' : '<span class="card-detail-tags-pending" aria-hidden="true"></span>';
}

function _getCardDetailCollectionNavState(currentUid) {
  if (!currentUid) return { prevUid: null, nextUid: null, index: -1, total: 0 };
  const rows = getFilteredCollection();
  const uids = rows.map(c => c.uid).filter(Boolean);
  const index = uids.indexOf(currentUid);
  if (index === -1) return { prevUid: null, nextUid: null, index: -1, total: uids.length };
  return {
    prevUid: index > 0 ? uids[index - 1] : null,
    nextUid: index < uids.length - 1 ? uids[index + 1] : null,
    index,
    total: uids.length,
  };
}

function _deckRowMatchesInspectorNavId(row, navId) {
  if (!row || !navId) return false;
  const id = String(navId);
  if (typeof getCardInventoryKey === 'function') {
    const k = getCardInventoryKey(row);
    if (k && k === id) return true;
  }
  if (row.uid && String(row.uid) === id) return true;
  if (row.scryfallId) {
    const n = String(row.scryfallId) + (row.foil ? '_f' : '_n');
    if (n === id) return true;
    if (String(row.scryfallId) === id) return true;
  }
  return false;
}

// Every deck view — list, visual stacks, architecture — paints into #deckCardList
// and tags each card row with the card's inventory key.
const _DECK_NAV_ROW_SEL = '.deck-card-row[data-uid], .deck-stack-card[data-uid], '
  + '.arch-card-row[data-uid], .arch-card-tile[data-uid]';

/**
 * The deck walked in the order it is ON SCREEN — whatever sort, grouping, filter
 * and view the user has set — rather than re-derived alphabetically. Replaying the
 * rendered rows is the one order that cannot drift from what they are looking at,
 * and it comes free for views this function knows nothing about: a collapsed zone
 * paints no rows, so the arrows skip exactly what the eye can't see.
 *
 * Returns null when the list isn't on screen (the inspector can be opened in deck
 * mode from elsewhere), so the caller keeps its by-name fallback.
 */
function _deckListRenderedOrder(deck) {
  const el = typeof document !== 'undefined' ? document.getElementById('deckCardList') : null;
  const nodes = el ? el.querySelectorAll(_DECK_NAV_ROW_SEL) : null;
  if (!nodes || !nodes.length) return null;
  // Rows carry the inventory key; the rest of the nav speaks card objects.
  const byKey = new Map();
  const remember = (c) => {
    const k = c && typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : null;
    if (k && !byKey.has(String(k))) byKey.set(String(k), c);
  };
  (deck.cards || []).forEach(remember);
  (typeof _deckExtraPoolsForAlloc === 'function'
    ? _deckExtraPoolsForAlloc(deck)
    : [...(deck.maybeboard || deck.sideboard || [])]).forEach(remember);
  const rows = [];
  const seen = new Set();
  for (const n of nodes) {
    const k = String(n.dataset.uid || '');
    // One card can paint twice — a planned-add ghost beside its own row, or a card
    // carrying two tags under Group By → Tag. First appearance is its place.
    if (!k || seen.has(k) || !byKey.has(k)) continue;
    seen.add(k);
    rows.push(byKey.get(k));
  }
  return rows.length ? rows : null;
}

function _getCardDetailDeckNavState(currentUid) {
  if (!currentUid) return { prevUid: null, nextUid: null, index: -1, total: 0 };
  if (typeof getActiveDeck !== 'function') return { prevUid: null, nextUid: null, index: -1, total: 0 };
  const deck = getActiveDeck();
  if (!deck) return { prevUid: null, nextUid: null, index: -1, total: 0 };
  const searchQ = String(typeof deckListSearchQ !== 'undefined' ? deckListSearchQ : '').trim().toLowerCase();
  const byName = () => {
    const main = (deck.cards || [])
      .filter(c => !searchQ || String(c.name || '').toLowerCase().includes(searchQ))
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const extra = typeof _deckExtraPoolsForAlloc === 'function'
      ? _deckExtraPoolsForAlloc(deck)
      : [...(deck.maybeboard || deck.sideboard || [])];
    return [...main, ...extra.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))];
  };
  // The inspector can be opened in deck mode on a card the list isn't showing —
  // from a cut-suggestion row, say — so a card the render order doesn't know about
  // falls back to the by-name walk rather than losing its arrows entirely.
  let rows = _deckListRenderedOrder(deck);
  let index = rows ? rows.findIndex(c => _deckRowMatchesInspectorNavId(c, currentUid)) : -1;
  if (index === -1) {
    rows = byName();
    index = rows.findIndex(c => _deckRowMatchesInspectorNavId(c, currentUid));
  }
  if (index === -1) return { prevUid: null, nextUid: null, index: -1, total: rows.length };
  const prevRow = index > 0 ? rows[index - 1] : null;
  const nextRow = index < rows.length - 1 ? rows[index + 1] : null;
  const prevUid = prevRow
    ? ((typeof getCardInventoryKey === 'function' && getCardInventoryKey(prevRow)) || prevRow.uid || prevRow.scryfallId)
    : null;
  const nextUid = nextRow
    ? ((typeof getCardInventoryKey === 'function' && getCardInventoryKey(nextRow)) || nextRow.uid || nextRow.scryfallId)
    : null;
  return {
    prevUid,
    nextUid,
    index,
    total: rows.length,
  };
}

/** Same arrow handler for both modes: order comes from filtered collection vs active deck (+ MB); only `_cardDetailNavMode` differs. */
/**
 * Set browser nav runs over the printings currently on screen in the set, which
 * is the list the inspector was opened from — the same relationship the deck and
 * collection modes have to theirs. Keyed on the browse id rather than the
 * inspector uid, because an unowned printing has no uid of its own.
 */
function _getCardDetailSetNavState() {
  const rows = (typeof _browseVisibleCards !== 'undefined' && Array.isArray(_browseVisibleCards))
    ? _browseVisibleCards : [];
  const ids = rows.map(r => r && r.id).filter(Boolean).map(String);
  const current = typeof _browseActiveCardId !== 'undefined' ? String(_browseActiveCardId || '') : '';
  const index = current ? ids.indexOf(current) : -1;
  if (index === -1) return { prevUid: null, nextUid: null, index: -1, total: ids.length };
  return {
    prevUid: index > 0 ? ids[index - 1] : null,
    nextUid: index < ids.length - 1 ? ids[index + 1] : null,
    index,
    total: ids.length,
  };
}

/**
 * The wishlist's Search tab, walked in the order the search returned.
 *
 * Like the set browser, these cards exist only as the payloads behind the
 * result tiles — no uid, nothing in any local pool — so wishlist.js owns both
 * the order and the position, and this just reads it.
 */
function _getCardDetailWishlistSearchNavState() {
  const s = typeof wlSearchNavState === 'function' ? wlSearchNavState() : null;
  return s || { prevUid: null, nextUid: null, index: -1, total: 0 };
}

function navigateCardDetailCollection(direction) {
  // The set browser owns its own stepping (it has to re-resolve the printing),
  // so hand off rather than trying to walk it by uid.
  if (_cardDetailNavMode === 'set') {
    if (typeof navigateSetBrowseCard === 'function') navigateSetBrowseCard(direction);
    return;
  }
  // Same for the wishlist search grid — it steps by position in the results.
  if (_cardDetailNavMode === 'wlsearch') {
    if (typeof navigateWishlistSearchCard === 'function') navigateWishlistSearchCard(direction);
    return;
  }
  const currentUid = _cardDetailCurrentUid;
  if (!currentUid) return;
  const nav = _cardDetailNavMode === 'deck'
    ? _getCardDetailDeckNavState(currentUid)
    : _getCardDetailCollectionNavState(currentUid);
  const targetUid = direction === 'next' ? nav.nextUid : nav.prevUid;
  if (!targetUid) return;
  openCardDetail(targetUid, undefined, { fromArrow: true });
}

function _updateCardDetailEdgeNav(uid) {
  const prevEl = document.getElementById('cardDetailPrevNav');
  const nextEl = document.getElementById('cardDetailNextNav');
  if (!prevEl || !nextEl) return;
  const nav = _cardDetailNavMode === 'set'
    ? _getCardDetailSetNavState()
    : _cardDetailNavMode === 'wlsearch'
      ? _getCardDetailWishlistSearchNavState()
      : _cardDetailNavMode === 'deck'
        ? _getCardDetailDeckNavState(uid)
        : _getCardDetailCollectionNavState(uid);
  const show = nav.index !== -1 && nav.total > 1;
  prevEl.style.display = show ? '' : 'none';
  nextEl.style.display = show ? '' : 'none';
  prevEl.classList.toggle('disabled', !nav.prevUid);
  nextEl.classList.toggle('disabled', !nav.nextUid);
  prevEl.tabIndex = show && nav.prevUid ? 0 : -1;
  nextEl.tabIndex = show && nav.nextUid ? 0 : -1;
  // Mirror state onto the phone-only in-sheet navigator (edge arrows are hidden on phones).
  const mnav = document.getElementById('cardDetailMobileNav');
  if (mnav) {
    mnav.style.display = show ? '' : 'none';   // '' lets the mobile media query decide; desktop CSS keeps it hidden
    const titleEl = document.getElementById('cardDetailMobileNavTitle');
    if (titleEl) titleEl.textContent = document.getElementById('cardDetailName')?.textContent || '';
    const mp = document.getElementById('cardDetailMobilePrev');
    const mn = document.getElementById('cardDetailMobileNext');
    if (mp) mp.disabled = !nav.prevUid;
    if (mn) mn.disabled = !nav.nextUid;
  }
  if (show && uid) _prefetchCardDetailNeighborArts(uid);
}

function _setupCardDetailFaces(base, faces) {
  _cardDetailBase = {
    name: base?.name || '',
    type: base?.type || '',
    oracleText: base?.oracleText || '',
    image: base?.image || '',
  };
  _cardDetailFaces = Array.isArray(faces) ? faces.filter(f => f && (f.image || f.imageLarge)) : [];
  _cardDetailFaceIdx = 0;
  _renderCardDetailFace();
}

function _renderCardDetailFace() {
  const imgEl = document.getElementById('cardDetailMainImg');
  const flipBtn = document.getElementById('cardFaceFlipBtn');
  if (!imgEl) return;

  const hasFaces = _cardDetailFaces.length > 1;
  const face = hasFaces ? _cardDetailFaces[_cardDetailFaceIdx] : null;
  const img = face?.imageLarge || face?.image || _cardDetailBase?.image || '';
  if (img) imgEl.src = img;

  if (flipBtn) {
    flipBtn.style.display = hasFaces ? '' : 'none';
    if (hasFaces) flipBtn.textContent = '↻';
  }
}

function flipCardDetailFace() {
  if (_cardDetailFaces.length < 2) return;
  _cardDetailFaceIdx = (_cardDetailFaceIdx + 1) % _cardDetailFaces.length;
  _renderCardDetailFace();
}

function _ensureCardDetailShell() {
  const root = document.getElementById('cardDetailContent');
  if (!root) return;
  if (
    root.querySelector('#cardDetailBody') &&
    root.querySelector('#cardDetailInspectorLeft') &&
    root.querySelector('#cardDetailInspectorRight') &&
    root.querySelector('#cardDetailReplacementsMount')
  ) {
    root.classList.add('card-detail-content');
    return;
  }
  root.className = 'card-detail-content';
  root.innerHTML = `
    <div class="card-detail-mobile-nav" id="cardDetailMobileNav" aria-hidden="true">
      <button type="button" class="btn btn-ghost btn-icon card-detail-mnav-btn" id="cardDetailMobilePrev" aria-label="Previous card" onclick="navigateCardDetailCollection('prev')">‹</button>
      <span class="card-detail-mnav-title" id="cardDetailMobileNavTitle"></span>
      <button type="button" class="btn btn-ghost btn-icon card-detail-mnav-btn" id="cardDetailMobileNext" aria-label="Next card" onclick="navigateCardDetailCollection('next')">›</button>
    </div>
    <div class="card-detail-body" id="cardDetailBody">
      <div id="cardDetailInspectorLeft" class="card-detail-col card-detail-col--art"></div>
      <div id="cardDetailInspectorRight" class="card-detail-col card-detail-col--meta"></div>
    </div>
    <div id="cardDetailReplacementsMount" class="card-detail-replacements" style="display:none"></div>
  `;
}

function _mountUniversalCardInspector(leftHtml, rightHtml, replacementsHtml, showReplacements) {
  _ensureCardDetailShell();
  const leftEl = document.getElementById('cardDetailInspectorLeft');
  const rightEl = document.getElementById('cardDetailInspectorRight');
  const replEl = document.getElementById('cardDetailReplacementsMount');
  if (leftEl) leftEl.innerHTML = leftHtml;
  if (rightEl) rightEl.innerHTML = rightHtml;
  if (replEl) {
    if (showReplacements && replacementsHtml) {
      replEl.style.display = '';
      replEl.innerHTML = replacementsHtml;
    } else {
      replEl.style.display = 'none';
      replEl.innerHTML = '';
    }
  }
}

function _canCardDetailInspectorInPlace() {
  return !!(
    document.getElementById('cardDetailArtWrap') &&
    document.getElementById('cardDetailUtilityRow') &&
    document.getElementById('cardDetailName') &&
    document.getElementById('cardDetailRowCollection') &&
    document.getElementById('cardDetailRowInDeck') &&
    document.getElementById('cardDetailRowPrimaryActions') &&
    document.getElementById('cardDetailMyTagsWrap') &&
    document.getElementById('cardDetailTagToDeckWrap')
  );
}

function _syncCardDetailLeftInPlace(card, ctx) {
  const wrap = document.getElementById('cardDetailArtWrap');
  const util = document.getElementById('cardDetailUtilityRow');
  if (!wrap || !util) return false;
  const hadImg = !!document.getElementById('cardDetailMainImg');
  const url = card.imageLarge || card.image || '';
  const hasImg = !!url;
  if (hadImg && hasImg) {
    const img = document.getElementById('cardDetailMainImg');
    if (img) {
      const cur = img.getAttribute('src') || '';
      if (cur !== url) img.src = url;
      img.alt = card.name || '';
    }
    const shell = wrap.querySelector('.card-detail-art-shell') || wrap.firstElementChild;
    if (shell) shell.classList.toggle('is-foil', !!card.foil);
    wrap.querySelectorAll('.card-foil-overlay').forEach(n => n.remove());
    if (card.foil && shell) {
      shell.insertAdjacentHTML('beforeend', _htmlFoilOverlay(card));
    }
  } else {
    wrap.innerHTML = _htmlCardDetailArtSlotInner(card);
  }
  if (ctx) util.innerHTML = _htmlCardDetailUtilityIconsInner(ctx);
  return true;
}

function _findCollectionRowByPrinting(scryfallId, wantFoil) {
  if (!scryfallId) return null;
  const sid = String(scryfallId);
  const exact = sid + (!!wantFoil ? '_f' : '_n');
  return collection.find(c => c.uid === exact)
    || collection.find(c => c.scryfallId === sid && !!c.foil === !!wantFoil);
}

function _findTemplateCardForPrinting(scryfallId) {
  if (!scryfallId) return null;
  const sid = String(scryfallId);
  const deckCards = decks.flatMap(d => d.cards || []);
  return collection.find(c => c.scryfallId === sid)
    || wishlist.find(w => w.scryfallId === sid)
    || deckCards.find(c => c.scryfallId === sid);
}

function _htmlCardDetailQtyControlRow(opts = {}) {
  const {
    label = '',
    qty = 0,
    qtyId = '',
    onMinus = '',
    onPlus = '',
    meta = '',
    interactive = true,
    muted = false,
  } = opts;
  const labelHtml = label
    ? `<span class="card-detail-qty-label">${label}</span>`
    : '<span class="card-detail-qty-label card-detail-qty-label--spacer" aria-hidden="true"></span>';
  const valueCls = `card-detail-qty-value${muted ? ' card-detail-qty-value--muted' : ''}`;
  const idAttr = qtyId ? ` id="${qtyId}"` : '';
  const controlsHtml = interactive && onMinus && onPlus
    ? `<button type="button" class="btn btn-outline btn-sm btn-icon" onclick="${onMinus}">−</button>
       <span class="${valueCls}"${idAttr}>${qty}</span>
       <button type="button" class="btn btn-outline btn-sm btn-icon" onclick="${onPlus}">+</button>`
    : `<span class="card-detail-qty-slot--empty" aria-hidden="true"></span>
       <span class="${valueCls}"${idAttr}>${qty}</span>
       <span class="card-detail-qty-slot--empty" aria-hidden="true"></span>`;
  const metaHtml = meta ? `<span class="card-detail-qty-meta">${meta}</span>` : '<span class="card-detail-qty-meta" aria-hidden="true"></span>';
  return `<div class="card-detail-qty-printing-row">${labelHtml}${controlsHtml}${metaHtml}</div>`;
}

function _rowQtyVal(row) { return row ? (Number(row.qty) || 0) : 0; }

function _findRowInSource(source, scryfallId, wantFoil) {
  if (!scryfallId || !Array.isArray(source)) return null;
  const sid = String(scryfallId);
  const exact = sid + (wantFoil ? '_f' : '_n');
  return source.find(c => c.uid === exact)
    || source.find(c => c.scryfallId === sid && !!c.foil === !!wantFoil)
    || null;
}

function _nameQtyInSource(source, name) {
  if (!Array.isArray(source) || !name) return 0;
  const n = String(name).toLowerCase();
  return source.filter(c => String(c.name || '').toLowerCase() === n).reduce((s, c) => s + (Number(c.qty) || 1), 0);
}

/**
 * Which collection the inspector's "In collection" rows should reflect, and whether
 * it's editable. When you're viewing someone else's SHARED collection or SHARED deck,
 * show THEIR counts read-only — otherwise a card you're literally looking at in their
 * list reads "0" just because it isn't in your own collection. Your own context stays
 * fully editable (the +/- writes to your collection).
 */
function _cardDetailOwnershipView() {
  if (_viewingSharedCollOwnerId) {
    const sc = (typeof sharedCollections !== 'undefined' ? sharedCollections : [])
      .find(s => s.ownerId === _viewingSharedCollOwnerId);
    if (sc) return { source: sc.cards || [], readOnly: true };
  }
  if (_cardDetailNavMode === 'deck' && typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared
      && typeof getDeckOwnerCollectionCards === 'function') {
    const ownerCards = getDeckOwnerCollectionCards();
    if (Array.isArray(ownerCards) && ownerCards.length) return { source: ownerCards, readOnly: true };
  }
  return { source: collection, readOnly: false };
}

function _htmlCardDetailCollectionRows(ctx) {
  const { card, isOwned, ownedCard, actionUid } = ctx;
  const sid = card && card.scryfallId ? String(card.scryfallId) : '';
  const view = _cardDetailOwnershipView();

  // Viewing someone else's shared collection/deck: show THEIR counts, read-only (you
  // can't edit another account's collection). If they don't own this exact printing
  // but own a different one, surface that instead of a misleading 0.
  if (view.readOnly) {
    const src = view.source;
    if (!sid) {
      const q = _nameQtyInSource(src, card && card.name);
      return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({ qty: q, muted: q === 0, interactive: false })}</div>`;
    }
    const nfQ = _rowQtyVal(_findRowInSource(src, sid, false));
    const fQ  = _rowQtyVal(_findRowInSource(src, sid, true));
    return `<div class="card-detail-qty-printing">
        ${_htmlCardDetailQtyControlRow({ label: 'Non-foil', qty: nfQ, interactive: false })}
        ${_htmlCardDetailQtyControlRow({ label: 'Foil', qty: fQ, interactive: false })}
      </div>`;
  }

  // Your own collection: editable.
  if (!sid) {
    if (!isOwned) {
      return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({ qty: 0, muted: true, interactive: false })}</div>`;
    }
    return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({
      qty: ownedCard.qty || 0,
      qtyId: 'detailQty',
      onMinus: `adjustQty('${actionUid}',-1)`,
      onPlus: `adjustQty('${actionUid}',1)`,
    })}</div>`;
  }
  const enc = encodeURIComponent(sid);
  const nf = _findCollectionRowByPrinting(sid, false);
  const f = _findCollectionRowByPrinting(sid, true);
  const nfQ = nf ? (nf.qty || 0) : 0;
  const fQ = f ? (f.qty || 0) : 0;
  return `<div class="card-detail-qty-printing">
      ${_htmlCardDetailQtyControlRow({
        label: 'Non-foil',
        qty: nfQ,
        qtyId: 'detailQty_nf',
        onMinus: `adjustCollectionPrintingQtyFromDetail(decodeURIComponent('${enc}'),false,-1)`,
        onPlus: `adjustCollectionPrintingQtyFromDetail(decodeURIComponent('${enc}'),false,1)`,
      })}
      ${_htmlCardDetailQtyControlRow({
        label: 'Foil',
        qty: fQ,
        qtyId: 'detailQty_f',
        onMinus: `adjustCollectionPrintingQtyFromDetail(decodeURIComponent('${enc}'),true,-1)`,
        onPlus: `adjustCollectionPrintingQtyFromDetail(decodeURIComponent('${enc}'),true,1)`,
      })}
    </div>`;
}

function _syncCardDetailRowCollection(ctx) {
  const el = document.getElementById('cardDetailRowCollection');
  if (!el) return;
  el.className = 'card-detail-qty-row';
  el.innerHTML = `<span class="card-detail-qty-row-label">Collection</span>
    <div class="card-detail-qty-fill">${_htmlCardDetailCollectionRows(ctx)}</div>`;
}

function _deckSlotZoneLabel(deck, slot) {
  if (!deck || !slot) return '';
  const key = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(slot) : (slot.uid || '');
  const match = (pool) => (pool || []).some(c => {
    const k = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c.uid || '');
    return k && k === key;
  });
  const mb = typeof _deckMaybeBoard === 'function' ? _deckMaybeBoard(deck) : (deck.maybeboard || deck.sideboard || []);
  const sb = typeof _deckMatchSideboard === 'function' ? _deckMatchSideboard(deck) : [];
  if (match(mb)) return ' (maybe board)';
  if (match(sb)) return ' (sideboard)';
  return '';
}

function _htmlCardDetailDeckNameMeta(activeDeck, zoneHint) {
  if (!activeDeck) return '';
  const name = `${activeDeck.name || 'Deck'}${zoneHint || ''}`;
  return `<div class="card-detail-qty-deck-name" id="cardDetailDeckNameMeta">${escapeHtml(name)}</div>`;
}

function _htmlCardDetailDeckQtyCounter(ctx) {
  const { card, activeDeck, activeDeckCard, actionUid, inDeckQty } = ctx;
  const nameMeta = _htmlCardDetailDeckNameMeta(activeDeck, '');

  // A deck this account cannot change shows its count and no way to alter it.
  if (activeDeck && _cardDetailDeckIsReadOnly()) {
    const zoneHint = activeDeckCard ? _deckSlotZoneLabel(activeDeck, activeDeckCard) : '';
    return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({
      qty: inDeckQty || 0, muted: !(inDeckQty > 0), interactive: false,
    })}${_htmlCardDetailDeckNameMeta(activeDeck, zoneHint)}</div>`;
  }

  // No active deck → single muted placeholder row.
  if (!activeDeck) {
    return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({ qty: 0, muted: true, interactive: false })}${nameMeta}</div>`;
  }

  const sid = card && card.scryfallId ? String(card.scryfallId) : '';

  // Cards with no scryfallId can't be split by printing/finish — keep the single counter.
  if (!sid) {
    const zoneHint = activeDeckCard ? _deckSlotZoneLabel(activeDeck, activeDeckCard) : '';
    const meta = _htmlCardDetailDeckNameMeta(activeDeck, zoneHint);
    const esc = String(actionUid || '').replace(/'/g, "\\'");
    if (!activeDeckCard || !(inDeckQty > 0)) {
      return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({
        qty: 0, qtyId: 'detailQty_deck', muted: true, interactive: false,
      })}${meta}</div>`;
    }
    return `<div class="card-detail-qty-printing">${_htmlCardDetailQtyControlRow({
      qty: inDeckQty,
      qtyId: 'detailQty_deck',
      onMinus: `adjustDeckQtyFromDetail('${esc}',-1)`,
      onPlus: `adjustDeckQtyFromDetail('${esc}',1)`,
    })}${meta}</div>`;
  }

  // Split Non-foil / Foil rows for this printing, mirroring the "In collection" rows so
  // you can move a copy between finishes without removing and re-adding the card.
  const readOnly = (typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared);
  const enc = encodeURIComponent(sid);
  const nfSlot = _findActiveDeckSlotByCardKey(activeDeck, sid + '_n');
  const fSlot  = _findActiveDeckSlotByCardKey(activeDeck, sid + '_f');
  const nfQ = nfSlot ? (nfSlot.qty || 0) : 0;
  const fQ  = fSlot ? (fSlot.qty || 0) : 0;
  const nfMeta = nfSlot ? _deckSlotZoneLabel(activeDeck, nfSlot).replace(/^\s*\(|\)\s*$/g, '').trim() : '';
  const fMeta  = fSlot ? _deckSlotZoneLabel(activeDeck, fSlot).replace(/^\s*\(|\)\s*$/g, '').trim() : '';

  if (readOnly) {
    return `<div class="card-detail-qty-printing">
        ${_htmlCardDetailQtyControlRow({ label: 'Non-foil', qty: nfQ, interactive: false, meta: nfMeta })}
        ${_htmlCardDetailQtyControlRow({ label: 'Foil', qty: fQ, interactive: false, meta: fMeta })}
      ${nameMeta}</div>`;
  }

  return `<div class="card-detail-qty-printing">
      ${_htmlCardDetailQtyControlRow({
        label: 'Non-foil',
        qty: nfQ,
        qtyId: 'detailQty_deck_nf',
        onMinus: `adjustDeckPrintingQtyFromDetail(decodeURIComponent('${enc}'),false,-1)`,
        onPlus: `adjustDeckPrintingQtyFromDetail(decodeURIComponent('${enc}'),false,1)`,
        meta: nfMeta,
      })}
      ${_htmlCardDetailQtyControlRow({
        label: 'Foil',
        qty: fQ,
        qtyId: 'detailQty_deck_f',
        onMinus: `adjustDeckPrintingQtyFromDetail(decodeURIComponent('${enc}'),true,-1)`,
        onPlus: `adjustDeckPrintingQtyFromDetail(decodeURIComponent('${enc}'),true,1)`,
        meta: fMeta,
      })}
    ${nameMeta}</div>`;
}

function _patchCardDetailDeckQty(uid) {
  const modal = document.getElementById('cardDetailModal');
  if (!modal?.classList.contains('open')) return;
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck || !_isDeckBuilderMainTabActive()) return;
  const ref = String(uid || '');

  // Split foil/non-foil rows present → recompute both from the inspector's current printing.
  // A zone change (e.g. a copy entering the maybe board) needs a full re-render so the meta
  // hint updates, so fall through to _syncCardDetailRowInDeck when the meta would change.
  const elNf = document.getElementById('detailQty_deck_nf');
  const elF = document.getElementById('detailQty_deck_f');
  if (elNf || elF) {
    const sid = _cardDetailCurrentCard?.scryfallId ? String(_cardDetailCurrentCard.scryfallId) : '';
    if (sid) {
      const nfSlot = _findActiveDeckSlotByCardKey(deck, sid + '_n');
      const fSlot = _findActiveDeckSlotByCardKey(deck, sid + '_f');
      if (elNf) elNf.textContent = String(nfSlot ? (nfSlot.qty || 0) : 0);
      if (elF) elF.textContent = String(fSlot ? (fSlot.qty || 0) : 0);
      return;
    }
  }

  // Single-counter fallback (cards without a scryfallId).
  const slot = _findActiveDeckSlotByCardKey(deck, ref);
  const qtyEl = document.getElementById('detailQty_deck');
  if (slot && qtyEl) {
    qtyEl.textContent = String(slot.qty || 1);
    return;
  }
  const row = document.getElementById('cardDetailRowInDeck');
  if (!row) return;
  const actionUid = _cardDetailCurrentUid || ref;
  _syncCardDetailRowInDeck({
    activeDeck: deck,
    activeDeckCard: slot,
    actionUid,
    inDeckQty: slot?.qty || 0,
  });
}

/**
 * Add/remove a specific printing+finish in the active deck's main zone from the inspector's
 * split "In deck" rows. Existing slots route through the zone-aware adjuster; a brand-new
 * finish gets a fresh main-deck slot cloned from the printing currently shown.
 */
function adjustDeckPrintingQtyFromDetail(scryfallId, wantFoil, delta) {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) return;
  if (typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared) return;
  const sid = String(scryfallId || '');
  if (!sid) return;
  const d = Number(delta);
  if (!d || d !== Math.trunc(d)) return;
  const foil = !!wantFoil;
  const key = sid + (foil ? '_f' : '_n');

  const slot = _findActiveDeckSlotByCardKey(deck, key);
  if (slot) {
    // Existing slot in some zone → reuse the zone-aware adjuster (it patches the rows).
    adjustDeckQtyFromDetail(key, d);
    return;
  }
  if (d < 0) return; // nothing to remove

  // No slot yet → create one in the MAIN deck for this exact printing + finish.
  let template = (_cardDetailCurrentCard && String(_cardDetailCurrentCard.scryfallId) === sid)
    ? _cardDetailCurrentCard
    : _findTemplateCardForPrinting(sid);
  if (!template) { showNotif('Could not add to deck', true); return; }
  const newCard = { ...template, uid: key, scryfallId: sid, foil, qty: d };
  delete newCard.isCommander;
  delete newCard.deckTags;
  if (typeof _applyGlobalCustomTagsToCard === 'function') _applyGlobalCustomTagsToCard(newCard);
  deck.cards = deck.cards || [];
  deck.cards.push(newCard);
  if (typeof recordDeckEvent === 'function') recordDeckEvent('add', newCard);
  if (typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  if (typeof renderActiveDeck === 'function') renderActiveDeck();
  if (typeof scheduleEDHRECRefresh === 'function') scheduleEDHRECRefresh();
  _patchCardDetailDeckQty(key);
}

function adjustDeckQtyFromDetail(uid, delta) {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) return;
  const d = Number(delta);
  if (!d || d !== Math.trunc(d)) return;
  const ref = String(uid || '');
  const inMain = (deck.cards || []).find(c => {
    const k = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c.uid || '');
    return k === ref || c.uid === ref;
  });
  const mbPool = typeof _deckMaybeBoard === 'function' ? _deckMaybeBoard(deck) : (deck.maybeboard || []);
  const sbPool = typeof _deckMatchSideboard === 'function' ? _deckMatchSideboard(deck) : (deck.sideboard || []);
  const inMb = mbPool.find(c => {
    const k = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c.uid || '');
    return k === ref || c.uid === ref;
  });
  const inMatchSb = sbPool.find(c => {
    const k = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c.uid || '');
    return k === ref || c.uid === ref;
  });
  if (inMain && typeof adjustDeckCardQtyByUid === 'function') {
    adjustDeckCardQtyByUid(ref, d);
  } else if (inMb && typeof adjustSideboardCardQtyByUid === 'function') {
    adjustSideboardCardQtyByUid(ref, d);
  } else if (inMatchSb && typeof adjustMatchSideboardCardQtyByUid === 'function') {
    adjustMatchSideboardCardQtyByUid(ref, d);
  } else return;
  _patchCardDetailDeckQty(ref);
}

function setCardCustomCmc(actionUid, rawVal) {
  const val = String(rawVal ?? '').trim();
  const parsed = val === '' ? null : parseFloat(val);
  const customCmc = (parsed !== null && Number.isFinite(parsed) && parsed >= 0) ? parsed : null;

  const applyTo = (card) => {
    if (!card) return false;
    if (customCmc === null) delete card.customCmc;
    else card.customCmc = customCmc;
    return true;
  };

  // Apply to every matching card in collection, wishlist, and all decks (match by name for universal override)
  const ref = String(actionUid || '');
  const findName = (() => {
    const deckCards = (decks || []).flatMap(d => d.cards || []);
    const src = collection.find(c => c.uid === ref || c.scryfallId === ref)
      || wishlist.find(c => c.uid === ref || c.scryfallId === ref)
      || deckCards.find(c => c.uid === ref || c.scryfallId === ref);
    return src?.name || '';
  })();

  const nameLow = findName.toLowerCase();
  let collChanged = false;
  for (const c of collection) {
    if ((c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) && applyTo(c)) collChanged = true;
  }
  if (collChanged) save('collection');

  for (const deck of (decks || [])) {
    let changed = false;
    const zones = [deck.cards, deck.maybeboard, deck.sideboard].filter(Array.isArray);
    for (const zone of zones) {
      for (const c of zone) {
        if (c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) {
          applyTo(c); changed = true;
        }
      }
    }
    if (changed && typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  }

  // Refresh mana curve / gameplan if deck builder is active
  if (typeof renderManaCurve === 'function' && typeof getActiveDeck === 'function') {
    const deck = getActiveDeck();
    if (deck) {
      renderManaCurve(deck);
      if (typeof renderManaGenerationProfile === 'function') renderManaGenerationProfile(deck);
      if (typeof renderCommanderGameplan === 'function') renderCommanderGameplan(deck);
    }
  }

  // Update the reset button visibility
  const wrap = document.getElementById('cardDetailCustomCmcWrap');
  if (wrap) {
    const input = wrap.querySelector('input');
    const resetBtn = wrap.querySelector('.card-detail-cmc-reset');
    const defaultCmc = parseFloat(input?.dataset.defaultCmc ?? '0');
    const isCustom = customCmc !== null && customCmc !== defaultCmc;
    if (resetBtn) resetBtn.style.display = isCustom ? '' : 'none';
    if (input) input.classList.toggle('is-custom', isCustom);
  }
}

function setCardCustomPip(actionUid, color, rawVal) {
  const val = String(rawVal ?? '').trim();
  const parsed = parseInt(val, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return;

  const ref = String(actionUid || '');
  const baseCard = collection.find(c => c.uid === ref || c.scryfallId === ref)
    || (decks || []).flatMap(d => d.cards || []).find(c => c.uid === ref || c.scryfallId === ref);
  if (!baseCard) return;
  const naturalPips = typeof _parseManaSymbols === 'function' ? _parseManaSymbols(baseCard.mana || '') : { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const naturalCmc = baseCard.cmc ?? 0;
  const nameLow = (baseCard.name || '').toLowerCase();

  // Pips drive CMC: new total = sum of all colored pips after the change.
  // User can then manually raise CMC above that total to add generic mana.
  let newPipTotal = null;
  let newPips = null;

  const applyTo = (card) => {
    if (!card) return false;
    const base = (card.customPips && typeof card.customPips === 'object')
      ? { W: 0, U: 0, B: 0, R: 0, G: 0, ...card.customPips }
      : { W: naturalPips.W || 0, U: naturalPips.U || 0, B: naturalPips.B || 0, R: naturalPips.R || 0, G: naturalPips.G || 0 };
    base[color] = parsed;
    const isDefault = ['W','U','B','R','G'].every(c => (base[c] || 0) === (naturalPips[c] || 0));
    if (isDefault) delete card.customPips;
    else card.customPips = base;
    // Sync CMC to colored pip total
    const pipTotal = ['W','U','B','R','G'].reduce((s, c) => s + (base[c] || 0), 0);
    if (pipTotal !== naturalCmc) card.customCmc = pipTotal;
    else delete card.customCmc;
    newPipTotal = pipTotal;
    newPips = base;
    return true;
  };

  let collChanged = false;
  for (const c of collection) {
    if ((c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) && applyTo(c)) collChanged = true;
  }
  if (collChanged) save('collection');

  for (const deck of (decks || [])) {
    let changed = false;
    const zones = [deck.cards, deck.maybeboard, deck.sideboard].filter(Array.isArray);
    for (const zone of zones) {
      for (const c of zone) {
        if (c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) {
          applyTo(c); changed = true;
        }
      }
    }
    if (changed && typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  }

  if (typeof renderManaCurve === 'function' && typeof getActiveDeck === 'function') {
    const deck = getActiveDeck();
    if (deck) {
      renderManaCurve(deck);
      if (typeof renderCommanderGameplan === 'function') renderCommanderGameplan(deck);
    }
  }

  // Update pip UI
  const wrap = document.getElementById('cardDetailCustomPipsWrap');
  if (wrap) {
    wrap.querySelectorAll('input[data-color]').forEach(inp => {
      const def = parseInt(inp.dataset.defaultPip || '0', 10);
      const cur = parseInt(inp.value || '0', 10);
      inp.classList.toggle('is-custom', cur !== def);
    });
    const hasCustom = ['W','U','B','R','G'].some(c => {
      const inp = wrap.querySelector(`input[data-color="${c}"]`);
      return inp ? parseInt(inp.value || '0', 10) !== parseInt(inp.dataset.defaultPip || '0', 10) : false;
    });
    const resetBtn = wrap.querySelector('.card-detail-pips-reset');
    if (resetBtn) resetBtn.style.display = hasCustom ? '' : 'none';
  }

  // Sync CMC input to new pip total
  if (newPipTotal !== null) {
    const cmcWrap = document.getElementById('cardDetailCustomCmcWrap');
    if (cmcWrap) {
      const cmcInput = cmcWrap.querySelector('input');
      const cmcReset = cmcWrap.querySelector('.card-detail-cmc-reset');
      const defaultCmc = parseFloat(cmcInput?.dataset.defaultCmc ?? '0');
      if (cmcInput) {
        cmcInput.value = newPipTotal;
        cmcInput.classList.toggle('is-custom', newPipTotal !== defaultCmc);
      }
      if (cmcReset) cmcReset.style.display = newPipTotal !== defaultCmc ? '' : 'none';
    }
  }
}

function resetCardCustomPips(actionUid) {
  const ref = String(actionUid || '');
  const baseCard = collection.find(c => c.uid === ref || c.scryfallId === ref)
    || (decks || []).flatMap(d => d.cards || []).find(c => c.uid === ref || c.scryfallId === ref);
  const nameLow = (baseCard?.name || '').toLowerCase();

  let collChanged = false;
  for (const c of collection) {
    if (c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) {
      delete c.customPips; delete c.customCmc; collChanged = true;
    }
  }
  if (collChanged) save('collection');

  for (const deck of (decks || [])) {
    let changed = false;
    const zones = [deck.cards, deck.maybeboard, deck.sideboard].filter(Array.isArray);
    for (const zone of zones) {
      for (const c of zone) {
        if (c.uid === ref || c.scryfallId === ref || (nameLow && c.name?.toLowerCase() === nameLow)) {
          delete c.customPips; delete c.customCmc; changed = true;
        }
      }
    }
    if (changed && typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  }

  if (typeof renderManaCurve === 'function' && typeof getActiveDeck === 'function') {
    const deck = getActiveDeck();
    if (deck) {
      renderManaCurve(deck);
      if (typeof renderCommanderGameplan === 'function') renderCommanderGameplan(deck);
    }
  }

  const wrap = document.getElementById('cardDetailCustomPipsWrap');
  if (wrap) {
    wrap.querySelectorAll('input[data-color]').forEach(inp => {
      inp.value = inp.dataset.defaultPip || '0';
      inp.classList.remove('is-custom');
    });
    const resetBtn = wrap.querySelector('.card-detail-pips-reset');
    if (resetBtn) resetBtn.style.display = 'none';
  }
  // Also reset the CMC input to natural
  const cmcWrap = document.getElementById('cardDetailCustomCmcWrap');
  if (cmcWrap) {
    const cmcInput = cmcWrap.querySelector('input');
    const cmcReset = cmcWrap.querySelector('.card-detail-cmc-reset');
    const defaultCmc = parseFloat(cmcInput?.dataset.defaultCmc ?? '0');
    if (cmcInput) { cmcInput.value = defaultCmc; cmcInput.classList.remove('is-custom'); }
    if (cmcReset) cmcReset.style.display = 'none';
  }
}

function _syncCardDetailRowInDeck(ctx) {
  const el = document.getElementById('cardDetailRowInDeck');
  if (!el) return;
  const show = !!(ctx.activeDeck && _isDeckBuilderMainTabActive());
  if (!show) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  el.className = 'card-detail-qty-row';
  el.style.display = 'flex';
  el.innerHTML = `<span class="card-detail-qty-row-label">Deck</span>
    <div class="card-detail-qty-fill">${_htmlCardDetailDeckQtyCounter(ctx)}</div>`;
}

function _showCardDetailChangePrinting(ctx) {
  const { isOwned, activeDeckCard } = ctx;
  if (isOwned) return true;
  return !!(activeDeckCard && _isDeckBuilderMainTabActive());
}

function _htmlCardDetailChangePrintingBtn() {
  return `<button type="button" class="btn btn-outline btn-sm" title="Change printing" onclick="openVersionPickerFromCardDetail()"><svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 0 1-8.6 3.5"/><path d="M3 8a5 5 0 0 1 8.6-3.5"/><path d="M11.6 1.8v2.7H8.9"/><path d="M4.4 14.2v-2.7h2.7"/></svg>Printing</button>`;
}

/**
 * True while the inspector is showing a card from someone else's collection.
 *
 * Everything in the action row writes through a uid, and in a shared view that
 * uid belongs to the owner, not the viewer — so Edit Tags wrote against a card
 * the viewer does not have (tags are per-user), and Remove filtered the viewer's
 * own collection by an id that is not in it. Neither did what it looked like it
 * was doing. The whole row is withheld instead.
 *
 * Leaving the shared view is the only way to get here with the flag set (showTab
 * exits it for any tab but the collection), so the flag alone is the condition.
 */
function _cardDetailIsSharedCollection() {
  return !!_viewingSharedCollOwnerId;
}

/**
 * True while the deck on screen is one this account cannot change — a deck
 * shared read-only, or somebody else's opened from Browse or a share link.
 *
 * The inspector is the one place every deck action is reachable from, so it
 * takes the same gate the deck list does: nothing here writes to the deck, its
 * tags or its colouring. The Collection rows are untouched — those are the
 * viewer's own cards and have nothing to do with whose deck is open.
 */
function _cardDetailDeckIsReadOnly() {
  if (typeof canEditActiveDeck !== 'function' || typeof getActiveDeck !== 'function') return false;
  return !!getActiveDeck() && !canEditActiveDeck();
}

/**
 * True while the inspector is open over a deck in the builder.
 *
 * The Decks tab alone is not enough — it shows the deck list with no deck open,
 * and a deck stays "active" after you leave for the collection or the wishlist.
 * Both have to hold: this tab, and a deck on it.
 */
function _cardDetailInDeckBuilder() {
  if (!_isDeckBuilderMainTabActive()) return false;
  return typeof getActiveDeck === 'function' ? !!getActiveDeck() : false;
}

// Shared by the full builder and the in-place sync so the two paths can't drift.
function _htmlCardDetailPrimaryActionsInner(ctx) {
  const { isOwned, isCommanderCandidate, actionUid, uid } = ctx;
  const printBtn = _showCardDetailChangePrinting(ctx) ? _htmlCardDetailChangePrintingBtn() : '';
  const swapBtns = typeof _htmlCardDetailSwapActionsInner === 'function' ? _htmlCardDetailSwapActionsInner(ctx) : '';
  if (_cardDetailIsSharedCollection()) {
    return '<div class="card-detail-readonly-note">Read-only — this card is in a collection shared with you</div>';
  }
  // Edit Tags moved into the Tags & Coloring section, beside the tags it edits.
  // Already in the open deck → no "+ Add to Deck" (the zone/swap buttons cover it).
  // A read-only deck never offers it at all.
  const inOpenDeck = _cardDetailDeckIsReadOnly()
    || !!(ctx.activeDeckCard && (ctx.inDeckQty || 0) > 0)
    || (typeof cardDetailIsPlannedAdd === 'function' && cardDetailIsPlannedAdd(ctx));
  // No "+ Add to Collection" anywhere in here: collecting is what Add Cards is
  // for, and an inspector opened from a deck or a set is not a place to acquire.
  return isOwned
    ? `${inOpenDeck ? '' : `<button class="btn btn-primary btn-sm" title="Add one copy to the open deck" onclick="addToDeckFromDetail('${actionUid}')">Add to deck</button>`}
               ${printBtn}
               ${swapBtns}
               <button class="btn btn-danger btn-sm" title="Remove this printing from your collection" onclick="removeFromCollection('${actionUid}')">Remove from collection</button>`
    : `${printBtn}
               ${swapBtns}`;
}

function _syncCardDetailRowPrimaryActions(ctx) {
  const el = document.getElementById('cardDetailRowPrimaryActions');
  if (!el) return;
  el.className = 'card-detail-actions';
  el.innerHTML = _htmlCardDetailPrimaryActionsInner(ctx);
}


function _htmlCardDetailTagToDeckInner(btnsHtml) {
  return `<div class="card-detail-section-label">TAG TO DECK <span class="card-detail-section-hint">· adds 1 copy to that deck's maybe board</span></div>
      <div class="card-detail-chiprow">${btnsHtml}</div>`;
}

// Computes whether the tag-to-deck block shows and its inner HTML. Shared by the
// full builder and the in-place sync so both render the same markup.
function _cardDetailTagToDeckData(ctx) {
  const { card, isOwned, actionUid } = ctx;
  // Shared collection view: decks owned by the same person that the viewer can edit
  if (_viewingSharedCollOwnerId) {
    const ownerDecks = (typeof sharedDecks !== 'undefined' ? sharedDecks : [])
      .filter(d => Number(d.ownerId) === Number(_viewingSharedCollOwnerId) && d.userPermission !== 'view');
    if (!ownerDecks.length) return { show: false, html: '' };
    const sid = card.scryfallId || '';
    const foilFlag = !!card.foil;
    const cardUid = card.uid || '';
    const btns = ownerDecks.map(d => {
      const tagged = (d.maybeboard || []).some(c => c.scryfallId === sid && !!c.foil === foilFlag);
      return '<button class="btn btn-sm ' + (tagged ? 'btn-primary' : 'btn-outline') + '" onclick="toggleSharedCollectionDeckTag(\'' + cardUid + '\',\'' + sid + '\',' + foilFlag + ',\'' + d.id + '\')">' + escapeHtml(d.name) + '</button>';
    }).join('');
    return { show: true, html: _htmlCardDetailTagToDeckInner(btns) };
  }
  const show = !!(isOwned && decks.length > 0);
  if (!show) return { show: false, html: '' };
  const btns = decks.map(d => {
    const tagged = (card.deckTags || []).includes(d.id);
    return '<button class="btn btn-sm ' + (tagged ? 'btn-primary' : 'btn-outline') + '" onclick="toggleDeckTag(\'' + actionUid + '\',\'' + d.id + '\')">' + escapeHtml(d.name) + '</button>';
  }).join('');
  return { show: true, html: _htmlCardDetailTagToDeckInner(btns) };
}

/** Deck pinning lives in the Pin dropdown now; this wrap stays empty. */
function _syncCardDetailTagToDeckWrap() {}

function _syncCardDetailReplacementsMount(showReplacements, replacementsHtml) {
  const replEl = document.getElementById('cardDetailReplacementsMount');
  if (!replEl) return;
  if (showReplacements && replacementsHtml) {
    replEl.style.display = '';
    replEl.innerHTML = replacementsHtml;
  } else {
    replEl.style.display = 'none';
    replEl.innerHTML = '';
  }
}

function _syncCardDetailInspectorInPlace(card, ctx) {
  if (!_syncCardDetailLeftInPlace(card, ctx)) return false;
  _patchCardDetailInspectorDom(card, ctx.isOwned);
  const tagsEl = document.getElementById('cardDetailDefaultTags');
  if (!tagsEl || !document.getElementById('cardDetailRowCollection')) return false;
  tagsEl.innerHTML = _renderCardDetailDefaultTagsInitialHtml(card);
  _syncCardDetailTagsEmptyHint();
  _syncCardDetailRowCollection(ctx);
  _syncCardDetailRowInDeck(ctx);
  _syncCardDetailRowPrimaryActions(ctx);
  const editTagsEl = document.getElementById('cardDetailEditTagsWrap');
  if (editTagsEl) editTagsEl.innerHTML = _htmlCardDetailEditTagsBtn(ctx);
  _syncCardDetailColorRow(ctx);
  _syncCardDetailTagToDeckWrap(ctx);
  void _loadCardDetailMyTags(card);
  return true;
}

/**
 * Foil overlay + badge for a card image. Surge foil keeps the `card-foil-overlay`
 * class so the inspector's teardown selector still matches, and adds the rippling
 * variant on top. Non-foil cards render nothing.
 */
function _htmlFoilOverlay(card) {
  if (!card?.foil) return '';
  const surge = typeof isSurgeFoilCard === 'function' && isSurgeFoilCard(card);
  // The shimmer says foil on its own — the word across the bottom of every foil
  // card covered the art to repeat it. Surge keeps its own distinct animation
  // (.card-surge-overlay), so the two finishes still read apart without a label.
  return surge
    ? '<div class="card-foil-overlay card-surge-overlay"></div>'
    : '<div class="card-foil-overlay"></div>';
}

function _htmlCardDetailArtSlotInner(card) {
  const imgAlt = String(card.name || '').replace(/"/g, '&quot;');
  if (card.imageLarge || card.image) {
    return `<div class="card-detail-art-shell${card.foil ? ' is-foil' : ''}">
              <img id="cardDetailMainImg" class="card-detail-img" src="${card.imageLarge || card.image}" alt="${imgAlt}">
              ${_htmlFoilOverlay(card)}
              <button id="cardFaceFlipBtn" class="btn btn-outline btn-sm card-detail-flip-btn" onclick="flipCardDetailFace()" style="display:none">↻</button>
            </div>`;
  }
  return '<div class="card-detail-art-noimg">No Image</div>';
}

function _htmlCardDetailVendorRows(card) {
  const scryfallHref = (card.set && card.number)
    ? `https://scryfall.com/card/${card.set}/${card.number}`
    : `https://scryfall.com/search?q=${encodeURIComponent(card.name || '')}`;
  return {
    row1: `<a href="https://www.tcgplayer.com/search/all/product?q=${encodeURIComponent(card.name)}" target="_blank" class="btn btn-outline btn-sm">TCGPlayer</a>
          <a href="https://www.cardkingdom.com/catalog/search?search=header&filter[search]=mtg_advanced&filter[tab]=mtg_card&filter[name]=${encodeURIComponent(card.name)}" target="_blank" class="btn btn-outline btn-sm">Card Kingdom</a>`,
    row2: `<a href="https://edhrec.com/cards/${card.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}" target="_blank" class="btn btn-outline btn-sm">EDHREC</a>
          <a href="${scryfallHref}" target="_blank" class="btn btn-outline btn-sm">Scryfall</a>`,
  };
}

function _htmlCardDetailUtilityIconsInner(ctx) {
  const { card, isOwned, actionUid, uid, isWishlisted } = ctx;
  const icons = [];
  icons.push(`<button class="btn btn-outline btn-sm card-detail-utility-btn${isWishlisted ? ' active' : ''}" onclick="toggleWishlistFromDetail('${uid}')" title="${isWishlisted ? 'Wishlisted — click to remove' : 'Add to wishlist'}" aria-label="Wishlist"><svg class="tf-ic" viewBox="0 0 16 16" fill="${isWishlisted ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13.5S2.5 10.2 2.5 6.4a3 3 0 0 1 5.5-1.7A3 3 0 0 1 13.5 6.4c0 3.8-5.5 7.1-5.5 7.1z"/></svg><span class="cdu-label">Wishlist</span></button>`);
  // Star and Upgrade write through actionUid into the viewer's own collection, so
  // in a shared view they would act on an id that is not in it. isOwned is true
  // there because ownership is read from the owner's cards (see
  // _cardDetailOwnershipView), which is right for showing counts and wrong for
  // offering edits.
  const canEditThisCard = isOwned && !_cardDetailIsSharedCollection();
  if (canEditThisCard) icons.push(`<button class="btn btn-outline btn-sm card-detail-utility-btn" onclick="flagUpgradeTargetFromDetail('${actionUid}')" title="Want a better printing, foil, or condition" aria-label="Upgrade"><svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13.5V5"/><path d="M4.5 8 8 4.5 11.5 8"/><path d="M4.5 2.5h7"/></svg><span class="cdu-label">Upgrade</span></button>`);
  icons.push(`<button class="btn btn-outline btn-sm card-detail-utility-btn" onclick="openPriceWatchModal('${escapeHtml(card.scryfallId || '')}', ${!!card.foil}, ${JSON.stringify(card.name || '').replace(/"/g, '&quot;')})" title="Set price alerts for this card" aria-label="Watch price"><svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6a4 4 0 0 0-8 0c0 4.5-2 5.5-2 5.5h12s-2-1-2-5.5"/><path d="M9.3 13.5a1.5 1.5 0 0 1-2.6 0"/></svg><span class="cdu-label">Alert</span></button>`);
  if (canEditThisCard) icons.push(`<button type="button" id="cardDetailStarBtn" class="btn btn-outline btn-sm card-detail-utility-btn${card.starred ? ' active' : ''}" data-detail-uid="${actionUid}" onclick="toggleCardStar('${actionUid}',event)" title="${card.starred ? 'Starred — click to unstar' : 'Star this card'}" aria-label="Star"><svg class="tf-ic" viewBox="0 0 16 16" fill="${card.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg><span class="cdu-label">Star</span></button>`);
  // Pin (was "tag to deck"): dropdown of decks; pinning drops the card on that
  // deck's maybe board and the deck stays ticked in the list.
  const pinData = _cardDetailPinDecks(ctx);
  if (pinData.show) {
    const pinned = pinData.decks.some(d => d.pinned);
    icons.push(`<span class="glass-dd-wrap card-detail-pin-wrap">`
      + `<button type="button" id="cardDetailPinBtn" class="btn btn-outline btn-sm card-detail-utility-btn${pinned ? ' active' : ''}" title="Pin to a deck's maybe board" aria-label="Pin to deck" onclick="event.stopPropagation();toggleCardDetailPinMenu('${actionUid}')">`
      + `<svg class="tf-ic" viewBox="0 0 16 16" fill="${pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 1.8h4v1.4L8.8 5.4v3.2l2.2 1v1.2H5v-1.2l2.2-1V5.4L6 3.2z"/><line x1="8" y1="11" x2="8" y2="14.6"/></svg><span class="cdu-label">Pin</span></button>`
      + `</span>`);
  }
  return icons.join('');
}

/**
 * The card an unowned pin acts on, from the ref the inspector's buttons carry.
 *
 * The open inspector is the first answer — it holds the very card on screen,
 * including one handed over prefetched that is in no local pool at all. The
 * pools are the fallback for a ref that arrives without the modal open.
 */
function _pinSourceCardForRef(ref) {
  const key = String(ref || '');
  const matches = c => !!c && (c.uid === key || c.scryfallId === key);
  if (_cardDetailCurrentCard && (matches(_cardDetailCurrentCard) || _cardDetailCurrentUid === key)) {
    return _cardDetailCurrentCard;
  }
  if (!key) return null;
  const pools = [
    typeof wishlist !== 'undefined' ? wishlist : [],
    ...(typeof decks !== 'undefined' ? decks : []).map(d => [
      ...(d.cards || []), ...(d.maybeboard || []), ...(d.sideboard || []),
      ...(d.adds || []), ...(d.cuts || []),
    ]),
    ...(typeof sharedDecks !== 'undefined' ? sharedDecks : []).map(d => d.cards || []),
  ];
  for (const pool of pools) {
    const hit = pool.find(matches);
    if (hit) return hit;
  }
  return null;
}

/** Does this deck's maybe board already hold that card? */
function _deckMaybeBoardHasCard(deck, card) {
  const pool = (deck && deck.maybeboard) || [];
  if (!pool.length || !card) return false;
  const keyOf = c => (typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c && c.uid) || '');
  const key = keyOf(card);
  return pool.some(c => (key && keyOf(c) === key) || (card.uid && c.uid === card.uid));
}

/** Decks the Pin dropdown offers, with their current pinned state. */
function _cardDetailPinDecks(ctx) {
  const { card, isOwned } = ctx || {};
  if (!card) return { show: false, decks: [], shared: false };
  if (_viewingSharedCollOwnerId) {
    const sid = card.scryfallId || '';
    const foilFlag = !!card.foil;
    const owner = (typeof sharedDecks !== 'undefined' ? sharedDecks : [])
      .filter(d => Number(d.ownerId) === Number(_viewingSharedCollOwnerId) && d.userPermission !== 'view')
      .map(d => ({ id: d.id, name: d.name, pinned: (d.maybeboard || []).some(c => c.scryfallId === sid && !!c.foil === foilFlag) }));
    return { show: owner.length > 0, decks: owner, shared: true };
  }
  if (typeof decks === 'undefined' || !decks.length) return { show: false, decks: [], shared: false };
  // Owning the card is not the question — a card you are still hunting is exactly
  // the kind that belongs on a maybe board. What changes with ownership is where
  // the pin is recorded: an owned card carries it on its collection row, while an
  // unowned one has no such row, so the maybe board itself is the record.
  if (!isOwned) {
    return {
      show: true,
      shared: false,
      decks: decks.map(d => ({ id: d.id, name: d.name, pinned: _deckMaybeBoardHasCard(d, card) })),
    };
  }
  return {
    show: true,
    shared: false,
    decks: decks.map(d => ({ id: d.id, name: d.name, pinned: (card.deckTags || []).includes(d.id) })),
  };
}

function _closeCardDetailPinMenu() {
  document.querySelectorAll('.card-detail-pin-menu').forEach(m => m.remove());
}

/** Glass dropdown of decks, styled like the deck-list menus. */
function toggleCardDetailPinMenu(uid) {
  const open = !!document.querySelector('.card-detail-pin-menu');
  if (typeof _glassMenuCloseAll === 'function') _glassMenuCloseAll();
  _closeCardDetailPinMenu();
  if (!open) _openCardDetailPinMenu(uid);
}

/**
 * Rendered into <body> with fixed positioning, not inside the button: the
 * inspector's scroll container clips absolutely-positioned children, so a
 * long deck list ran off the modal and couldn't be reached. Flips above the
 * button when there's no room below and clamps to the viewport.
 */
function _openCardDetailPinMenu(uid) {
  const btn = document.getElementById('cardDetailPinBtn');
  if (!btn) return;
  const card = _cardDetailCurrentCard
    || (typeof collection !== 'undefined' ? collection.find(c => c.uid === uid) : null);
  // Not assumed: an unowned wishlist card pins too, and its ticks come from the
  // maybe boards rather than from a collection row.
  const owned = window.Ownership?.resolveOwnedCard
    ? window.Ownership.resolveOwnedCard(collection || [], card || { uid })
    : (collection || []).find(c => c.uid === (card?.uid || uid));
  const data = _cardDetailPinDecks({ card, isOwned: !!owned });

  const menu = document.createElement('div');
  menu.className = 'glass-menu card-detail-pin-menu';
  if (!data.decks.length) {
    const empty = document.createElement('div');
    empty.className = 'glass-menu-item';
    empty.style.opacity = '0.6';
    empty.textContent = 'No decks yet';
    menu.appendChild(empty);
  }
  for (const d of data.decks) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'glass-menu-item' + (d.pinned ? ' selected' : '');
    item.textContent = d.name;
    item.addEventListener('click', e => {
      e.stopPropagation();
      if (data.shared) toggleSharedCollectionDeckTag(card?.uid || uid, card?.scryfallId || '', !!card?.foil, d.id);
      else toggleDeckTag(uid, d.id);
      // The toggle re-renders the inspector; repaint the menu so the new tick
      // shows and several decks can be pinned without reopening.
      setTimeout(() => { _closeCardDetailPinMenu(); _openCardDetailPinMenu(uid); }, 0);
    });
    menu.appendChild(item);
  }

  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  const margin = 8;
  const maxH = Math.min(320, window.innerHeight - margin * 2);
  menu.style.maxHeight = maxH + 'px';
  const h = Math.min(menu.offsetHeight, maxH);
  const w = menu.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below >= h + 12 ? r.bottom + 6 : Math.max(margin, r.top - h - 6);
  menu.style.top = Math.min(top, window.innerHeight - h - margin) + 'px';
  menu.style.left = Math.min(Math.max(margin, r.left), window.innerWidth - w - margin) + 'px';

  // Anchored to a rect, so scrolling the page or resizing invalidates it —
  // but scrolling WITHIN the menu (a long deck list) must not close it.
  const drop = e => {
    // This menu may already be gone — closed from elsewhere, or replaced by the
    // repaint after a pin. Retire the listener without touching whatever menu is
    // open now, or scrolling a reopened list would close it via the stale one.
    if (!menu.isConnected) {
      window.removeEventListener('resize', drop, true);
      window.removeEventListener('scroll', drop, true);
      return;
    }
    if (e && e.target && menu.contains(e.target)) return;
    _closeCardDetailPinMenu();
    window.removeEventListener('resize', drop, true);
    window.removeEventListener('scroll', drop, true);
  };
  window.addEventListener('resize', drop, true);
  window.addEventListener('scroll', drop, true);
}

function _htmlOpenCardDetailLeftColumn(card, ctx) {
  return `<div id="cardDetailArtWrap">${_htmlCardDetailArtSlotInner(card)}</div>
        <div id="cardDetailUtilityRow" class="card-detail-utility-row">${ctx ? _htmlCardDetailUtilityIconsInner(ctx) : ''}</div>`;
}

function _htmlOpenCardDetailReplacementsBlock() {
  return `<div class="card-detail-repl-block">
      <div class="card-detail-section-label">Suggested Replacements</div>
      <div id="cardReplacementsToolbar" class="card-replacements-toolbar" aria-label="Refine replacements"></div>
      <div id="cardReplacementsContainer"></div>
    </div>`;
}

function _htmlOpenCardDetailRightColumn(ctx) {
  const {
    card, isOwned, ownedCard, actionUid, uid,
    activeDeck, activeDeckCard, inDeckQty,
    isCommanderCandidate, isWishlisted,
  } = ctx;
  // The colouring control is builder-only (see _htmlCardDetailColorRow); the
  // heading and its help follow it rather than naming a control that isn't there.
  const coloringHere = !_cardDetailIsSharedCollection() && _cardDetailInDeckBuilder();
  const myTags = typeof _getGlobalCustomTagsForCard === 'function' ? _getGlobalCustomTagsForCard(card) : [];
  const tieredDefaults = typeof _tieredDefaultTagsForCard === 'function' ? _tieredDefaultTagsForCard(card) : [];
  let globalCustomTags = [...new Set([...myTags, ...tieredDefaults])];
  if (typeof _sortUserTagsForDisplay === 'function') globalCustomTags = _sortUserTagsForDisplay(globalCustomTags, card);
  const tieredSet = new Set(tieredDefaults.map(t => String(t || '').toLowerCase()));
  const mySet = new Set(myTags.map(t => String(t || '').toLowerCase()));
  const myTagsChipsHtml = globalCustomTags.length
    ? globalCustomTags.map(t => {
      const key = String(t || '').toLowerCase();
      const kind = (tieredSet.has(key) || (typeof _isProtectedDeckTag === 'function' && _isProtectedDeckTag(t) && !mySet.has(key)))
        ? 'default' : 'my';
      return _inspectorTagChipHtml(t, { kind, card });
    }).join('')
    : ''; // empty state is owned by the merged row (_syncCardDetailTagsEmptyHint)
  const actionUidRef = (actionUid || '').replace(/'/g, "\\'");
  const _naturalPips = typeof _parseManaSymbols === 'function' ? _parseManaSymbols(card.mana || '') : { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const _curPips = (card.customPips && typeof card.customPips === 'object')
    ? { W: 0, U: 0, B: 0, R: 0, G: 0, ...card.customPips }
    : _naturalPips;
  const _hasCustomPips = card.customPips != null;
  const _cmcCustom = card.customCmc != null && card.customCmc !== (card.cmc ?? 0);
  // (Advanced always opens collapsed now, regardless of custom CMC/pips/purchase price.)
  const _storedPurchase = typeof getStoredPurchasePrice === 'function' ? getStoredPurchasePrice(isOwned ? ownedCard || card : card) : null;
  const _purchaseManual = !!(isOwned && (ownedCard || card)?.purchasePriceManual);
  const showInDeckRow = !!(activeDeck && _isDeckBuilderMainTabActive());
  const inDeckInner = showInDeckRow
    ? `<span class="card-detail-qty-row-label">Deck</span>
          <div class="card-detail-qty-fill">${_htmlCardDetailDeckQtyCounter(ctx)}</div>`
    : '';
  return `
        <div id="cardDetailName" class="card-detail-name">${escapeHtml(typeof resolveCardDisplayName === 'function' ? resolveCardDisplayName(card) : card.name)}</div>
        <div class="card-detail-typeline">
          <span id="cardDetailType" class="card-detail-type">${typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(card) : (card.type || '')}</span>
          <span id="cardDetailPT" class="card-detail-stat"${(card.power && card.toughness) ? '' : ' style="display:none"'}>${(card.power && card.toughness) ? `${card.power}/${card.toughness}` : ''}</span>
          <span id="cardDetailLoyalty" class="card-detail-stat"${card.loyalty ? '' : ' style="display:none"'}>${card.loyalty ? `Loyalty: ${card.loyalty}` : ''}</span>
          ${_htmlCardDetailInlinePrice(card)}
        </div>
        <div id="cardDetailRowPrimaryActions" class="card-detail-actions">
          ${_htmlCardDetailPrimaryActionsInner(ctx)}
        </div>
        <div class="card-detail-qty-grid">
          <div id="cardDetailRowCollection" class="card-detail-qty-row">
            <span class="card-detail-qty-row-label">Collection</span>
            <div class="card-detail-qty-fill">${_htmlCardDetailCollectionRows(ctx)}</div>
          </div>
          <div id="cardDetailRowInDeck" class="card-detail-qty-row" style="display:${showInDeckRow ? 'flex' : 'none'}">
            ${inDeckInner}
          </div>
        </div>
        <div class="card-detail-section card-detail-section--flush">
          <div class="card-detail-section-label">TAGS${coloringHere ? ' &amp; COLORING' : ''}
            <span class="deck-cut-help tooltip-wrap card-detail-tag-help" tabindex="0" aria-label="What the tag colours mean">
              <span class="deck-cut-help-icon" aria-hidden="true">i</span>
              <span class="tooltip deck-cut-help-tooltip">
                <strong>Tag colours</strong><br>
                <strong>Green</strong> — default tag, derived from the card itself.<br>
                <strong>Blue</strong> — primary: one of this card's main roles.<br>
                <strong>Purple</strong> — secondary: a supporting role.<br>
                Click a tag to change its importance.${coloringHere ? `<br><br>
                <strong>Coloring</strong> is your own marking — one colour per card,
                shown as a corner flag on the deck list, which can group and sort by it.` : ''}
              </span>
            </span>
          </div>
          <div class="card-detail-chiprow card-detail-tagrow">
            <span id="cardDetailDefaultTagsWrap" class="cd-tag-group">
              <span id="cardDetailDefaultTags" class="cd-tag-group">
                ${_renderCardDetailDefaultTagsInitialHtml(card)}
              </span>
            </span>
            <span id="cardDetailMyTagsWrap" class="cd-tag-group">
              <span id="cardDetailMyTagsChips" class="cd-tag-group">
                ${myTagsChipsHtml}
              </span>
            </span>
            <span id="cardDetailEditTagsWrap" class="cd-tag-edit">${_htmlCardDetailEditTagsBtn(ctx)}</span>
          </div>
          <div id="cardDetailColorRow" class="card-detail-colorrow">${_htmlCardDetailColorRow(ctx)}</div>
        </div>
        <!-- Tag-to-deck became the Pin button in the left-hand utility row. -->
        <div id="cardDetailTagToDeckWrap" style="display:none"></div>
        <details id="cardDetailAdvanced" class="card-detail-disclosure" ontoggle="_onInspectorAdvancedToggle(this)">
          <summary>Advanced</summary>
          <div id="cardDetailPurchasePriceWrap" class="card-detail-cmc-row" style="flex-wrap:wrap;gap:6px">
            <span class="card-detail-row-label">PURCHASE PRICE (AVG)
              <span class="deck-cut-help tooltip-wrap card-detail-tag-help" tabindex="0" aria-label="About purchase price">
                <span class="deck-cut-help-icon" aria-hidden="true">i</span>
                <span class="tooltip deck-cut-help-tooltip">
                  <span id="cardDetailPurchasePriceHint">${_purchaseManual ? 'Manual average' : 'Leave blank to use the market price when the card was added.'}</span>
                  <span id="cardDetailPurchasePriceImplied" class="card-detail-row-hint" style="display:block;margin-top:4px"></span>
                </span>
              </span>
            </span>
            <input type="number" id="cardDetailPurchasePriceInput" class="card-detail-num-input${_purchaseManual ? ' is-custom' : ''}"
              min="0" step="0.01" inputmode="decimal"
              value="${_storedPurchase != null ? _storedPurchase.toFixed(2) : ''}"
              placeholder="Market at add"
              ${isOwned ? '' : 'disabled'}
              onchange="setCardPurchasePriceFromDetail(this.value)">
            ${isOwned ? `<button type="button" class="btn btn-sm btn-outline" onclick="setCardPurchasePriceFromDetail('')" title="Clear to use market when first added">Clear</button>` : ''}
          </div>
          <div id="cardDetailPriceChartWrap" class="cd-price-chart" data-sid="${card.scryfallId || ''}">
            <div class="card-detail-section-label">PRICE HISTORY</div>
            <div id="cardDetailPriceControls" class="cd-price-controls"></div>
            <div class="cd-price-canvas-wrap"><canvas id="cardDetailPriceCanvas"></canvas></div>
            <div id="cardDetailPriceEmpty" class="card-detail-row-hint" style="display:none"></div>
          </div>
          <div id="cardDetailCustomCmcWrap" class="card-detail-cmc-row">
            <span class="card-detail-row-label">MANA VALUE
              <span class="deck-cut-help tooltip-wrap card-detail-tag-help" tabindex="0" aria-label="About mana value">
                <span class="deck-cut-help-icon" aria-hidden="true">i</span>
                <span class="tooltip deck-cut-help-tooltip">
                  Override the mana value used by curve and analytics.
                  <span id="cardDetailCmcScryLabel" style="display:block;margin-top:4px">(Scryfall: ${card.cmc ?? 0})</span>
                </span>
              </span>
            </span>
            <input type="number" id="cardDetailCustomCmcInput" class="card-detail-num-input${_cmcCustom ? ' is-custom' : ''}" min="0" step="0.5"
              value="${card.customCmc != null ? card.customCmc : (card.cmc ?? '')}"
              data-default-cmc="${card.cmc ?? 0}"
              placeholder="${card.cmc ?? 0}"
              oninput="setCardCustomCmc('${actionUidRef}', this.value)">
            <button class="btn btn-sm btn-outline card-detail-cmc-reset"
              style="display:${_cmcCustom ? '' : 'none'}"
              onclick="setCardCustomCmc('${actionUidRef}', '')" title="Reset to Scryfall default (${card.cmc ?? 0})">Reset</button>
          </div>
          <div id="cardDetailCustomPipsWrap" class="card-detail-pips-row">
            <span class="card-detail-row-label">PIPS</span>
            ${['W','U','B','R','G'].map(col => {
              const cur = _curPips[col] || 0;
              const def = _naturalPips[col] || 0;
              return `<label class="card-detail-pip-label" title="${{W:'White',U:'Blue',B:'Black',R:'Red',G:'Green'}[col]} pips">
                <img src="https://svgs.scryfall.io/card-symbols/${col}.svg" class="mana-pip" alt="${col}" style="width:14px;height:14px;box-shadow:none">
                <input type="number" class="card-detail-num-input card-detail-num-input--pip${cur !== def ? ' is-custom' : ''}" min="0" step="1"
                  value="${cur}"
                  data-color="${col}"
                  data-default-pip="${def}"
                  oninput="setCardCustomPip('${actionUidRef}', '${col}', this.value)">
              </label>`;
            }).join('')}
            <button class="btn btn-sm btn-outline card-detail-pips-reset"
              style="display:${_hasCustomPips ? '' : 'none'}"
              onclick="resetCardCustomPips('${actionUidRef}')" title="Reset pips to Scryfall default">Reset</button>
          </div>
        </details>`;
}

// ── Card-detail price-history chart (MTGJSON daily snapshots) ────────────────
// Ported from the price-history feature. Lazy: only fetches when the Advanced
// pane is expanded. Renders with Chart.js (loaded from CDN in index.html).

let _priceChart = null;
let _priceChartState = { sid: null, points: null, finish: null, source: null, range: null };

const _PRICE_SOURCES = [
  { key: 'tcg', label: 'TCGplayer', cur: '$' },
  { key: 'ck', label: 'Card Kingdom', cur: '$' },
  { key: 'ckb', label: 'CK buylist', cur: '$' },
  { key: 'cm', label: 'Cardmarket', cur: '€' },
];
const _PRICE_FINISHES = [{ key: 'normal', label: 'Normal' }, { key: 'foil', label: 'Foil' }, { key: 'etched', label: 'Etched' }];
const _PRICE_COL = {
  normal: { tcg: 'tcg_normal', ck: 'ck_normal', ckb: 'ckb_normal', cm: 'cm_normal' },
  foil: { tcg: 'tcg_foil', ck: 'ck_foil', ckb: 'ckb_foil', cm: 'cm_foil' },
  etched: { tcg: 'tcg_etched', ck: 'ck_etched' },
};
const _priceCol = (finish, source) => _PRICE_COL[finish]?.[source] || null;
const _colHasData = (points, col) => !!col && points.some(p => p[col] != null);

// Chart windows are the SAME set the price badges offer, resolved through the same
// helper (_cardCompareDateForTimeframe) — so "1 month" on the chart and the "+17.8%"
// beside the price always describe the same span. Before this the chart always drew
// the full history against a 30-day badge, which read as the badge being wrong.
const _PRICE_RANGES = [
  { key: 'day', label: '1D' },
  { key: 'week', label: '1W' },
  { key: 'month', label: '1M' },
  { key: 'year', label: '1Y' },
  { key: 'all', label: 'All' },
];

/** The inspector card, but only when it is the printing the chart actually loaded. */
function _priceChartCard(sid) {
  const want = String(sid || _priceChartState.sid || '');
  return (_cardDetailCurrentCard && String(_cardDetailCurrentCard.scryfallId) === want)
    ? _cardDetailCurrentCard
    : null;
}

/**
 * A foil copy has to open on the foil line. The % badge beside the price reads
 * `*_foil` for a foil card, so defaulting to Normal put a falling normal series next
 * to a rising foil delta and the two looked contradictory (HOB #244 Bard, King of
 * Dale: normal -8.7% against foil +17.8% over the very same 30 days).
 */
function _defaultPriceChartFinish(points, card) {
  const has = key => _PRICE_SOURCES.some(s => _colHasData(points, _priceCol(key, s.key)));
  if (card?.foil && has('foil')) return 'foil';
  return _PRICE_FINISHES.find(f => has(f.key))?.key || 'normal';
}

/** Badge timeframes are user prefs; keep whichever is active selectable on the chart. */
function _priceChartRangeOptions(prefs) {
  const tf = prefs?.timeframe;
  const opts = _PRICE_RANGES.slice();
  if (tf === 'since_added' || tf === 'custom') {
    opts.splice(opts.length - 1, 0, {
      key: tf,
      label: tf === 'since_added' ? 'Since added' : (prefs.customDate || 'Custom'),
    });
  }
  return opts;
}

/** Cutoff date for a chart range — null means "no cutoff" (all history). */
function _priceChartCutoff(range, prefs, sid) {
  if (!range || range === 'all') return null;
  if (typeof _cardCompareDateForTimeframe !== 'function') return null;
  const card = _priceChartCard(sid);
  return _cardCompareDateForTimeframe(card || {}, range, prefs?.customDate) || null;
}

/** Plottable points for one column inside one range. Dates are YYYY-MM-DD, so string compare is fine. */
function _pointsInRange(points, col, range, prefs, sid) {
  if (!col) return [];
  const cut = _priceChartCutoff(range, prefs, sid);
  return (points || []).filter(p => p[col] != null && (!cut || p.d >= cut));
}

/**
 * Keep `preferred` when this column actually has two points inside it, else fall back
 * to the full history. Coverage is per-column: on HOB #244 the foil line starts two
 * weeks after the normal one, so a range can be drawable on one finish and not the other.
 */
function _resolvePriceChartRange(preferred, prefs) {
  const { points, finish, source, sid } = _priceChartState;
  const col = _priceCol(finish, source);
  const ok = _priceChartRangeOptions(prefs).some(r =>
    r.key === preferred && (r.key === 'all' || _pointsInRange(points, col, r.key, prefs, sid).length >= 2));
  return ok ? preferred : 'all';
}

function _destroyInspectorPriceChart() {
  if (_priceChart) { try { _priceChart.destroy(); } catch (_) {} _priceChart = null; }
}

// Called from openCardDetail (every open, incl. arrow-nav). Lazy: only fetches
// when the Advanced pane is actually expanded.
function _onInspectorAdvancedToggle(detailsEl) {
  if (detailsEl && detailsEl.open) {
    void _loadInspectorPriceChart();
    void _syncInspectorPurchasePriceImplied();
  }
}

async function _syncInspectorPurchasePriceImplied() {
  const hint = document.getElementById('cardDetailPurchasePriceImplied');
  if (!hint) return;
  const card = _cardDetailCurrentCard;
  const owned = card && collection.find(c => c.uid === card.uid
    || (c.scryfallId === card.scryfallId && !!c.foil === !!card.foil));
  const row = owned || card;
  if (!row) { hint.textContent = ''; return; }
  const stored = typeof getStoredPurchasePrice === 'function' ? getStoredPurchasePrice(row) : null;
  if (stored != null && row.purchasePriceManual) {
    hint.textContent = '';
    return;
  }
  const date = typeof msToUtcDateString === 'function'
    ? msToUtcDateString(row.firstAddedAt || row.addedAt)
    : null;
  let implied = null;
  if (typeof resolveMarketUnitPriceAt === 'function' && date) {
    try { implied = await resolveMarketUnitPriceAt(row, date); } catch (_) {}
  }
  if (implied == null && typeof getMarketUnitPriceUsd === 'function') implied = getMarketUnitPriceUsd(row);
  hint.textContent = implied != null
    ? `Implied from market when first added: $${Number(implied).toFixed(2)}`
    : '';
}

function setCardPurchasePriceFromDetail(raw) {
  const card = _cardDetailCurrentCard;
  if (!card) return;
  const row = collection.find(c => c.uid === card.uid
    || (c.scryfallId === card.scryfallId && !!c.foil === !!card.foil));
  if (!row) {
    showNotif('Add the card to your collection first', true);
    return;
  }
  const s = String(raw ?? '').trim();
  if (!s) {
    row.purchasePrice = null;
    row.purchasePriceManual = false;
  } else {
    const v = parseFloat(s);
    if (!Number.isFinite(v) || v < 0) {
      showNotif('Enter a valid purchase price', true);
      return;
    }
    row.purchasePrice = Math.round(v * 100) / 100;
    row.purchasePriceManual = true;
  }
  save('collection');
  const inp = document.getElementById('cardDetailPurchasePriceInput');
  if (inp) {
    inp.value = row.purchasePrice != null ? Number(row.purchasePrice).toFixed(2) : '';
    inp.classList.toggle('is-custom', !!row.purchasePriceManual);
  }
  const label = document.getElementById('cardDetailPurchasePriceHint');
  if (label) label.textContent = row.purchasePriceManual ? 'Manual average' : 'Leave blank for market when first added';
  void _syncInspectorPurchasePriceImplied();
  showNotif(row.purchasePriceManual ? 'Purchase price saved' : 'Purchase price cleared');
}

async function _syncInspectorPriceChart(scryfallId) {
  const wrap = document.getElementById('cardDetailPriceChartWrap');
  if (!wrap) return;
  const sid = scryfallId || '';
  wrap.dataset.sid = sid;
  if (_priceChartState.sid !== sid) { _destroyInspectorPriceChart(); _priceChartState = { sid: null, points: null, finish: null, source: null, range: null }; }
  const details = document.getElementById('cardDetailAdvanced');
  if (details && details.open) {
    await _loadInspectorPriceChart();
    void _syncInspectorPurchasePriceImplied();
  }
}

async function _loadInspectorPriceChart() {
  const wrap = document.getElementById('cardDetailPriceChartWrap');
  const canvas = document.getElementById('cardDetailPriceCanvas');
  const empty = document.getElementById('cardDetailPriceEmpty');
  const controls = document.getElementById('cardDetailPriceControls');
  if (!wrap || !canvas) return;
  const sid = wrap.dataset.sid || '';
  // The canvas wrapper is a fixed 180px tall, so hiding only the canvas left a
  // big empty gap above the "no history" line — collapse the wrapper too.
  const canvasWrap = canvas.closest('.cd-price-canvas-wrap');
  const showEmpty = msg => {
    if (empty) { empty.style.display = ''; empty.textContent = msg; }
    canvas.style.display = 'none';
    if (canvasWrap) canvasWrap.style.display = 'none';
    if (controls) controls.innerHTML = '';
    _destroyInspectorPriceChart();
  };
  if (!sid) return showEmpty('No price data for this card.');
  if (_priceChartState.sid === sid && _priceChartState.points) { _renderPriceChart(); return; }     // already loaded

  if (controls) controls.innerHTML = '<span class="card-detail-row-hint">Loading price history…</span>';
  if (empty) empty.style.display = 'none';
  let data;
  try { data = await apiFetch('/cards/price-history/' + encodeURIComponent(sid)); }
  catch (e) { return showEmpty('Could not load price history.'); }
  const points = data.points || [];
  if (!points.length) { _priceChartState = { sid, points: [], finish: null, source: null, range: null }; return showEmpty('No price history tracked for this printing yet.'); }

  const finish = _defaultPriceChartFinish(points, _priceChartCard(sid));
  const source = _PRICE_SOURCES.find(s => _colHasData(points, _priceCol(finish, s.key)))?.key || 'tcg';
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { timeframe: 'month', customDate: '' };
  _priceChartState = { sid, points, finish, source, range: 'all' };
  // Open on the badge's own window so the line and the percentage agree on sight.
  _priceChartState.range = _resolvePriceChartRange(prefs.timeframe, prefs);
  canvas.style.display = '';
  if (canvasWrap) canvasWrap.style.display = '';
  if (empty) empty.style.display = 'none';
  _renderPriceChartControls();
  _renderPriceChart();
}

function _renderPriceChartControls() {
  const controls = document.getElementById('cardDetailPriceControls');
  if (!controls) return;
  const { points, finish, source, range, sid } = _priceChartState;
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { timeframe: 'month', customDate: '' };
  const col = _priceCol(finish, source);
  const finishes = _PRICE_FINISHES.filter(f => _PRICE_SOURCES.some(s => _colHasData(points, _priceCol(f.key, s.key))));
  const sources = _PRICE_SOURCES.filter(s => _colHasData(points, _priceCol(finish, s.key)));
  // Only offer a window this column can actually draw — a range holding one point
  // renders an invisible line (pointRadius is 0) and reads as missing data.
  const ranges = _priceChartRangeOptions(prefs).filter(r =>
    r.key === 'all' || _pointsInRange(points, col, r.key, prefs, sid).length >= 2);
  // The custom-date range label is user input out of localStorage — escape it.
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (v => String(v ?? ''));
  const btn = (active, label, on) => `<button type="button" class="cd-price-btn${active ? ' active' : ''}" onclick="${on}">${esc(label)}</button>`;
  const rows = [];
  if (finishes.length > 1) rows.push(`<div class="cd-price-row">${finishes.map(f => btn(f.key === finish, f.label, `_setPriceChartFinish('${f.key}')`)).join('')}</div>`);
  rows.push(`<div class="cd-price-row">${sources.map(s => btn(s.key === source, s.label, `_setPriceChartSource('${s.key}')`)).join('')}</div>`);
  if (ranges.length > 1) rows.push(`<div class="cd-price-row">${ranges.map(r => btn(r.key === range, r.label, `_setPriceChartRange('${r.key}')`)).join('')}</div>`);
  controls.innerHTML = rows.join('');
}

function _setPriceChartFinish(f) {
  _priceChartState.finish = f;
  if (!_colHasData(_priceChartState.points, _priceCol(f, _priceChartState.source))) {
    _priceChartState.source = _PRICE_SOURCES.find(s => _colHasData(_priceChartState.points, _priceCol(f, s.key)))?.key || _priceChartState.source;
  }
  _revalidatePriceChartRange();
  _renderPriceChartControls(); _renderPriceChart();
}
function _setPriceChartSource(s) {
  _priceChartState.source = s;
  _revalidatePriceChartRange();
  _renderPriceChartControls(); _renderPriceChart();
}
function _setPriceChartRange(r) { _priceChartState.range = r; _renderPriceChartControls(); _renderPriceChart(); }

/** Finish/source swaps change which dates exist — keep the window or drop to All. */
function _revalidatePriceChartRange() {
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { timeframe: 'month', customDate: '' };
  _priceChartState.range = _resolvePriceChartRange(_priceChartState.range, prefs);
}

function _renderPriceChart() {
  const canvas = document.getElementById('cardDetailPriceCanvas');
  if (!canvas) return;
  if (typeof Chart === 'undefined') {
    // Chart.js loads on demand now — fetch it and re-render when ready.
    if (typeof ensureChartJs === 'function') {
      ensureChartJs().then(() => _renderPriceChart()).catch(() => {});
    }
    return;
  }
  const { points, finish, source, range, sid } = _priceChartState;
  const col = _priceCol(finish, source);
  const srcMeta = _PRICE_SOURCES.find(s => s.key === source) || { cur: '$' };
  const prefs = typeof getPriceDeltaDisplayPrefs === 'function'
    ? getPriceDeltaDisplayPrefs()
    : { timeframe: 'month', customDate: '' };
  const labels = [], vals = [];
  for (const p of _pointsInRange(points, col, range, prefs, sid)) { labels.push(p.d); vals.push(Number(p[col])); }
  _destroyInspectorPriceChart();
  const css = getComputedStyle(document.documentElement);
  // Line color = the teal gem from the logo (--teal).
  const lineC = (css.getPropertyValue('--teal') || '#3db8a0').trim();
  const gridC = (css.getPropertyValue('--border') || 'rgba(255,255,255,0.08)').trim();
  const tickC = (css.getPropertyValue('--text3') || '#888').trim();
  _priceChart = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: { labels, datasets: [{ data: vals, borderColor: lineC, backgroundColor: 'transparent', borderWidth: 2, pointRadius: 0, pointHoverRadius: 3, tension: 0.25, spanGaps: true }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${srcMeta.cur}${Number(c.parsed.y).toFixed(2)}` } } },
      scales: {
        x: { ticks: { color: tickC, maxTicksLimit: 6, font: { size: 9 } }, grid: { display: false } },
        y: { ticks: { color: tickC, font: { size: 9 }, callback: v => srcMeta.cur + v }, grid: { color: gridC } },
      },
    },
  });
}

function _findActiveDeckSlotByCardKey(activeDeck, cardKey) {
  if (!activeDeck || !cardKey) return null;
  const match = (c) => {
    const deckKey = (typeof getCardInventoryKey === 'function')
      ? getCardInventoryKey(c)
      : (c.uid || (c.scryfallId ? c.scryfallId + (c.foil ? '_f' : '_n') : ''));
    return deckKey === cardKey;
  };
  const inMain = (activeDeck.cards || []).find(match);
  if (inMain) return inMain;
  const mb = typeof _deckMaybeBoard === 'function' ? _deckMaybeBoard(activeDeck) : (activeDeck.maybeboard || []);
  const hitMb = mb.find(match);
  if (hitMb) return hitMb;
  const sb = typeof _deckMatchSideboard === 'function' ? _deckMatchSideboard(activeDeck) : (activeDeck.sideboard || []);
  return sb.find(match) || null;
}

function _isDeckBuilderMainTabActive() {
  return !!document.getElementById('tab-decks')?.classList.contains('active');
}

function _looksLikeScryfallCardId(v) {
  return typeof v === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

async function openCardDetail(uid, navMode, opts) {
  // Capture the underlying page scroll on a fresh open (not while arrow/swiping
  // between cards) so closeCardDetail() can return you to your spot in the list.
  if (!document.getElementById('cardDetailModal')?.classList.contains('open')) {
    _cardDetailReturnScrollY = window.scrollY || window.pageYOffset || 0;
  }
  // Include zone pools — an unowned card that lives only on a maybe board /
  // sideboard / adds-cuts plan is otherwise unresolvable and the inspector
  // silently never opens.
  const deckCards = decks.flatMap(d => [
    ...(d.cards || []), ...(d.maybeboard || []), ...(d.sideboard || []),
    ...(d.adds || []), ...(d.cuts || []),
  ]);
  const pools = [collection, wishlist, deckCards];
  let sourceCard = null;

  if (opts?.prefetchedEntry) {
    sourceCard = { ...opts.prefetchedEntry };
    if (!sourceCard.scryfallId && _looksLikeScryfallCardId(uid)) {
      sourceCard.scryfallId = String(uid);
    }
  } else if (opts?.freshScryfall && _looksLikeScryfallCardId(uid)) {
    try {
      const fresh = await fetchCardById(String(uid));
      if (fresh) {
        sourceCard = cardToEntry(fresh, 1);
        const poolCard = window.Ownership?.resolveFromPools
          ? window.Ownership.resolveFromPools(uid, pools)
          : (
            collection.find(c => c.uid === uid || c.scryfallId === uid) ||
            wishlist.find(c => c.scryfallId === uid || c.uid === uid) ||
            deckCards.find(c => c.uid === uid || c.scryfallId === uid)
          );
        if (poolCard) {
          sourceCard.uid = poolCard.uid || sourceCard.uid;
          sourceCard.qty = poolCard.qty ?? sourceCard.qty;
          sourceCard.foil = !!poolCard.foil;
          if (poolCard.customCmc != null) sourceCard.customCmc = poolCard.customCmc;
          if (poolCard.customPips != null) sourceCard.customPips = { ...poolCard.customPips };
          if (Array.isArray(poolCard.deckTags)) sourceCard.deckTags = poolCard.deckTags.slice();
        }
      }
    } catch (_) {}
  }

  if (!sourceCard) {
    sourceCard = window.Ownership?.resolveFromPools
      ? window.Ownership.resolveFromPools(uid, pools)
      : (
        collection.find(c => c.uid === uid || c.scryfallId === uid) ||
        wishlist.find(c => c.scryfallId === uid || c.uid === uid) ||
        deckCards.find(c => c.uid === uid || c.scryfallId === uid)
      );
  }
  // Fall back to shared collections (read-only view)
  if (!sourceCard && typeof sharedCollections !== 'undefined') {
    for (const sc of sharedCollections) {
      sourceCard = sc.cards.find(c => c.uid === uid || c.scryfallId === uid);
      if (sourceCard) break;
    }
  }
  // Fall back to shared decks (read-only view). These live in `sharedDecks`, NOT in `decks`,
  // so they're absent from `pools` above — without this, clicking an UNOWNED card in someone
  // else's shared deck resolves to nothing and the inspector silently never opens (owned cards
  // still open because they match your own `collection`).
  if (!sourceCard && typeof sharedDecks !== 'undefined') {
    for (const sd of sharedDecks) {
      sourceCard = (sd.cards || []).find(c => c.uid === uid || c.scryfallId === uid);
      if (sourceCard) break;
    }
  }
  if (!sourceCard && _looksLikeScryfallCardId(uid)) {
    try {
      const fresh = await fetchCardById(String(uid));
      if (fresh) sourceCard = cardToEntry(fresh, 1);
    } catch (_) {}
  }
  if (!sourceCard) return;
  if (navMode === 'deck' || navMode === 'collection' || navMode === 'set' || navMode === 'wlsearch') {
    _cardDetailNavMode = navMode;
  }
  const openSession = ++_cardDetailOpenSession;
  const fromArrowNav = !!(opts && opts.fromArrow);
  const ownedCard = window.Ownership?.resolveOwnedCard
    ? window.Ownership.resolveOwnedCard(collection, sourceCard)
    : (
      collection.find(c => c.uid === sourceCard.uid) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId && !!c.foil === !!sourceCard.foil) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId)
    );
  let card = sourceCard;
  if (opts?.prefetchedEntry || opts?.freshScryfall) {
    if (ownedCard) {
      card.uid = ownedCard.uid || card.uid;
      card.qty = ownedCard.qty ?? card.qty;
      card.foil = !!ownedCard.foil;
      if (ownedCard.customCmc != null) card.customCmc = ownedCard.customCmc;
      if (ownedCard.customPips != null) card.customPips = { ...ownedCard.customPips };
      if (Array.isArray(ownedCard.deckTags)) card.deckTags = ownedCard.deckTags.slice();
    }
  } else {
    card = ownedCard || sourceCard;
  }
  if (typeof ensureCardMetadata === 'function') ensureCardMetadata(card);
  else if (typeof ensureCardTypeLine === 'function') ensureCardTypeLine(card);
  const isOwned = !!ownedCard;
  const actionUid = card.uid || sourceCard.uid || (card.scryfallId ? card.scryfallId + (card.foil ? '_f' : '_n') : uid);
  const activeDeck = typeof getActiveDeck === 'function'
    ? getActiveDeck()
    : decks.find(d => d.id === activeDeckId);
  const cardKey = (typeof getCardInventoryKey === 'function')
    ? getCardInventoryKey(card)
    : (card.uid || (card.scryfallId ? card.scryfallId + (card.foil ? '_f' : '_n') : ''));
  const activeDeckCard = _findActiveDeckSlotByCardKey(activeDeck, cardKey);
  const inDeckQty = activeDeckCard?.qty || 0;
  const typeLine = typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(card) : String(card.type || '');
  const isLegendary = /Legendary/i.test(typeLine);
  const isCommanderCandidate = isLegendary && /Creature|Planeswalker/i.test(typeLine);
  const isWishlisted = wishlist.some(w => w.scryfallId === card.scryfallId);
  const needsPriceHydrate = !opts?.skipPriceHydrate && (
    typeof getUnitMarketMaxUsd === 'function'
      ? getUnitMarketMaxUsd(card) <= 0
      : ((card.priceTCG || 0) <= 0 && (card.priceTCGFoil || 0) <= 0)
  );
  const needsHydrate = !!card.scryfallId && (
    !card.oracleText ||
    !Array.isArray(card.cardFaces) ||
    !(typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(card) : card.type) ||
    needsPriceHydrate
  );
  const modal = document.getElementById('cardDetailModal');
  const inspectorAlreadyOpen = !!(modal?.classList.contains('open'));
  const shouldDeferHydrate = !!(needsHydrate && inspectorAlreadyOpen && fromArrowNav);

  if (needsHydrate && !shouldDeferHydrate) {
    try {
      const fresh = await fetchCardById(card.scryfallId);
      if (fresh) {
        const entry = cardToEntry(fresh, card.qty || 1);
        _mergeFetchedCardIntoDetailCard(card, entry);
        if (isOwned) save('collection');
      }
    } catch (_) {}
  }
  if (openSession !== _cardDetailOpenSession) return;

  const modalFaces = Array.isArray(card.cardFaces) ? card.cardFaces : [];
  const artUrl = String(card.imageLarge || card.image || '').trim();
  if (inspectorAlreadyOpen && fromArrowNav && artUrl) {
    await _prefetchDetailArt(artUrl);
    if (openSession !== _cardDetailOpenSession) return;
  }

  _cardDetailCurrentUid = actionUid;
  _cardDetailCurrentCard = card;
  if (typeof _cdTagCloseMenu === 'function') _cdTagCloseMenu();
  const detailCtx = {
    card,
    isOwned,
    ownedCard,
    actionUid,
    uid,
    activeDeck,
    activeDeckCard,
    inDeckQty,
    isCommanderCandidate,
    isWishlisted,
  };
  const leftHtml = _htmlOpenCardDetailLeftColumn(card, detailCtx);
  const rightHtml = _htmlOpenCardDetailRightColumn(detailCtx);
  // Suggested Replacements hidden for now (2026-09-03): they predate the
  // semantic engine — flip this flag to bring them back once semantics-driven.
  const CARD_INSPECTOR_REPLACEMENTS = false;
  const showReplacements = CARD_INSPECTOR_REPLACEMENTS && !!activeDeckCard && _isDeckBuilderMainTabActive();
  const replacementsHtml = showReplacements ? _htmlOpenCardDetailReplacementsBlock() : '';
  const useInPlace = inspectorAlreadyOpen && fromArrowNav && _canCardDetailInspectorInPlace();
  let appliedInPlace = false;
  if (useInPlace && _syncCardDetailInspectorInPlace(card, detailCtx)) {
    appliedInPlace = true;
    _syncCardDetailReplacementsMount(showReplacements, replacementsHtml);
  } else {
    _mountUniversalCardInspector(leftHtml, rightHtml, replacementsHtml, showReplacements);
  }
  modal.classList.add('open');
  if (showReplacements && activeDeckCard && card.scryfallId && typeof _loadCardReplacements === 'function') {
    _loadCardReplacements(card, activeDeckId, 'cardReplacementsContainer', {
      skipSpinner: appliedInPlace,
      deckSlot: activeDeckCard,
    });
  }
  _setupCardDetailFaces({
    name: card.name,
    type: card.type,
    oracleText: card.oracleText || '',
    image: card.imageLarge || card.image || '',
  }, modalFaces);
  void _loadCardDetailDefaultTags(card);
  void _loadCardDetailMyTags(card);
  _updateCardDetailEdgeNav(actionUid);
  if (typeof _syncInspectorPriceChart === 'function') void _syncInspectorPriceChart(card.scryfallId);
  if (needsHydrate && shouldDeferHydrate) {
    void _deferredHydrateCardDetail(card, openSession, actionUid, isOwned);
  }
}

async function _loadCardDetailDefaultTags(card) {
  const el = document.getElementById('cardDetailDefaultTags');
  const modal = document.getElementById('cardDetailModal');
  if (!el || !modal?.classList.contains('open')) return;
  if (!card || (!card.scryfallId && !card.oracleId)) {
    el.innerHTML = '<span style="font-size:0.72rem;color:var(--text3)">—</span>';
    return;
  }
  if (typeof _resolveOracleIdForCard !== 'function' || typeof _roleTagsForCard !== 'function') {
    el.innerHTML = '<span style="font-size:0.72rem;color:var(--text3)">—</span>';
    return;
  }
  try {
    if (typeof loadTagOverrides === 'function') await loadTagOverrides();
    const oid = await _resolveOracleIdForCard(card);
    if (oid && typeof _SCRY_TAG_SCHEMA_VERSION !== 'undefined' && typeof apiPostJson === 'function'
      && typeof _scryTagsByOracleId !== 'undefined' && _scryTagsByOracleId && !_scryTagsByOracleId.has(oid)) {
      try {
        const r = await apiPostJson('/scryfall/tags/batch', { oracleIds: [oid], schemaVersion: _SCRY_TAG_SCHEMA_VERSION });
        const byOid = r?.tagsByOracleId || {};
        if (Object.prototype.hasOwnProperty.call(byOid, oid)) {
          const arr = Array.isArray(byOid[oid]) ? byOid[oid].filter(Boolean) : [];
          _scryTagsByOracleId.set(oid, arr);
        } else {
          _scryTagsByOracleId.set(oid, []);
        }
      } catch (_) {
        _scryTagsByOracleId.set(oid, []);
      }
    }
    const tags = typeof _defaultTagsForCardInspector === 'function'
      ? _defaultTagsForCardInspector(card)
      : _roleTagsForCard(card);
    if (!modal.classList.contains('open') || document.getElementById('cardDetailDefaultTags') !== el) return;
    const promoted = _inspectorPromotedTagKeys(card);
    const shown = (tags || []).filter(t => t && t !== 'Commander' && !promoted.has(String(t).toLowerCase()));
    // Empty state is owned by the merged row, not this half of it.
    el.innerHTML = shown.map(t => _inspectorTagChipHtml(t, { kind: 'default', card })).join('');
    _syncCardDetailTagsEmptyHint();
    if (!shown.length) return;
    if (typeof activeDeckId !== 'undefined' && activeDeckId && typeof getActiveDeck === 'function') {
      const deck = getActiveDeck();
      if (deck && (deck.cards || []).some(c => c === card || c.uid === card.uid || c.scryfallId === card.scryfallId)) {
        if (typeof renderDeckList === 'function') renderDeckList(deck);
        if (typeof renderProbabilityChart === 'function') renderProbabilityChart(deck);
      }
    }
  } catch (_) {
    if (document.getElementById('cardDetailDefaultTags') === el && modal.classList.contains('open')) {
      el.innerHTML = '';
      _syncCardDetailTagsEmptyHint();
    }
  }
}

/**
 * Resolve the card the detail modal is showing across EVERY pool it can open from:
 * my collection, wishlist, decks, and any shared collection I'm viewing. The
 * detail-modal action handlers used to search only [collection, wishlist, decks],
 * so a card belonging to someone else's shared collection never resolved and the
 * "Add to wishlist" / "Add to collection" buttons silently did nothing.
 */
function _resolveDetailCard(uid) {
  const deckCards = decks.flatMap(d => [
    ...(d.cards || []), ...(d.maybeboard || []), ...(d.sideboard || []),
    ...(d.adds || []), ...(d.cuts || []),
  ]);
  const sharedPools = (typeof sharedCollections !== 'undefined' && Array.isArray(sharedCollections))
    ? sharedCollections.map(s => s.cards || [])
    : [];
  const pools = [collection, wishlist, deckCards, ...sharedPools];
  if (window.Ownership?.resolveFromPools) {
    const hit = window.Ownership.resolveFromPools(uid, pools);
    if (hit) return hit;
  } else {
    for (const pool of pools) {
      const hit = (pool || []).find(c => c.uid === uid || c.scryfallId === uid);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Create or bump a collection row and maintain running-average purchasePrice.
 * @param {object|null} existing — existing collection row or null
 * @param {object} template — card fields for a new row (must include uid)
 * @param {number} addQty
 * @param {{ purchasePrice?: number|null, manual?: boolean }} [opts]
 * @returns {object} the collection row
 */
function applyCollectionQtyAdd(existing, template, addQty, opts) {
  const d = Math.max(1, Math.trunc(Number(addQty) || 1));
  const o = opts || {};
  let unitPrice = o.purchasePrice;
  const manual = !!o.manual && unitPrice != null && Number.isFinite(Number(unitPrice)) && Number(unitPrice) >= 0;
  if (!manual) unitPrice = null;

  if (existing) {
    const p = manual ? Number(unitPrice) : (typeof getMarketUnitPriceUsd === 'function' ? getMarketUnitPriceUsd(existing) : null);
    if (typeof blendPurchasePrice === 'function') {
      blendPurchasePrice(existing, d, p, { manual });
    }
    existing.qty = Math.max(0, Number(existing.qty) || 0) + d;
    existing.addedAt = Date.now();
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', existing, d);
    return existing;
  }

  const now = Date.now();
  const newCard = {
    ...template,
    qty: d,
    addedAt: now,
    firstAddedAt: template?.firstAddedAt || now,
  };
  if (!newCard.uid && newCard.scryfallId) {
    newCard.uid = newCard.scryfallId + (newCard.foil ? '_f' : '_n');
  }
  if (typeof initPurchasePriceOnCreate === 'function') {
    initPurchasePriceOnCreate(newCard, manual ? Number(unitPrice) : null, manual);
  }
  collection.push(newCard);
  if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', newCard, d);
  return newCard;
}

function addCardToCollectionFromDetail(uid) {
  const sourceCard = _resolveDetailCard(uid);
  if (!sourceCard) return;
  const targetUid = sourceCard.uid || (sourceCard.scryfallId + (sourceCard.foil ? '_f' : '_n'));
  const existing = collection.find(c => c.uid === targetUid);
  const opt = typeof readPurchasePriceOptIn === 'function' ? readPurchasePriceOptIn('cdPurchase') : { price: null, manual: false };
  if (existing) {
    applyCollectionQtyAdd(existing, existing, 1, { purchasePrice: opt.price, manual: opt.manual });
  } else {
    const now = Date.now();
    applyCollectionQtyAdd(null, {
      ...sourceCard,
      uid: targetUid,
      qty: 1,
      starred: false,
      addedAt: now,
      firstAddedAt: now,
    }, 1, { purchasePrice: opt.price, manual: opt.manual });
  }
  save('collection');
  renderCollection();
  updateStats();
  openCardDetail(targetUid);
  showNotif('Added to collection');
  _refreshDeckListIfActive();
}

function addToWishlistAnyFromDetail(uid) {
  const sourceCard = _resolveDetailCard(uid);
  if (!sourceCard || !sourceCard.scryfallId) return;
  if (wishlist.find(c => c.scryfallId === sourceCard.scryfallId)) {
    showNotif('Already in wishlist');
    return;
  }
  // Copying a card out of someone else's collection — drop their per-owner fields
  // so my wishlist entry is clean (no foreign qty/tags/star), and key it to me.
  const { qty, starred, deckTags, customTags, roleTags, uid: _ownerUid, addedAt: _ownerAddedAt, ...cardData } = sourceCard;
  wishlist.push({
    ...cardData,
    uid: sourceCard.scryfallId + (sourceCard.foil ? '_f' : '_n'),
    priority: 'med',
    addedAt: Date.now()
  });
  save('wishlist');
  renderWishlist();
  showNotif('Added to wishlist');
}

function toggleWishlistFromDetail(uid) {
  const sourceCard = _resolveDetailCard(uid);
  if (!sourceCard || !sourceCard.scryfallId) return;
  const idx = wishlist.findIndex(c => c.scryfallId === sourceCard.scryfallId);
  if (idx >= 0) {
    // Delete the row as well as dropping it locally. PUT /api/wishlist only
    // replaces rows whose source is 'manual', so on a server-derived entry the
    // save alone cleared the screen and nothing else. Same path the wishlist
    // tab's - button takes.
    const removedUid = (typeof _wishlistUid === 'function')
      ? _wishlistUid(wishlist[idx])
      : wishlist[idx]?.uid;
    wishlist.splice(idx, 1);
    save('wishlist');
    if (typeof _deleteWishlistRowRemote === 'function') _deleteWishlistRowRemote(removedUid);
    renderWishlist();
    openCardDetail(uid);
    showNotif('Removed from wishlist');
    return;
  }
  addToWishlistAnyFromDetail(uid);
  openCardDetail(uid);
}

function closeCardDetail() {
  // The set browser repaints its grid on close (quantities may have changed, and
  // the showing-detail flag has to clear), but it must not short-circuit the rest
  // of this function — returning early here left the modal open over the grid.
  if (typeof returnToSetBrowseFromDetail === 'function') returnToSetBrowseFromDetail();
  if (typeof _cdTagCloseMenu === 'function') _cdTagCloseMenu();
  // The pin menu hangs off <body>, not off the modal, so closing the inspector
  // does not take it with it — it would be left floating over the page.
  _closeCardDetailPinMenu();
  document.getElementById('cardDetailModal').classList.remove('open');
  if (typeof _destroyInspectorPriceChart === 'function') _destroyInspectorPriceChart();
  _cardDetailOpenSession++;
  _cardDetailCurrentUid = null;
  _cardDetailCurrentCard = null;
  _cardDetailNavMode = 'collection';
  _updateCardDetailEdgeNav(null);
  if (typeof _hideCardHoverPreview === 'function') _hideCardHoverPreview();
  // Restore the list scroll position the inspector was opened from.
  const restoreY = _cardDetailReturnScrollY;
  _cardDetailReturnScrollY = null;
  if (restoreY != null) requestAnimationFrame(() => window.scrollTo(0, restoreY));
}

document.addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const modal = document.getElementById('cardDetailModal');
  if (!modal?.classList.contains('open')) return;
  const tag = String(e.target?.tagName || '').toLowerCase();
  const isTypingTarget = tag === 'input' || tag === 'textarea' || tag === 'select' || !!e.target?.isContentEditable;
  if (isTypingTarget) return;
  e.preventDefault();
  navigateCardDetailCollection(e.key === 'ArrowRight' ? 'next' : 'prev');
});

// Touch: swipe the card inspector left/right to move between cards (phones).
(function _initCardDetailSwipeNav() {
  const modal = document.getElementById('cardDetailModal');
  if (!modal) return;
  let sx = 0, sy = 0, st = 0, tracking = false;

  // Don't hijack swipes that start inside a horizontally-scrollable area.
  function _startsInHScroll(el) {
    let n = el;
    while (n && n !== modal) {
      if (n.scrollWidth > n.clientWidth + 4) {
        const ov = getComputedStyle(n).overflowX;
        if (ov === 'auto' || ov === 'scroll') return true;
      }
      n = n.parentElement;
    }
    return false;
  }

  modal.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !modal.classList.contains('open') || _startsInHScroll(e.target)) {
      tracking = false;
      return;
    }
    const t = e.touches[0];
    sx = t.clientX; sy = t.clientY; st = Date.now(); tracking = true;
  }, { passive: true });

  modal.addEventListener('touchend', e => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - sx;
    const dy = t.clientY - sy;
    if (Math.abs(dx) < 60) return;                 // not far enough
    if (Math.abs(dx) < Math.abs(dy) * 1.6) return; // too vertical (a scroll)
    if (Date.now() - st > 700) return;             // too slow to be a flick
    navigateCardDetailCollection(dx < 0 ? 'next' : 'prev');
  }, { passive: true });
})();

function _resolveActiveDeckCardForOpenDetail(uid) {
  const deckCards = decks.flatMap(d => d.cards || []);
  const sourceCard = window.Ownership?.resolveFromPools
    ? window.Ownership.resolveFromPools(uid, [collection, wishlist, deckCards])
    : (
      collection.find(c => c.uid === uid || c.scryfallId === uid) ||
      wishlist.find(c => c.scryfallId === uid || c.uid === uid) ||
      deckCards.find(c => c.uid === uid || c.scryfallId === uid)
    );
  if (!sourceCard) return null;
  const ownedCard = window.Ownership?.resolveOwnedCard
    ? window.Ownership.resolveOwnedCard(collection, sourceCard)
    : (
      collection.find(c => c.uid === sourceCard.uid) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId && !!c.foil === !!sourceCard.foil) ||
      collection.find(c => c.scryfallId === sourceCard.scryfallId)
    );
  const card = ownedCard || sourceCard;
  const activeDeck = typeof getActiveDeck === 'function'
    ? getActiveDeck()
    : decks.find(d => d.id === activeDeckId);
  const cardKey = (typeof getCardInventoryKey === 'function')
    ? getCardInventoryKey(card)
    : (card.uid || (card.scryfallId ? card.scryfallId + (card.foil ? '_f' : '_n') : ''));
  const activeDeckCard = _findActiveDeckSlotByCardKey(activeDeck, cardKey);
  return { activeDeckCard };
}

/** Edit Tags now lives with the tags rather than with the deck actions. */
function _htmlCardDetailEditTagsBtn(ctx) {
  if (_cardDetailIsSharedCollection() || _cardDetailDeckIsReadOnly()) return '';
  const ref = String(ctx?.actionUid || '').replace(/'/g, "\\'");
  return `<button class="btn btn-outline btn-sm" onclick="openGlobalTagPickerForCard('${ref}')">Edit Tags</button>`;
}

/**
 * The colouring row: the card's colour, or the control that gives it one.
 *
 * Colouring is a deck-building marking — it flags a card on the deck list, and
 * that list groups and sorts by it — so the control lives where it has an
 * effect: a deck open in the builder, for someone who may change that deck.
 * Opened from the collection, the wishlist, a set or a trade, the row is
 * withheld entirely rather than offering a marking with nowhere to show.
 *
 * One colour per card, so this is a single chip rather than a list — picking
 * again replaces it.
 */
function _htmlCardDetailColorRow(ctx) {
  if (_cardDetailIsSharedCollection()) return '';
  if (!_cardDetailInDeckBuilder()) return '';
  if (typeof cardColorHex !== 'function') return '';
  const ref = String(ctx?.actionUid || ctx?.uid || '').replace(/'/g, "\\'");
  const hex = cardColorHex(ctx?.card);
  // Someone else's deck: its colours show, and stay as they are.
  if (_cardDetailDeckIsReadOnly()) {
    if (!hex) return '';
    const roLabel = typeof _cardColorGroupLabel === 'function' ? _cardColorGroupLabel(hex) : hex;
    return `<span class="cd-color-static"><span class="cd-color-dot" style="--cf:${hex}" aria-hidden="true"></span>${escapeHtml(roLabel)}</span>`;
  }
  if (!hex) {
    return `<button type="button" class="btn btn-outline btn-sm cd-color-add" onclick="openCardColorPicker('${ref}', this)">
        <span class="cd-color-dot cd-color-dot--empty" aria-hidden="true"></span>+ Add color</button>`;
  }
  const label = typeof _cardColorGroupLabel === 'function' ? _cardColorGroupLabel(hex) : hex;
  return `<button type="button" class="btn btn-outline btn-sm cd-color-add" onclick="openCardColorPicker('${ref}', this)" title="Change this card's colour">
      <span class="cd-color-dot" style="--cf:${hex}" aria-hidden="true"></span>${escapeHtml(label)}</button>
    <button type="button" class="btn btn-outline btn-sm cd-color-clear" onclick="clearCardColor('${ref}')" title="Remove this card's colour" aria-label="Remove colour">✕</button>`;
}

function _cardForColoring(uid) {
  if (typeof _findCardForTagPicker === 'function') {
    const c = _findCardForTagPicker(uid);
    if (c) return c;
  }
  return (collection || []).find(c => c.uid === uid || c.scryfallId === uid) || null;
}

function _syncCardDetailColorRow(ctx) {
  const el = document.getElementById('cardDetailColorRow');
  if (!el) return;
  // Called both from the in-place sync (which has a context) and from a colour
  // change (which only knows the open card).
  const useCtx = ctx || (() => {
    const uid = _cardDetailCurrentUid;
    const card = uid ? _cardForColoring(uid) : null;
    return card ? { card, uid, actionUid: uid } : null;
  })();
  if (useCtx) el.innerHTML = _htmlCardDetailColorRow(useCtx);
}

/** Repaint whatever is showing these cards, so the corner flag follows at once. */
function _afterCardColorChange() {
  _syncCardDetailColorRow();
  if (typeof renderActiveDeck === 'function' && typeof getActiveDeck === 'function' && getActiveDeck()) {
    renderActiveDeck();
  }
}

function openCardColorPicker(uid, btn) {
  const card = _cardForColoring(uid);
  if (!card) { showNotif('Could not find that card', true); return; }
  if (typeof pgOpenColorPicker !== 'function') return;
  const current = (typeof cardColorHex === 'function' && cardColorHex(card))
    || (typeof CARD_COLOR_PRESETS !== 'undefined' ? CARD_COLOR_PRESETS[0].hex : '#5aa9f0');
  const presets = [
    ...(typeof CARD_COLOR_PRESETS !== 'undefined' ? CARD_COLOR_PRESETS.map(p => p.hex) : []),
    ...(typeof cardColorRecents === 'function' ? cardColorRecents() : []),
  ];
  const dot = btn?.querySelector('.cd-color-dot');
  pgOpenColorPicker(null, null, btn, {
    current,
    presets: [...new Set(presets)],
    align: 'right',
    onPreview: hex => { if (dot) { dot.style.setProperty('--cf', hex); dot.classList.remove('cd-color-dot--empty'); } },
    onCommit: hex => { if (typeof setCardColorHex === 'function') setCardColorHex(card, hex); },
    onClose: () => _afterCardColorChange(),
  });
}

function clearCardColor(uid) {
  const card = _cardForColoring(uid);
  if (!card || typeof setCardColorHex !== 'function') return;
  setCardColorHex(card, null);
  _afterCardColorChange();
}

function openGlobalTagPickerForCard(uid) {
  if (typeof openDeckCardTagPicker === 'function') openDeckCardTagPicker(null, uid);
}

function patchOpenCardDetailMyTags() {
  const modal = document.getElementById('cardDetailModal');
  const chipsEl = document.getElementById('cardDetailMyTagsChips');
  if (!modal?.classList.contains('open') || !chipsEl || !_cardDetailCurrentUid) return;
  const card = typeof _findCardForTagPicker === 'function'
    ? _findCardForTagPicker(_cardDetailCurrentUid)
    : (collection || []).find(c => c.uid === _cardDetailCurrentUid || c.scryfallId === _cardDetailCurrentUid);
  const myTags = card && typeof _getGlobalCustomTagsForCard === 'function'
    ? _getGlobalCustomTagsForCard(card)
    : [];
  // Default/role tags with a primary/secondary tier (manual or auto) also belong here.
  const tieredDefaults = card && typeof _tieredDefaultTagsForCard === 'function'
    ? _tieredDefaultTagsForCard(card)
    : [];
  let globalTags = [...new Set([...myTags, ...tieredDefaults])];
  if (typeof _sortUserTagsForDisplay === 'function') globalTags = _sortUserTagsForDisplay(globalTags, card);
  const tieredSet = new Set(tieredDefaults.map(t => String(t || '').toLowerCase()));
  const mySet = new Set(myTags.map(t => String(t || '').toLowerCase()));
  const chipsHtml = globalTags.length
    ? globalTags.map(t => {
      const key = String(t || '').toLowerCase();
      const kind = (tieredSet.has(key) || (typeof _isProtectedDeckTag === 'function' && _isProtectedDeckTag(t) && !mySet.has(key)))
        ? 'default' : 'my';
      return _inspectorTagChipHtml(t, { kind, card });
    }).join('')
    : '';
  // Edit Tags lives in the primary actions row now, not inline with the chips.
  chipsEl.innerHTML = chipsHtml;
  // Repaint the default half too: a tag promoted to primary/secondary moves
  // between the halves, so both must agree or it would render twice.
  const defaultsEl = document.getElementById('cardDetailDefaultTags');
  if (defaultsEl && card) defaultsEl.innerHTML = _renderCardDetailDefaultTagsInitialHtml(card);
  _syncCardDetailTagsEmptyHint();
}

/** One "No tags yet" hint for the merged tag row — only when it is truly empty. */
function _syncCardDetailTagsEmptyHint() {
  const row = document.querySelector('#cardDetailModal .card-detail-tagrow');
  if (!row) return;
  const hasTags = !!row.querySelector('.tag');
  let hint = row.querySelector('.cd-tags-empty');
  if (hasTags) { hint?.remove(); return; }
  if (!hint) {
    hint = document.createElement('span');
    hint.className = 'cd-tags-empty';
    row.appendChild(hint);
  }
  hint.textContent = 'No tags yet';
}

async function _loadCardDetailMyTags(card) {
  const modal = document.getElementById('cardDetailModal');
  if (!modal?.classList.contains('open') || !card) return;
  if (typeof loadTagOverrides === 'function') await loadTagOverrides();
  if (typeof _resolveOracleIdForCard === 'function') {
    const oid = await _resolveOracleIdForCard(card);
    if (oid) {
      const norm = typeof _normalizeTagOracleId === 'function' ? _normalizeTagOracleId(oid) : String(oid).toLowerCase();
      card.oracleId = norm;
      const sid = String(card.scryfallId || '').trim().toLowerCase();
      if (sid && typeof _scryOracleByPrintId !== 'undefined') _scryOracleByPrintId.set(sid, norm);
    }
  }
  if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
}

// ── Inspector tag chip interactions (click cycle + long-press / right-click menu) ──
let _cdTagLp = null; // { timer, el, tag, kind, x, y }
let _cdTagSuppressClick = false;
let _cdTagCtxOutside = null;

function _cdTagResolveCard() {
  if (_cardDetailCurrentCard) return _cardDetailCurrentCard;
  if (!_cardDetailCurrentUid) return null;
  if (typeof _findCardForTagPicker === 'function') return _findCardForTagPicker(_cardDetailCurrentUid);
  return (collection || []).find(c => c.uid === _cardDetailCurrentUid || c.scryfallId === _cardDetailCurrentUid) || null;
}

function _cdTagCloseMenu() {
  document.getElementById('cdTagCtxMenu')?.remove();
  if (_cdTagCtxOutside) {
    document.removeEventListener('pointerdown', _cdTagCtxOutside, true);
    _cdTagCtxOutside = null;
  }
}

function _cdTagCancelLongPress() {
  if (_cdTagLp?.timer) clearTimeout(_cdTagLp.timer);
  _cdTagLp = null;
}

async function _cdTagRunAction(tag, kind, action) {
  _cdTagCloseMenu();
  const card = _cdTagResolveCard();
  if (!card || typeof applyInspectorCardTagAction !== 'function') return;
  try {
    await applyInspectorCardTagAction(card, tag, action, { kind });
  } catch (e) {
    showNotif(e?.message || 'Could not update tag', true);
  }
}

function _cdTagShowMenu(clientX, clientY, tag, kind) {
  _cdTagCloseMenu();
  const menu = document.createElement('div');
  menu.id = 'cdTagCtxMenu';
  menu.className = 'cd-tag-ctx-menu';
  menu.setAttribute('role', 'menu');
  const escTag = escapeHtml(tag);
  const items = [
    { action: 'primary', label: 'Primary' },
    { action: 'secondary', label: 'Secondary' },
    { action: 'default', label: 'Default' },
  ];
  let html = items.map(it =>
    `<button type="button" class="cd-tag-ctx-item" data-cd-tag-action="${it.action}" role="menuitem">${it.label}</button>`
  ).join('');
  html += '<div class="cd-tag-ctx-sep"></div>';
  if (kind === 'my') {
    html += `<button type="button" class="cd-tag-ctx-item cd-tag-ctx-item--danger" data-cd-tag-action="removeEntirely" role="menuitem">Remove entirely</button>`;
  } else {
    html += `
      <div class="cd-tag-ctx-remove-wrap">
        <button type="button" class="cd-tag-ctx-item cd-tag-ctx-remove-toggle" aria-expanded="false">Remove</button>
        <div class="cd-tag-ctx-submenu" hidden>
          <button type="button" class="cd-tag-ctx-item" data-cd-tag-action="default" role="menuitem">Remove manual override</button>
          <button type="button" class="cd-tag-ctx-item cd-tag-ctx-item--danger" data-cd-tag-action="removeEntirely" role="menuitem">Remove entirely</button>
        </div>
      </div>`;
  }
  menu.innerHTML = `<div class="cd-tag-ctx-header">${escTag}</div>${html}`;
  document.body.appendChild(menu);

  const pad = 8;
  const rect = menu.getBoundingClientRect();
  let left = clientX;
  let top = clientY;
  if (left + rect.width > window.innerWidth - pad) left = window.innerWidth - rect.width - pad;
  if (top + rect.height > window.innerHeight - pad) top = window.innerHeight - rect.height - pad;
  if (left < pad) left = pad;
  if (top < pad) top = pad;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  menu.addEventListener('click', e => {
    const toggle = e.target.closest('.cd-tag-ctx-remove-toggle');
    if (toggle && menu.contains(toggle)) {
      e.preventDefault();
      e.stopPropagation();
      const sub = menu.querySelector('.cd-tag-ctx-submenu');
      if (sub) {
        const open = sub.hasAttribute('hidden');
        if (open) sub.removeAttribute('hidden');
        else sub.setAttribute('hidden', '');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      return;
    }
    const btn = e.target.closest('[data-cd-tag-action]');
    if (!btn || !menu.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    void _cdTagRunAction(tag, kind, btn.getAttribute('data-cd-tag-action'));
  });

  _cdTagCtxOutside = ev => {
    if (menu.contains(ev.target)) return;
    _cdTagCloseMenu();
  };
  // Defer so the opening pointer event doesn't immediately close the menu.
  setTimeout(() => {
    if (_cdTagCtxOutside) document.addEventListener('pointerdown', _cdTagCtxOutside, true);
  }, 0);
}

function _bindCardDetailTagChipInteractions() {
  const modal = document.getElementById('cardDetailModal');
  if (!modal || modal.dataset.tagChipsBound === '1') return;
  modal.dataset.tagChipsBound = '1';

  const chipFromEvent = e => {
    const el = e.target.closest?.('.cd-tag-chip--interactive');
    if (!el || !modal.contains(el)) return null;
    const tag = el.getAttribute('data-cd-tag');
    if (!tag) return null;
    const kind = el.getAttribute('data-cd-tag-kind') === 'my' ? 'my' : 'default';
    return { el, tag, kind };
  };

  modal.addEventListener('click', e => {
    if (_cdTagSuppressClick) {
      _cdTagSuppressClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const hit = chipFromEvent(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    void _cdTagRunAction(hit.tag, hit.kind, 'cycle');
  });

  modal.addEventListener('contextmenu', e => {
    const hit = chipFromEvent(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    _cdTagCancelLongPress();
    _cdTagShowMenu(e.clientX, e.clientY, hit.tag, hit.kind);
  });

  modal.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hit = chipFromEvent(e);
    if (!hit) return;
    _cdTagCancelLongPress();
    const x = e.clientX;
    const y = e.clientY;
    _cdTagLp = {
      el: hit.el,
      tag: hit.tag,
      kind: hit.kind,
      x,
      y,
      timer: setTimeout(() => {
        const lp = _cdTagLp;
        _cdTagLp = null;
        if (!lp) return;
        _cdTagSuppressClick = true;
        _cdTagShowMenu(lp.x, lp.y, lp.tag, lp.kind);
      }, 480),
    };
  });

  const endLp = e => {
    if (!_cdTagLp) return;
    if (e.type === 'pointermove') {
      const dx = e.clientX - _cdTagLp.x;
      const dy = e.clientY - _cdTagLp.y;
      if (dx * dx + dy * dy > 100) _cdTagCancelLongPress();
      return;
    }
    _cdTagCancelLongPress();
  };
  modal.addEventListener('pointermove', endLp);
  modal.addEventListener('pointerup', endLp);
  modal.addEventListener('pointercancel', endLp);
  modal.addEventListener('lostpointercapture', endLp);

  modal.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const hit = chipFromEvent(e);
    if (!hit) return;
    e.preventDefault();
    void _cdTagRunAction(hit.tag, hit.kind, 'cycle');
  });
}

// Bind once DOM is ready (script may load after the modal markup).
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _bindCardDetailTagChipInteractions);
} else {
  _bindCardDetailTagChipInteractions();
}

function refreshOpenCardDetail() {
  const modal = document.getElementById('cardDetailModal');
  if (!modal || !modal.classList.contains('open') || !_cardDetailCurrentUid) return;
  openCardDetail(_cardDetailCurrentUid);
}

// ── Collection History ────────────────────────────────────────────────────────

function recordCollectionEvent(type, card, delta) {
  const event = {
    ts: Date.now(),
    type,
    uid: card.uid || '',
    scryfallId: card.scryfallId || '',
    name: card.name || '',
    set: card.set || '',
    setName: card.setName || '',
    foil: !!card.foil,
    delta: Math.abs(delta || 1),
    image: card.image || null,
    // Server-side dedup key. Deduping on (ts, type, uid) silently swallowed the
    // second of two same-millisecond events for one printing (CSV rows of the
    // same card import back-to-back) — an id makes each event distinct while
    // still letting a retried POST of the SAME event land only once.
    clientId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
  };
  collectionHistory.unshift(event);
  if (collectionHistory.length > 500) collectionHistory.length = 500;
  apiPostJson('/history', event).catch(() => {});
  if (_historyVisible) renderCollectionHistory();
}

let _historyVisible = false;
let _sharedCollHistory = null; // cached history for the currently-viewed shared collection

async function toggleCollectionHistory() {
  _historyVisible = !_historyVisible;
  document.getElementById('tab-collection')?.classList.toggle('history-active', _historyVisible);
  document.getElementById('historyBtn')?.classList.toggle('active', _historyVisible);
  if (_historyVisible) {
    if (_viewingSharedCollOwnerId) {
      _sharedCollHistory = null;
      renderCollectionHistory();
      await _fetchSharedCollHistory(_viewingSharedCollOwnerId);
      return;
    }
    renderCollectionHistory();
  }
}

/** Load one owner's history; ignore the result if the view moved on meanwhile. */
async function _fetchSharedCollHistory(ownerId) {
  let rows;
  try {
    rows = await apiFetch(`/collection/shared/${ownerId}/history`);
  } catch (_) {
    rows = [];
  }
  if (_viewingSharedCollOwnerId !== ownerId) return;
  _sharedCollHistory = rows;
  if (_historyVisible) renderCollectionHistory();
}

function _collectionHistoryPackEv(ev) {
  return btoa(JSON.stringify({
    u: ev.uid || '',
    s: ev.scryfallId || '',
    f: !!ev.foil,
    n: Math.max(1, Math.abs(Number(ev.delta)) || 1),
    // Undo needs to know which way the change went. The row actions this packing
    // was written for did not, so it was dropped — an undo without it silently
    // took the restore branch for every row and added copies where it should
    // have taken them away.
    t: ev.type || '',
    // Row identity: same card, same action, different moment must pack
    // differently, or marking one row as undone marks its twins too.
    d: Number(ev.ts) || 0,
  }));
}

function _collectionHistoryUnpackEv(packed) {
  const o = JSON.parse(atob(packed));
  return {
    uid: o.u || '',
    scryfallId: o.s || '',
    foil: !!o.f,
    delta: o.n != null ? Math.max(1, Math.abs(Number(o.n)) || 1) : 1,
    type: o.t || '',
    ts: Number(o.d) || 0,
  };
}

/**
 * Match a history row to the current collection (uid may be stale after foil
 * changes). Undo passes exactFoil: restoring a FOIL removal must not bump the
 * nonfoil row just because it is the only printing left — no live match sends
 * undo down the refetch branch, which rebuilds the right printing.
 */
function _historyResolveLiveCollectionCard(ev, opts) {
  if (ev.uid) {
    const byUid = collection.find(c => c.uid === ev.uid);
    if (byUid) return byUid;
  }
  let sid = ev.scryfallId;
  if (!sid && ev.uid) {
    const m = String(ev.uid).match(/^(.+)_(f|n)$/);
    if (m) sid = m[1];
  }
  if (!sid) return null;
  const wantFoil = !!ev.foil;
  const exact = collection.find(c => c.scryfallId === sid && !!c.foil === wantFoil);
  if (exact || (opts && opts.exactFoil)) return exact || null;
  return collection.find(c => c.scryfallId === sid) || null;
}

/** Move up to `qtyToMove` copies to the other foil printing; leaves the rest on the source row. */
function applyCollectionFoilChangePartial(uid, targetFoil, qtyToMove) {
  const card = collection.find(c => c.uid === uid);
  if (!card || !card.scryfallId) return null;
  const tf = !!targetFoil;
  if (!!card.foil === tf) return null;

  const have = Math.max(0, Number(card.qty || 1));
  const n = Math.min(Math.max(1, Number(qtyToMove || 1)), have);
  if (n < 1 || have < 1) return null;

  const targetUid = card.scryfallId + (tf ? '_f' : '_n');
  const existing = collection.find(c => c.uid === targetUid);
  const snapshot = { ...card };

  if (have <= n) {
    collection = collection.filter(c => c !== card);
  } else {
    card.qty = have - n;
  }

  if (existing) {
    existing.qty = Math.max(0, Number(existing.qty || 0)) + n;
    if (!existing.addedAt && snapshot.addedAt) existing.addedAt = snapshot.addedAt;
  } else {
    collection.push({
      ...snapshot,
      uid: targetUid,
      foil: tf,
      qty: n,
    });
  }

  return targetUid;
}

function historyOpenCardDetailFromRow(packed) {
  let ev;
  try {
    ev = _collectionHistoryUnpackEv(packed);
  } catch (_) {
    return;
  }
  const c = _historyResolveLiveCollectionCard(ev);
  const uid = c ? c.uid : (ev.uid || '');
  if (uid) openCardDetail(uid);
}

function _afterCollectionHistoryUndo(msg) {
  save('collection');
  renderCollection();
  if (typeof updateStats === 'function') updateStats();
  if (_historyVisible) renderCollectionHistory();
  if (msg) showNotif(msg);
  _refreshDeckListIfActive();
}

// Rows undone this session, keyed by their packed identity. A row's undo is
// exact once: clicking it again would keep stripping N more copies each time.
// The compensating event it logged is the thing to undo from then on.
const _histUndoneRowKeys = new Set();

/** Reverse one logged change: an add gives back its copies, a remove restores them. */
async function historyCollectionUndoFromRow(packed) {
  let ev;
  try {
    ev = _collectionHistoryUnpackEv(packed);
  } catch (_) {
    return;
  }
  if (_histUndoneRowKeys.has(packed)) {
    showNotif('Already undone — undo the newer compensating row instead', true);
    return;
  }
  const n = Math.max(1, Number(ev.delta) || 1);
  // exactFoil: this row is about one specific printing. If that printing is
  // gone, restoring onto the other-foil row would corrupt both stacks.
  const live = _historyResolveLiveCollectionCard(ev, { exactFoil: true });

  if (ev.type === 'add') {
    if (!live) { showNotif('Those copies are not in your collection anymore', true); return; }
    const left = Math.max(0, (Number(live.qty) || 1) - n);
    recordCollectionEvent('remove', live, Math.min(n, Number(live.qty) || 1));
    if (left > 0) live.qty = left;
    else collection = collection.filter(c => c.uid !== live.uid);
    _histUndoneRowKeys.add(packed);
    _afterCollectionHistoryUndo(`Undid — removed ${n}×`);
    return;
  }

  // A removal: put the copies back. If the stack still exists this is exact;
  // if the last copies went, the printing has to be fetched again to rebuild a
  // full entry rather than a stub missing everything the collection filters on.
  if (live) {
    live.qty = (Number(live.qty) || 0) + n;
    recordCollectionEvent('add', live, n);
    _histUndoneRowKeys.add(packed);
    _afterCollectionHistoryUndo(`Undid — restored ${n}×`);
    return;
  }
  if (!ev.scryfallId) { showNotif('Cannot restore this entry', true); return; }
  try {
    // fetchCardById goes through our priced endpoint; a raw Scryfall blob here put
    // Scryfall's own number on the restored row instead of the price log's.
    const card = await fetchCardById(ev.scryfallId);
    if (!card) throw new Error('lookup failed');
    addCardToCollection(card, n, !!ev.foil);   // records its own history event
    _histUndoneRowKeys.add(packed);
    if (_historyVisible) renderCollectionHistory();
    showNotif(`Undid — restored ${n}×`);
  } catch (_) {
    showNotif('Could not restore that card', true);
  }
}

function renderCollectionHistory() {
  const panel = document.getElementById('collectionHistoryPanel');
  if (!panel) return;
  const esc = typeof _escapeHistoryHtml === 'function'
    ? _escapeHistoryHtml
    : (s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'));

  const isSharedView = !!_viewingSharedCollOwnerId;
  const history = isSharedView ? _sharedCollHistory : collectionHistory;

  if (isSharedView && history === null) {
    panel.innerHTML = '<div class="history-empty">Loading history…</div>';
    return;
  }
  if (!history || !history.length) {
    panel.innerHTML = '<div class="history-empty">No history yet.</div>';
    return;
  }

  const todayKey = new Date().toDateString();
  const yestKey  = new Date(Date.now() - 86400000).toDateString();
  const days = {};
  for (const ev of history) {
    const key = new Date(ev.ts).toDateString();
    (days[key] = days[key] || []).push(ev);
  }
  panel.innerHTML = Object.entries(days).map(([key, events]) => {
    const label = key === todayKey ? 'Today'
      : key === yestKey ? 'Yesterday'
      : new Date(events[0].ts).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return `<div class="history-day-group">
      <div class="history-day-label">${label}</div>
      ${events.map(ev => {
        const isAdd = ev.type === 'add';
        const d     = new Date(ev.ts);
        const time  = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const meta  = [ev.setName || ev.set, ev.foil ? 'Foil' : ''].filter(Boolean).join(' · ');
        const imgSrc = ev.image ? String(ev.image).replace(/"/g, '&quot;') : '';
        const img   = ev.image
          ? `<img class="history-card-img" src="${imgSrc}" alt="" loading="lazy">`
          : `<div class="history-card-img-placeholder"></div>`;
        const pack = _collectionHistoryPackEv(ev);
        const live = isSharedView ? null : _historyResolveLiveCollectionCard(ev);
        // Undo is the only row action, as on the deck list. It reverses the
        // logged change rather than deleting the line: collection events carry
        // no id, so there is nothing to delete server-side, and a log that hides
        // what was undone is worse than one that shows both.
        const undone = _histUndoneRowKeys.has(pack);
        const undoBtn = isSharedView ? '' :
          `<div class="history-event-quick-actions">`
          + `<button type="button" class="btn btn-outline btn-sm btn-icon history-row-btn history-undo-btn"`
          + (undone
            ? ` disabled title="Already undone" aria-label="Already undone"`
            : ` onclick="event.stopPropagation();historyCollectionUndoFromRow('${pack}')"`
              + ` title="Undo this change" aria-label="Undo this change"`)
          + `>${_HIST_ICON.undo}</button>`
          + `</div>`;
        const missing = !isSharedView && !live ? '<div class="history-not-in-coll">Not in collection</div>' : '';
        return `<div class="history-event history-event--deck${undone ? ' history-event--undone' : ''}" style="cursor:pointer"
          title="View ${esc(ev.name)}"
          onclick="historyOpenCardDetailFromRow('${pack}')">
          ${img}
          <div class="history-event-info">
            <div class="history-event-name">${esc(ev.name)}</div>
            ${meta ? `<div class="history-event-meta">${esc(meta)}</div>` : ''}
            <div class="history-event-time">${time}</div>
            ${missing}
            <div class="history-event-kind ${isAdd ? 'history-add' : 'history-remove'}">${isAdd ? '+' : '−'}${ev.delta}</div>
          </div>
          ${undoBtn}
        </div>`;
      }).join('')}
    </div>`;
  }).join('');
}

// ─────────────────────────────────────────────────────────────────────────────

/** Deck ownership badges use `collection` — keep the active deck list in sync when the collection pool changes. */
function _refreshDeckListIfActive() {
  if (typeof activeDeckId === 'undefined' || !activeDeckId) return;
  if (typeof renderActiveDeck === 'function') renderActiveDeck();
  if (typeof _renderDeckSearchGrid === 'function') _renderDeckSearchGrid();
}

function adjustQty(uid, delta) {
  const card = collection.find(c => c.uid === uid);
  if (!card) return;
  const prevQty = card.qty || 1;
  if (delta > 0) {
    const opt = typeof readPurchasePriceOptIn === 'function' ? readPurchasePriceOptIn('cdPurchase') : { price: null, manual: false };
    applyCollectionQtyAdd(card, card, delta, { purchasePrice: opt.price, manual: opt.manual });
  } else {
    card.qty = Math.max(0, prevQty + delta);
    if (card.qty === 0) {
      recordCollectionEvent('remove', card, prevQty);
      collection = collection.filter(c => c.uid !== uid);
    } else {
      recordCollectionEvent('remove', card, Math.abs(delta));
    }
  }
  save('collection');
  const elNf = document.getElementById('detailQty_nf');
  const elF = document.getElementById('detailQty_f');
  if (elNf || elF) {
    const sid = card.scryfallId;
    if (sid) {
      const nf = _findCollectionRowByPrinting(sid, false);
      const f = _findCollectionRowByPrinting(sid, true);
      if (elNf) elNf.textContent = String(nf ? (nf.qty || 0) : 0);
      if (elF) elF.textContent = String(f ? (f.qty || 0) : 0);
    }
  } else {
    const el = document.getElementById('detailQty');
    if (el) el.textContent = String(card.qty || 0);
  }
  renderCollection();
  _refreshDeckListIfActive();
}

function adjustCollectionPrintingQtyFromDetail(scryfallIdEnc, wantFoil, delta) {
  let sid;
  try {
    sid = decodeURIComponent(String(scryfallIdEnc || ''));
  } catch (_) {
    return;
  }
  if (!sid) return;
  const d = Number(delta);
  if (!d || d !== Math.trunc(d)) return;

  const foil = !!wantFoil;
  const targetUid = sid + (foil ? '_f' : '_n');
  let row = _findCollectionRowByPrinting(sid, foil);

  if (d > 0) {
    const opt = typeof readPurchasePriceOptIn === 'function' ? readPurchasePriceOptIn('cdPurchase') : { price: null, manual: false };
    if (row) {
      applyCollectionQtyAdd(row, row, d, { purchasePrice: opt.price, manual: opt.manual });
    } else {
      // Fall back to the card currently shown in the inspector — covers cards on the
      // maybe board / sideboard or in a shared deck, which _findTemplateCardForPrinting misses.
      let template = _findTemplateCardForPrinting(sid);
      if (!template && _cardDetailCurrentCard && String(_cardDetailCurrentCard.scryfallId) === sid) {
        template = _cardDetailCurrentCard;
      }
      if (!template) {
        showNotif('Could not add — try from search or wishlist first', true);
        return;
      }
      applyCollectionQtyAdd(null, {
        ...template,
        uid: targetUid,
        foil,
        qty: d,
      }, d, { purchasePrice: opt.price, manual: opt.manual });
    }
  } else {
    if (!row) return;
    const cur = Math.max(0, Number(row.qty || 1));
    const remove = Math.min(cur, Math.abs(d));
    if (remove < 1) return;
    if (cur <= remove) {
      recordCollectionEvent('remove', row, cur);
      collection = collection.filter(c => c !== row);
    } else {
      row.qty = cur - remove;
      recordCollectionEvent('remove', row, remove);
    }
  }

  save('collection');
  renderCollection();
  updateStats();
  _refreshDeckListIfActive();

  const modal = document.getElementById('cardDetailModal');
  if (!modal?.classList.contains('open')) return;

  const preferred = _cardDetailCurrentUid
    ? collection.find(c => c.uid === _cardDetailCurrentUid)
    : null;
  const fallback = _findCollectionRowByPrinting(sid, false) || _findCollectionRowByPrinting(sid, true);
  if (preferred) refreshOpenCardDetail();
  else if (fallback) openCardDetail(fallback.uid);
  else closeCardDetail();
}

function removeFromCollection(uid, opts = {}) {
  const card = collection.find(c => c.uid === uid);
  if (card) recordCollectionEvent('remove', card, card.qty || 1);
  collection = collection.filter(c => c.uid !== uid);
  save('collection'); renderCollection();
  if (!opts.skipCloseDetail) closeCardDetail();
  showNotif('Card removed from collection');
  _refreshDeckListIfActive();
}

function toggleStarFilter(btn) {
  showStarredCardsOnly = !showStarredCardsOnly;
  btn.classList.toggle('active', showStarredCardsOnly);
  _syncQuickFilterUI();
  renderCollection();
}

function _escapeAttrSelector(val) {
  const s = String(val || '');
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(s);
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Updates star UI without re-rendering tiles (avoids restarting foil rainbow on other cards). */
function _syncCollectionStarDisplay(uid, starred) {
  const grid = document.getElementById('cardGrid');
  if (grid) {
    const sel = `.collection-card-star[data-card-uid="${_escapeAttrSelector(uid)}"]`;
    grid.querySelectorAll(sel).forEach(btn => {
      btn.classList.toggle('is-starred', starred);
      btn.setAttribute('aria-pressed', starred ? 'true' : 'false');
      btn.setAttribute('aria-label', starred ? 'Unstar card' : 'Star card');
      btn.textContent = starred ? '★' : '☆';
    });
  }
  const detailBtn = document.getElementById('cardDetailStarBtn');
  if (detailBtn && String(detailBtn.getAttribute('data-detail-uid') || '') === String(uid)) {
    detailBtn.classList.toggle('active', starred);
    detailBtn.title = starred ? 'Starred — click to unstar' : 'Star this card';
    detailBtn.querySelector('svg')?.setAttribute('fill', starred ? 'currentColor' : 'none');
  }
}

function toggleCardStar(uid, event) {
  if (event) event.stopPropagation();
  const card = collection.find(c => c.uid === uid);
  if (!card) return;
  const nowStarred = !card.starred;
  card.starred = nowStarred;
  save('collection');
  if (showStarredCardsOnly && !nowStarred) {
    renderCollection();
    const modal = document.getElementById('cardDetailModal');
    if (modal.classList.contains('open')) openCardDetail(uid);
    return;
  }
  _syncCollectionStarDisplay(uid, nowStarred);
  updateStats();
}

function toggleDeckTag(uid, deckId) {
  const card = collection.find(c => c.uid === uid);
  if (!card) return _toggleUnownedDeckPin(uid, deckId);
  if (!card.deckTags) card.deckTags = [];
  const idx = card.deckTags.indexOf(deckId);
  const removing = idx >= 0;
  if (removing) card.deckTags.splice(idx, 1);
  else card.deckTags.push(deckId);
  if (typeof syncDeckSideboardForCollectionTag === 'function') {
    syncDeckSideboardForCollectionTag(deckId, card, !removing);
  }
  // The tag rides the collection row, but the copy it puts on the maybe board is
  // a deck write — both domains have to go up or the two disagree on reload.
  save('collection', 'decks');
  if (typeof activeDeckId !== 'undefined' && activeDeckId === deckId && typeof renderActiveDeck === 'function') {
    renderActiveDeck();
  }
  openCardDetail(uid);
}

/**
 * Pin a card you do not own — off the wishlist, a set, Browse, someone else's
 * deck — to one of your decks' maybe boards.
 *
 * The owned path keeps its tag on the collection row; there is no such row here,
 * so the maybe board holds the whole state — pinned means "that board has it".
 * Wishlist and inventory bookkeeping (priority, source, dismissal, star, tags)
 * is stripped: what lands on the board is a deck slot, not the row it came from.
 */
function _toggleUnownedDeckPin(uid, deckId) {
  const deck = (typeof decks !== 'undefined' ? decks : []).find(d => d.id === deckId);
  const src = _pinSourceCardForRef(uid);
  if (!deck || !src || typeof syncDeckSideboardForCollectionTag !== 'function') return;
  const {
    priority, priorityLocked, source, sourceMeta, dismissed, addedAt, deckTags, qty,
    starred, customTags, customTagTiers, roleTags, _plannedAdd,
    ...slot
  } = src;
  syncDeckSideboardForCollectionTag(deckId, slot, !_deckMaybeBoardHasCard(deck, src));
  save('decks');
  if (typeof activeDeckId !== 'undefined' && activeDeckId === deckId && typeof renderActiveDeck === 'function') {
    renderActiveDeck();
  }
  openCardDetail(uid);
}

function toggleSharedCollectionDeckTag(cardUid, scryfallId, foil, deckId) {
  const deck = (typeof sharedDecks !== 'undefined' ? sharedDecks : []).find(d => d.id === deckId);
  if (!deck) return;
  if (!deck.maybeboard) deck.maybeboard = [];
  const pool = deck.maybeboard;
  const slotIdx = pool.findIndex(c => c.scryfallId === scryfallId && !!c.foil === !!foil);
  if (slotIdx >= 0) {
    const row = pool[slotIdx];
    if ((row.qty || 1) > 1) row.qty -= 1;
    else pool.splice(slotIdx, 1);
  } else {
    let card = null;
    if (typeof sharedCollections !== 'undefined') {
      for (const sc of sharedCollections) {
        card = sc.cards.find(c => c.uid === cardUid || (c.scryfallId === scryfallId && !!c.foil === !!foil));
        if (card) break;
      }
    }
    const entry = card
      ? { ...card, qty: 1 }
      : { scryfallId, foil: !!foil, qty: 1, uid: scryfallId + (foil ? '_f' : '_n') };
    pool.push(entry);
  }
  if (typeof scheduleSaveSharedDeck === 'function') scheduleSaveSharedDeck(deck);
  if (typeof activeDeckId !== 'undefined' && activeDeckId === deckId && typeof renderActiveDeck === 'function') {
    renderActiveDeck();
  }
  openCardDetail(cardUid || scryfallId);
}

// ── Find & Add Card ───────────────────────────────────────────────────────────

let findCardFoil = false;


function toggleFindFoil() {
  findCardFoil = !findCardFoil;
  const btn = document.getElementById('findFoilBtn');
  btn.innerHTML = findCardFoil ? SVG_DIAMOND_ON + ' Foil' : SVG_DIAMOND + ' Foil';
  btn.style.color = findCardFoil ? 'var(--gold)' : '';
  btn.style.borderColor = findCardFoil ? 'var(--gold)' : '';
  const q = (document.getElementById('findCardInput')?.value || '').trim();
  if (q.length >= 2) runFindCard(q);
}


let _findAcTimer = null;
let _findAcNames = [];

/* The dropdown is absolutely positioned under its input wrapper in CSS. It used
   to be position:fixed with viewport coords, but the modal's backdrop-filter
   makes it a containing block for fixed descendants, so those coords landed the
   list well below and right of the search bar. */
function _positionFindAc() {}

const _KNOWN_SEARCH_KEYS = /\b(?:t|type|c|ci|color|id|cmc|mv|manavalue|r|rarity|s|e|set|edition|o|oracle|is|has|name|n|qty|q|tag|tags)\s*(?:>=|<=|!=|<>|[:=><])/i;
function _findQueryHasTokens(q) { return _KNOWN_SEARCH_KEYS.test(q); }

/* Paper-only is an app-wide rule now (Arena / digital-only printings never show). */
function _getFindPaperOnly() {
  return true;
}

// Quick-filter token toggle for search tab
function _toggleFindToken(key, val) {
  if (key === 'c') {
    const sym = String(val || '').toUpperCase();
    toggleFindColorFilter(sym === 'C' ? 'C' : sym);
    return;
  }
  const input = document.getElementById('findCardInput');
  if (!input) return;
  let q = input.value;
  // Match existing token with this exact key:val (case-insensitive)
  const esc = val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existing = new RegExp(`(?:^|\\s)-?${key}:${esc}(?=\\s|$)`, 'i');
  if (existing.test(q)) {
    q = q.replace(existing, ' ').replace(/\s+/g, ' ').trim();
  } else {
    // Remove any prior token with same key, then append new one
    q = q.replace(new RegExp(`(?:^|\\s)-?${key}:[^\\s"]*`, 'ig'), ' ').replace(/\s+/g, ' ').trim();
    q = q ? q + ' ' + `${key}:${val}` : `${key}:${val}`;
  }
  input.value = q;
  _syncFindFilterBtns(q);
  runFindCard(q);
}

function _syncFindFilterBtns(q) {
  _syncFindColorPills();
  // The rarity chips are gone; r: is still a query token you can type, it just
  // has no button of its own here.
  _syncFindTypeMenuUi();
  _syncFindColorMenuUi();
}

// ── Add cards: the collection's two multi-selects ────────────────────────────
// Same menu component as Type & more / Color on the collection page. Selection
// still lives where it always did — types and Legendary as tokens in the query
// string, colours in _findColorFilters — so the search itself is unchanged and
// typing "t:land" by hand still lights the menu up.
const FIND_TYPE_OPTIONS = [
  ['t', 'creature', 'Creature'],
  ['t', 'instant', 'Instant'],
  ['t', 'sorcery', 'Sorcery'],
  ['t', 'artifact', 'Artifact'],
  ['t', 'enchantment', 'Enchantment'],
  ['t', 'planeswalker', 'Planeswalker'],
  ['t', 'land', 'Land'],
  ['is', 'legendary', 'Legendary'],
];

function _findTypeTokenOn(key, val) {
  const q = (document.getElementById('findCardInput')?.value || '').toLowerCase();
  return new RegExp(`(?:^|\\s)${key}:${val}(?=\\s|$)`).test(q);
}

function _syncFindTypeMenuUi() {
  const btn = document.getElementById('findTypeMenuBtn');
  if (!btn) return;
  const n = FIND_TYPE_OPTIONS.filter(([k, v]) => _findTypeTokenOn(k, v)).length;
  btn.textContent = n > 0 ? `Type & more (${n})` : 'Type & more';
  btn.classList.toggle('active', n > 0);
}

function _syncFindColorMenuUi() {
  const btn = document.getElementById('findColorMenuBtn');
  if (!btn) return;
  const n = _findColorFilters ? _findColorFilters.size : 0;
  btn.textContent = n > 0 ? `Color (${n})` : 'Color';
  btn.classList.toggle('active', n > 0);
}

function _closeFindMenus() {
  document.querySelectorAll('.find-filter-menu').forEach(m => m.remove());
  for (const id of ['findTypeMenuBtn', 'findColorMenuBtn', 'deckListColorMenuBtn']) {
    document.getElementById(id)?.setAttribute('aria-expanded', 'false');
  }
}

function toggleFindTypeMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  const open = !!document.querySelector('.find-type-menu');
  _closeFindMenus();
  if (!open) _openFindMenu('type');
}

function toggleFindColorMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  const open = !!document.querySelector('.find-color-menu');
  _closeFindMenus();
  if (!open) _openFindMenu('color');
}

const FIND_MENU_KINDS = {
  type:    { btn: 'findTypeMenuBtn',       cls: 'find-type-menu' },
  color:   { btn: 'findColorMenuBtn',      cls: 'find-color-menu color-menu' },
  // The deck list's own Color button — same component, its own selection state.
  dlcolor: { btn: 'deckListColorMenuBtn',  cls: 'deck-list-color-menu color-menu' },
};

function _openFindMenu(kind) {
  const spec = FIND_MENU_KINDS[kind] || FIND_MENU_KINDS.type;
  const btn = document.getElementById(spec.btn);
  if (!btn) return;
  const menu = document.createElement('div');
  menu.className = `glass-menu qf-menu find-filter-menu ${spec.cls}`;

  const colorRows = (isOn, pick) => COLOR_FILTER_OPTIONS.map(([code, label]) => ({
    on: !!isOn(code),
    html: `<img src="https://svgs.scryfall.io/card-symbols/${code}.svg" alt="" aria-hidden="true">${label}`,
    run: () => pick(code),
  }));

  const rows = kind === 'color'
    ? colorRows(c => _findColorFilters && _findColorFilters.has(c), c => toggleFindColorFilter(c))
    : kind === 'dlcolor'
    ? colorRows(c => typeof deckListColorFilterOn === 'function' && deckListColorFilterOn(c),
                c => toggleDeckListColorFilter(c))
    : FIND_TYPE_OPTIONS.map(([key, val, label]) => ({
        on: _findTypeTokenOn(key, val),
        html: label,
        run: () => _toggleFindToken(key, val),
      }));

  for (const row of rows) {
    const item = document.createElement('button');
    item.type = 'button';
    const isColor = kind === 'color' || kind === 'dlcolor';
    item.className = 'glass-menu-item' + (isColor ? ' color-menu-item' : '') + (row.on ? ' selected' : '');
    item.innerHTML = row.html;
    item.addEventListener('click', e => {
      e.stopPropagation();
      row.run();
      const scroll = menu.scrollTop;
      setTimeout(() => {
        _closeFindMenus();
        _openFindMenu(kind);
        const next = document.querySelector('.find-filter-menu');
        if (next) next.scrollTop = scroll;
      }, 0);
    });
    menu.appendChild(item);
  }

  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  const margin = 8;
  const maxH = Math.min(320, window.innerHeight - margin * 2);
  menu.style.maxHeight = maxH + 'px';
  const h = Math.min(menu.offsetHeight, maxH);
  const w = menu.offsetWidth;
  const below = window.innerHeight - r.bottom;
  const top = below >= h + 12 ? r.bottom + 6 : Math.max(margin, r.top - h - 6);
  menu.style.top = Math.min(top, window.innerHeight - h - margin) + 'px';
  menu.style.left = Math.min(Math.max(margin, r.left), window.innerWidth - w - margin) + 'px';
  btn.setAttribute('aria-expanded', 'true');

  const drop = e => {
    if (!menu.isConnected) {
      window.removeEventListener('resize', drop, true);
      window.removeEventListener('scroll', drop, true);
      return;
    }
    if (e && e.target && menu.contains(e.target)) return;
    _closeFindMenus();
    window.removeEventListener('resize', drop, true);
    window.removeEventListener('scroll', drop, true);
  };
  window.addEventListener('resize', drop, true);
  window.addEventListener('scroll', drop, true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', () => _closeFindMenus());
  document.addEventListener('keydown', e => { if (e.key === 'Escape') _closeFindMenus(); });
}
globalThis.toggleFindTypeMenu = toggleFindTypeMenu;
globalThis.toggleFindColorMenu = toggleFindColorMenu;

let _findSearchOffset = 0;
let _findSearchTotal = 0;
let _findResultPrintings = false;
/** "All printings" — expand each result into every printing of that card. */
let _findAllPrintings = false;
try { _findAllPrintings = localStorage.getItem('mtg_find_all_printings') === '1'; } catch (_) { /* private mode */ }

function toggleFindAllPrintings() {
  _findAllPrintings = !_findAllPrintings;
  try { localStorage.setItem('mtg_find_all_printings', _findAllPrintings ? '1' : '0'); } catch (_) { /* private mode */ }
  _syncFindAllPrintingsBtn();
  const q = (document.getElementById('findCardInput')?.value || '').trim();
  if (_findQueryForApi(q)) runFindCard(q);
}

function _syncFindAllPrintingsBtn() {
  const chk = document.getElementById('findAllPrintingsChk');
  if (chk) chk.checked = _findAllPrintings;
}
globalThis._syncFindAllPrintingsBtn = _syncFindAllPrintingsBtn;
let _findSearchQuery = '';
let _findColorFilters = new Set();
let _findCardSort = '';            // '' = relevance | name | cmc | price | rarity
let _findResultCards = [];         // accumulated results across "Load more" (for client-side sort)
let _findResultTotal = null;
let _findResultTokenQuery = false;
let _findOwnedFallback = false;    // "My Collection" pool had no match, so results are from all cards
let _deckPoolSource = localStorage.getItem('mtg_deck_pool_source') || 'mine';

function _stripFindColorTokensFromQuery(q) {
  return String(q || '').replace(/(?:^|\s)-?(?:c|ci|color):[^\s"]+/gi, ' ').replace(/\s+/g, ' ').trim();
}

function _findQueryForApi(q) {
  const stripped = _stripFindColorTokensFromQuery(q);
  if (stripped.length >= 2) return stripped;
  if (_findColorFilters.size > 0) return '*'; // broad catalog search; colors applied client-side
  return '';
}

function _findColorFilterLabel() {
  if (!_findColorFilters.size) return '';
  return [..._findColorFilters].sort().join('');
}

function _applyFindColorFilter(cards) {
  if (!_findColorFilters.size) return cards;
  const selected = [..._findColorFilters];
  const selectedHasColorless = selected.includes('C');
  const selectedColors = selected.filter(c => c !== 'C');
  return cards.filter(c => {
    const cardColors = [...new Set((c.colors || []).filter(Boolean).map(x => String(x).toUpperCase()))];
    if (selectedHasColorless) {
      if (cardColors.length === 0) return true;
      if (!selectedColors.length) return false;
      return cardColors.every(col => selectedColors.includes(col));
    }
    if (!cardColors.length) return false;
    return cardColors.every(col => selectedColors.includes(col));
  });
}

function _syncFindColorPills() {
  // The pips are a menu now, so this is the colour UI sync generally — every
  // caller that used to repaint the pills has to reach the button's count too.
  for (const code of ['W', 'U', 'B', 'R', 'G', 'C']) {
    document.getElementById('fcp-' + code)?.classList.toggle('active', _findColorFilters.has(code));
  }
  _syncFindColorMenuUi();
}

function toggleFindColorFilter(color) {
  const c = String(color || '').toUpperCase();
  if (!['W', 'U', 'B', 'R', 'G', 'C'].includes(c)) return;
  if (_findColorFilters.has(c)) _findColorFilters.delete(c);
  else _findColorFilters.add(c);
  _syncFindColorPills();
  const input = document.getElementById('findCardInput');
  if (input) {
    input.value = _stripFindColorTokensFromQuery(input.value);
    input.placeholder = _findColorFilters.size
      ? `Colors: ${_findColorFilterLabel()} — add name or filters, or browse results below`
      : 'Name, or: t:creature c:u cmc<=3 o:"draw a card" r:rare s:SET';
  }
  const q = (input?.value || '').trim();
  if (_findQueryForApi(q)) runFindCard(q);
  else document.getElementById('findCardResults').innerHTML = '';
}

function clearFindColorFilters() {
  _findColorFilters.clear();
  _syncFindColorPills();
  const input = document.getElementById('findCardInput');
  if (input) {
    input.placeholder = 'Name, or: t:creature c:u cmc<=3 o:"draw a card" r:rare s:SET';
  }
}
globalThis.toggleFindColorFilter = toggleFindColorFilter;
globalThis.clearFindColorFilters = clearFindColorFilters;

function setDeckPoolSource(src) {
  _deckPoolSource = src;
  localStorage.setItem('mtg_deck_pool_source', src);
  document.getElementById('deckPoolMineBtn')?.classList.toggle('active', src === 'mine');
  document.getElementById('deckPoolAllBtn')?.classList.toggle('active', src === 'all');
  document.getElementById('deckPoolSharedBtn')?.classList.toggle('active', src === 'sharedWith');
  const q = (document.getElementById('findCardInput')?.value || '').trim();
  if (_findQueryForApi(q)) runFindCard(q);
}

function findCardAutocomplete(q) {
  const drop = document.getElementById('findCardAutocomplete');
  const apiQ = _findQueryForApi(q);
  if (!apiQ) { drop.style.display = 'none'; return; }
  // Syntax / color-browse queries skip name autocomplete and go straight to catalog search
  if (_findQueryHasTokens(apiQ) || apiQ === '*') {
    drop.style.display = 'none';
    clearTimeout(_findAcTimer);
    _findAcTimer = setTimeout(() => runFindCard(q), 500);
    return;
  }
  clearTimeout(_findAcTimer);
  _findAcTimer = setTimeout(async () => {
    try {
      const res  = await fetch(`/api/cards/autocomplete?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      _findAcNames = (data.data || []).slice(0, 12);
      if (!_findAcNames.length) { drop.style.display = 'none'; return; }
      _positionFindAc();
      drop.style.display = 'block';
      drop.innerHTML = _findAcNames.map((name, i) => `
        <div class="deck-ac-row" data-idx="${i}"
          style="padding:7px 12px;cursor:pointer;font-size:0.85rem;border-bottom:1px solid var(--border);color:var(--text)">
          ${escapeHtml(name)}
        </div>`).join('');
      drop.onclick = e => {
        const row = e.target.closest('.deck-ac-row');
        if (!row) return;
        const name = _findAcNames[+row.dataset.idx];
        if (!name) return;
        document.getElementById('findCardInput').value = name;
        drop.style.display = 'none';
        runFindCard(name);
      };
    } catch(e) { /* ignore */ }
  }, 180);
}

document.addEventListener('click', e => {
  const drop = document.getElementById('findCardAutocomplete');
  if (drop && !drop.contains(e.target) && e.target.id !== 'findCardInput')
    drop.style.display = 'none';
});

const _FIND_PAGE = 300;
let _findSearchAbort = null;
let _deckOwnerCollLookup = null;
let _deckOwnerCollectionCards = [];
let _deckOwnerCollDeckId = null;
let _deckOwnerCollLoadPromise = null;

function _buildCollQtyByScryfallId(cards) {
  const map = {};
  for (const c of cards || []) {
    const sid = c.scryfallId || String(c.uid || '').replace(/_[fn]$/, '');
    if (!sid) continue;
    if (!map[sid]) map[sid] = { nf: 0, f: 0 };
    const q = c.qty || 1;
    const foil = c.foil != null ? !!c.foil : String(c.uid || '').endsWith('_f');
    if (foil) map[sid].f += q;
    else map[sid].nf += q;
  }
  return map;
}

function _deckOwnerCollectionFromSharedData(ownerId) {
  const sc = (typeof sharedCollections !== 'undefined' ? sharedCollections : [])
    .find(s => Number(s.ownerId) === Number(ownerId));
  return sc?.cards?.length ? _buildCollQtyByScryfallId(sc.cards) : null;
}

function clearDeckOwnerCollectionLookup() {
  _deckOwnerCollLookup = null;
  _deckOwnerCollectionCards = [];
  _deckOwnerCollDeckId = null;
  _deckOwnerCollLoadPromise = null;
}
globalThis.clearDeckOwnerCollectionLookup = clearDeckOwnerCollectionLookup;

function getDeckOwnerCollectionCards() {
  return _deckOwnerCollectionCards || [];
}
globalThis.getDeckOwnerCollectionCards = getDeckOwnerCollectionCards;

async function loadDeckOwnerCollectionLookup(deck) {
  if (!deck?.id || typeof activeDeckIsShared === 'undefined' || !activeDeckIsShared) {
    clearDeckOwnerCollectionLookup();
    return null;
  }
  if (_deckOwnerCollDeckId === deck.id && _deckOwnerCollLookup) return _deckOwnerCollLookup;
  if (_deckOwnerCollLoadPromise && _deckOwnerCollDeckId === deck.id) {
    return _deckOwnerCollLoadPromise;
  }

  const ownerId = deck.ownerId;
  const sc = ownerId && typeof sharedCollections !== 'undefined'
    ? sharedCollections.find(s => Number(s.ownerId) === Number(ownerId))
    : null;
  if (sc?.cards?.length) {
    _deckOwnerCollectionCards = sc.cards;
    _deckOwnerCollLookup = _buildCollQtyByScryfallId(sc.cards);
    _deckOwnerCollDeckId = deck.id;
    return _deckOwnerCollLookup;
  }

  _deckOwnerCollDeckId = deck.id;
  // Public/share-link view: the owner's collection is not ours to ask for, and
  // the endpoint rightly says so. Nothing is shaded as "not owned" there.
  if (typeof activeDeckIsPublicView === 'function' && activeDeckIsPublicView()) {
    _deckOwnerCollectionCards = [];
    _deckOwnerCollLookup = new Map();
    return _deckOwnerCollLookup;
  }
  _deckOwnerCollLoadPromise = apiFetch(`/decks/${deck.id}/owner-collection`)
    .then(rows => {
      _deckOwnerCollectionCards = Array.isArray(rows) ? rows : [];
      _deckOwnerCollLookup = _buildCollQtyByScryfallId(_deckOwnerCollectionCards);
      return _deckOwnerCollLookup;
    })
    .catch(() => {
      _deckOwnerCollectionCards = [];
      _deckOwnerCollLookup = {};
      return _deckOwnerCollLookup;
    })
    .finally(() => {
      _deckOwnerCollLoadPromise = null;
    });
  return _deckOwnerCollLoadPromise;
}

/** Owned-count chips (gold, same as the collection counter) for a find-result meta panel. */
function _findOwnedBadgesHtml(nf, f) {
  return (nf > 0 ? `<span class="price-badge price-qty">×${nf}</span>` : '')
       + (f  > 0 ? `<span class="price-badge price-qty">✦×${f}</span>` : '');
}

/** Best USD across vendors/finishes for a search card (price-log enriched) — used for sorting. */
function _findCardSortUsd(c) {
  const p = c.prices || {};
  const vals = [p.usd, p.usd_foil, p.usd_ck, p.usd_ck_foil].map(v => parseFloat(v) || 0);
  return Math.max(0, ...vals);
}

function _findRarityRank(r) {
  switch (String(r || '').toLowerCase()) {
    case 'mythic': return 0;
    case 'rare': return 1;
    case 'uncommon': return 2;
    case 'common': return 3;
    default: return 4; // special / bonus / token / unknown
  }
}

function _sortFindResultCards(cards) {
  const arr = cards.slice();
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
  switch (_findCardSort) {
    case 'name': arr.sort(byName); break;
    case 'cmc': arr.sort((a, b) => ((a.cmc == null ? 99 : a.cmc) - (b.cmc == null ? 99 : b.cmc)) || byName(a, b)); break;
    case 'price': arr.sort((a, b) => (_findCardSortUsd(b) - _findCardSortUsd(a)) || byName(a, b)); break;
    case 'rarity': arr.sort((a, b) => (_findRarityRank(a.rarity) - _findRarityRank(b.rarity)) || byName(a, b)); break;
    default: break; // '' = relevance — keep server order
  }
  return arr;
}

function setFindCardSort(v) {
  _findCardSort = v || '';
  _paintFindResults(document.getElementById('findCardResults'));
}

// Accumulate results across "Load more", then (re)paint sorted. Sorting is client-side over
// the loaded set — fine for the name-scoped searches this finder is built for.
function _renderFindCard(cards, el, append, total, isTokenQuery) {
  if (!el) return;
  if (append) _findResultCards.push(...cards);
  else _findResultCards = (cards || []).slice();
  _findResultTotal = total;
  _findResultTokenQuery = isTokenQuery;
  _paintFindResults(el);
}

function _paintFindResults(el) {
  if (!el) return;
  const deckBuilderVoiceMode = !!(
    document.getElementById('voiceModal')?.classList.contains('open') &&
    typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode
  );
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  const ownershipOn = typeof isDeckOwnershipEnabled === 'function' && isDeckOwnershipEnabled();
  const useDeckOwnerPool = deckBuilderVoiceMode
    && typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared && !!deck && ownershipOn;
  const useOwnerHighlight = deckBuilderVoiceMode
    && typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared && !!deck && !ownershipOn;
  const useSharedPool = deckBuilderVoiceMode && _deckPoolSource === 'sharedWith' && !useDeckOwnerPool && !useOwnerHighlight;
  // Build a lookup: scryfallId → [ownerEmail,...] from shared collections
  const sharedOwnersByScryId = {};
  if (useSharedPool && typeof sharedCollections !== 'undefined') {
    for (const sc of sharedCollections) {
      for (const card of (sc.cards || [])) {
        if (!sharedOwnersByScryId[card.scryfallId]) sharedOwnersByScryId[card.scryfallId] = [];
        if (!sharedOwnersByScryId[card.scryfallId].includes(sc.ownerEmail))
          sharedOwnersByScryId[card.scryfallId].push(sc.ownerEmail);
      }
    }
  }
  const ownerColl = useDeckOwnerPool ? _deckOwnerCollLookup : null;
  const ownerLabel = deck?.ownerEmail ? deck.ownerEmail.split('@')[0] : 'Owner';

  if (!_findResultCards.length) {
    el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;font-size:0.85rem;color:var(--text3)">No cards found</div>';
    return;
  }

  // A repaint rebuilds every tile, which resets scrollTop — after "Load more"
  // that snapped back to the identical first page and looked like a dead button.
  const prevScroll = el.scrollTop;
  el.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const c of _sortFindResultCards(_findResultCards)) {
    const uris   = c.image_uris || c.card_faces?.[0]?.image_uris;
    const img    = uris?.large || uris?.png || uris?.normal || uris?.small || null;

    let inColl, cardFilter, fromLabel;
    let nfQtyDisplay = 0;
    let fQtyDisplay = 0;
    if (useSharedPool) {
      const owners = sharedOwnersByScryId[c.id] || [];
      inColl = owners.length > 0;
      cardFilter = !inColl ? 'grayscale(72%) opacity(0.62)' : '';
      fromLabel = inColl ? owners.map(e => e.split('@')[0]).join(', ') : '';
    } else if ((useDeckOwnerPool || useOwnerHighlight) && ownerColl) {
      const o = ownerColl[c.id];
      nfQtyDisplay = o?.nf || 0;
      fQtyDisplay = o?.f || 0;
      inColl = nfQtyDisplay > 0 || fQtyDisplay > 0;
      cardFilter = useDeckOwnerPool && deckBuilderVoiceMode && !inColl ? 'grayscale(72%) opacity(0.62)' : '';
      fromLabel = inColl ? `${ownerLabel}'s collection` : '';
    } else {
      const nfQty = collection.filter(x => x.uid === c.id + '_n').reduce((s,x)=>s+x.qty,0);
      const fQty  = collection.filter(x => x.uid === c.id + '_f').reduce((s,x)=>s+x.qty,0);
      inColl = nfQty > 0 || fQty > 0;
      cardFilter = deckBuilderVoiceMode && !inColl ? 'grayscale(72%) opacity(0.62)' : '';
      fromLabel = '';
      nfQtyDisplay = nfQty;
      fQtyDisplay  = fQty;
    }
    // Owned vs unowned now reads as colour vs greyscale — no coloured "owned" border.
    const border = '1px solid var(--border)';

    const pr = c.prices || {};
    // Match collection tiles: show only the displayed (primary) price source
    const primaryVendor = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
    const primaryUsd = primaryVendor === 'ck' ? (parseFloat(pr.usd_ck) || 0) : (parseFloat(pr.usd) || 0);
    const priceBadges = primaryUsd > 0
      ? `<span class="price-badge ${primaryVendor === 'ck' ? 'price-ck' : 'price-tcg'}">$${primaryUsd.toFixed(2)}</span>`
      : '';
    const ownedBadges = !useSharedPool ? _findOwnedBadgesHtml(nfQtyDisplay, fQtyDisplay) : '';

    const div = document.createElement('div');
    div.className = 'deck-search-tile';
    div.dataset.add = 'find:' + c.id;
    div.dataset.card = JSON.stringify({
      id: c.id, oracle_id: c.oracle_id, name: c.name, set: c.set,
      set_name: c.set_name, collector_number: c.collector_number,
      rarity: c.rarity, type_line: c.type_line, mana_cost: c.mana_cost,
      cmc: c.cmc, colors: c.colors, color_identity: c.color_identity,
      image_uris: c.image_uris, card_faces: c.card_faces,
      oracle_text: c.oracle_text, power: c.power, toughness: c.toughness,
      loyalty: c.loyalty,
    });
    div.style.cursor = 'pointer';
    // Collection-style layout: card image on top, info panel (price + owned count) below.
    div.innerHTML = `<div data-img-wrapper style="aspect-ratio:0.715;overflow:hidden;border-radius:6px;border:${border};position:relative;transition:border-color 0.15s;${cardFilter ? `filter:${cardFilter};` : ''}">
      ${img ? `<img src="${img}" class="find-card-results-img" alt="${escapeHtml(c.name)}" loading="lazy">` : `<div style="width:100%;height:100%;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-size:0.68rem;padding:6px;text-align:center;color:var(--text2)">${escapeHtml(c.name)}</div>`}
      ${fromLabel ? `<div class="find-card-shared-from">From ${escapeHtml(fromLabel)}</div>` : ''}
    </div>
    <div class="find-card-meta" data-meta>${priceBadges}<span class="find-card-owned" data-owned>${ownedBadges}</span></div>`;
    frag.appendChild(div);
  }
  if (_findOwnedFallback && deckBuilderVoiceMode) {
    const note = document.createElement('div');
    note.className = 'find-owned-fallback-note';
    note.style.cssText = 'grid-column:1/-1;order:-1;padding:0 0 0.5rem;font-size:0.8rem;color:var(--text3)';
    note.textContent = 'Not in your collection — showing all cards';
    el.prepend(note);
  }
  el.appendChild(frag);
  // Count row + load more
  const shown = _findResultCards.length;
  const total = _findResultTotal;
  if (_findResultTokenQuery && total !== null) {
    const footer = document.createElement('div');
    footer.className = 'find-load-more-row';
    footer.style.cssText = 'grid-column:1/-1;padding:0.75rem 0;display:flex;align-items:center;gap:12px;justify-content:center;font-size:0.78rem;color:var(--text3)';
    // Once everything is fetched, report what's actually on screen. "2 of 3" was
    // misleading when a card had been dropped by a client-side filter and there
    // was nothing left to load.
    const more = _findSearchOffset < total;
    footer.innerHTML = (_findResultPrintings
      ? `<span>${shown.toLocaleString()} printings from ${Number(total).toLocaleString()} cards</span>`
      : more
        ? `<span>${shown.toLocaleString()} of ${Number(total).toLocaleString()}</span>`
        : `<span>${shown.toLocaleString()} ${shown === 1 ? 'card' : 'cards'}</span>`) +
      // Paging is by oracle cards fetched, so "more to load" must compare that —
      // with printings expanded, shown can exceed the card total.
      (_findSearchOffset < total ? `<button class="btn btn-outline btn-sm" onclick="runFindCard(null,true)">Load more</button>` : '');
    el.appendChild(footer);
  }
  if (prevScroll) {
    el.scrollTop = prevScroll;
    requestAnimationFrame(() => { el.scrollTop = prevScroll; });
  }
}

async function runFindCard(q, append) {
  if (append) {
    q = _findSearchQuery;
  } else {
    q = (q || '').trim();
    _findSearchQuery = _stripFindColorTokensFromQuery(q);
    _findSearchOffset = 0;
    _findSearchTotal = 0;
    _findOwnedFallback = false;
  }
  document.getElementById('findCardAutocomplete').style.display = 'none';
  const el = document.getElementById('findCardResults');
  const apiQ = _findQueryForApi(q);
  if (!apiQ) { _findResultCards = []; el.innerHTML = ''; return; }

  if (!append) {
    if (_findSearchAbort) _findSearchAbort.abort();
    _findSearchAbort = new AbortController();
  } else if (!_findSearchAbort || _findSearchAbort.signal.aborted) {
    _findSearchAbort = new AbortController();
  }
  const signal = _findSearchAbort?.signal;

  if (!append) el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;font-size:0.85rem;color:var(--text3)">Searching…</div>';

  const colorParam = _findColorFilters.size ? [..._findColorFilters].sort().join(',') : '';
  const paperOnly = _getFindPaperOnly();

  try {
    // Pool source: 'mine' restricts to owned cards; 'all' (and 'sharedWith') search everything.
    const ownedPool = !!(
      typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode
      && _deckPoolSource === 'mine'
    );
    const buildUrl = owned => {
      let url = `/api/cards/search?q=${encodeURIComponent(apiQ)}&limit=${_FIND_PAGE}&offset=${_findSearchOffset}&withPrices=1`;
      if (paperOnly) url += '&paperOnly=1';
      if (colorParam) url += `&colors=${encodeURIComponent(colorParam)}`;
      // In the deck-add card finder, plain words should match the card name only — otherwise a
      // name like "Rat Out" matches every card whose rules text contains "rat" and "out".
      if (typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode) url += '&nameOnly=1';
      if (owned) url += '&owned=1';
      if (_findAllPrintings) url += '&printings=1';
      return url;
    };
    let res = await fetch(buildUrl(ownedPool && !_findOwnedFallback), { signal });
    let data = res.ok ? await res.json() : null;
    // Autocomplete suggests every card, so picking one you don't own from the "My Collection"
    // pool used to dead-end on "No cards found". Fall back to all cards instead — unowned
    // tiles already render greyed out, and the footer says why they're showing.
    if (ownedPool && !append && !_findOwnedFallback && data && !(data.data || []).length) {
      _findOwnedFallback = true;
      res = await fetch(buildUrl(false), { signal });
      data = res.ok ? await res.json() : null;
    }
    if (!data) {
      if (!append) { _findResultCards = []; el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;font-size:0.85rem;color:var(--text3)">No cards found</div>'; }
      return;
    }
    let cards = data.data || [];
    const total = data.total ?? null;
    _findSearchTotal = total;
    // Page by oracle cards consumed, not rows returned — "All printings" expands
    // one card into many and would otherwise skip pages.
    _findSearchOffset += Number.isFinite(data.pageCards) ? data.pageCards : cards.length;
    _findResultPrintings = !!data.printings;

    const deckForOwner = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    const needOwnerColl = typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared && deckForOwner
      && (
        (typeof isDeckOwnershipEnabled === 'function' && isDeckOwnershipEnabled())
        || (typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode)
      );
    if (needOwnerColl) await loadDeckOwnerCollectionLookup(deckForOwner);

    // The voice set-prefs filter (owned-sets / token / art exclusions) is meant for voice
    // scanning. In the "All Cards" pool the user explicitly wants every matching card, so
    // skip it — otherwise valid cards (e.g. unowned, or from a newer set) get hidden.
    // Results carry ONE representative printing, so a set filter would also drop owned cards
    // whose representative printing is from a set you don't own — skip it whenever the
    // server already decided ownership (owned pool) or this is the all-cards fallback.
    const voiceSetFilter =
      (_deckPoolSource === 'all' || ownedPool) ? null
        : typeof globalThis.getVoiceSearchSetFilterPredicate === 'function'
          ? globalThis.getVoiceSearchSetFilterPredicate() : null;
    if (typeof voiceSetFilter === 'function') {
      cards = cards.filter(card => { try { return !!voiceSetFilter(card); } catch (_) { return true; } });
    }
    if (!cards.length && !append) {
      _findResultCards = [];
      el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;font-size:0.85rem;color:var(--text3)">No cards found</div>';
      return;
    }

    _renderFindCard(cards, el, !!append, _findSearchTotal, true);

    // Wire click handler once (on first load or after clear)
    if (!append) {
      el.onclick = e => {
        const tile = e.target.closest('.deck-search-tile');
        if (!tile) return;
        const scryfallId = tile.dataset.add?.replace('find:', '');
        if (!scryfallId) return;
        const qty  = parseInt(document.getElementById('findCardQty')?.value) || 1;
        let cardData;
        try { cardData = JSON.parse(tile.dataset.card || '{}'); } catch(_) { cardData = {}; }
        if (!cardData.id) cardData = { id: scryfallId, name: tile.querySelector('img')?.alt || scryfallId };
        addCardToCollection(cardData, qty, findCardFoil);
        // Newly owned → switch the tile from greyscale to full colour (no border distinction).
        const wrap = tile.querySelector('[data-img-wrapper]');
        if (wrap) { wrap.style.filter = ''; wrap.style.border = '1px solid var(--border)'; }
        const ownerLookup = (typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared && _deckOwnerCollLookup)
          ? _deckOwnerCollLookup[scryfallId] : null;
        const nfQty = ownerLookup
          ? (ownerLookup.nf || 0)
          : collection.filter(x => x.uid === scryfallId + '_n').reduce((s, x) => s + x.qty, 0);
        const fQty = ownerLookup
          ? (ownerLookup.f || 0)
          : collection.filter(x => x.uid === scryfallId + '_f').reduce((s, x) => s + x.qty, 0);
        const ownedEl = tile.querySelector('[data-owned]');
        if (ownedEl) ownedEl.innerHTML = _findOwnedBadgesHtml(nfQty, fQty);
      };
    }
  } catch(e) {
    if (e.name === 'AbortError') return;
    if (!append) { _findResultCards = []; el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;font-size:0.85rem;color:var(--red)">Search failed — check connection</div>'; }
  }
}

/**
 * Put card entries ([{ entry, qty }]) into the open deck — the mainboard, or its
 * planned adds when `toAdds`. Saves and repaints the deck once. Shared by the
 * Add cards search (addCardToCollection) and the camera scanner when it was
 * opened from a deck's Add cards.
 */
function addEntriesToActiveDeck(deck, items, toAdds) {
  for (const { entry, qty } of items) {
    if (toAdds) {
      // Planned adds — no deck history (planning only)
      const pool = _deckPlannedAdds(deck);
      const uid = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(entry) : entry.uid;
      const slot = pool.find(c => getCardInventoryKey(c) === uid);
      if (slot) slot.qty = (slot.qty || 1) + qty;
      else pool.push({ ...entry, uid, qty });
    } else {
      const slot = typeof findDeckCardSlot === 'function' ? findDeckCardSlot(deck, entry) : null;
      if (slot) {
        slot.qty += qty;
        recordDeckEvent('add', slot, null, deck.id);
      } else {
        const uid = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(entry) : entry.uid;
        deck.cards.push({ ...entry, uid, qty });
        recordDeckEvent('add', entry, null, deck.id);
      }
    }
  }
  saveActiveDeck(deck);
  if (typeof renderActiveDeck === 'function') renderActiveDeck();
  if (typeof _renderDeckSearchGrid === 'function') _renderDeckSearchGrid();
  if (!toAdds && typeof scheduleEDHRECRefresh === 'function') scheduleEDHRECRefresh();
}
globalThis.addEntriesToActiveDeck = addEntriesToActiveDeck;

function addCardToCollection(scryfallCard, qty, foil) {
  const deckMode = typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode;
  const useOwnerPool = deckMode
    && typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared
    && typeof isDeckOwnershipEnabled === 'function' && isDeckOwnershipEnabled();
  let entry = null;
  if (useOwnerPool && typeof getDeckOwnerCollectionCards === 'function') {
    const pool = getDeckOwnerCollectionCards();
    const owned = pool.find(c => c.scryfallId === scryfallCard.id && !!c.foil === !!foil)
      || pool.find(c => c.scryfallId === scryfallCard.id && !c.foil)
      || pool.find(c => c.scryfallId === scryfallCard.id);
    if (owned) entry = { ...owned, qty };
  }
  if (!entry) {
    entry = cardToEntry(scryfallCard, qty);
    entry.foil = foil;
    entry.uid  = scryfallCard.id + (foil ? '_f' : '_n');
  } else {
    entry = { ...entry, qty };
  }
  const addToCollectionThisRun = (typeof voiceShouldAddCollectionInDeckMode === 'function')
    ? voiceShouldAddCollectionInDeckMode()
    : true;
  if (addToCollectionThisRun) {
    const existing = collection.find(c => c.uid === entry.uid);
    const opt = typeof readPurchasePriceOptIn === 'function' ? readPurchasePriceOptIn('findPurchase') : { price: null, manual: false };
    if (existing) {
      applyCollectionQtyAdd(existing, existing, qty, { purchasePrice: opt.price, manual: opt.manual });
    } else {
      applyCollectionQtyAdd(null, entry, qty, { purchasePrice: opt.price, manual: opt.manual });
    }
  }

  let deckAddedName = '';
  if (typeof voiceAddToActiveDeckMode !== 'undefined' && voiceAddToActiveDeckMode
      && (typeof canEditActiveDeck !== 'function' || canEditActiveDeck())) {
    const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    if (deck) {
      const toAdds = typeof voiceDeckAddTargetIsAdds === 'function' && voiceDeckAddTargetIsAdds();
      addEntriesToActiveDeck(deck, [{ entry, qty }], toAdds);
      deckAddedName = toAdds ? `planned adds of "${deck.name}"` : `"${deck.name}"`;
    }
  }

  if (addToCollectionThisRun) {
    save('collection');
    renderCollection();
    updateStats();
  }
  if (typeof renderVoiceDeckTargetBar === 'function') renderVoiceDeckTargetBar();
  if (typeof renderVoiceDeckCollectionToggle === 'function') renderVoiceDeckCollectionToggle();
  _refreshDeckListIfActive();
  if (deckAddedName) {
    showNotif(
      addToCollectionThisRun
        ? `Added ${qty}× ${entry.name}${foil ? ' (foil)' : ''} to collection + ${deckAddedName}`
        : `Added ${qty}× ${entry.name}${foil ? ' (foil)' : ''} to ${deckAddedName}`,
    );
  } else if (addToCollectionThisRun) {
    showNotif(`Added ${qty}× ${entry.name}${foil ? ' (foil)' : ''} to collection`);
  } else {
    const viewOnly = typeof canEditActiveDeck === 'function' && !canEditActiveDeck();
    showNotif(viewOnly ? 'You have view-only access to this deck.' : 'Nothing added — turn on "Add to collection" or open a deck', true);
  }
}

// ── Collection sharing modal ──────────────────────────────────────────────────

let _collectionShares = []; // [{ id, email, addedAt }] — who I'm sharing with

async function openCollectionShareModal() {
  const modal = document.getElementById('collectionShareModal');
  if (!modal) return;
  modal.classList.add('open');
  await _refreshCollectionShareModal();
}

function closeCollectionShareModal() {
  document.getElementById('collectionShareModal')?.classList.remove('open');
}

async function _refreshCollectionShareModal() {
  // My shares
  try {
    _collectionShares = await apiFetch('/collection/shares');
  } catch (_) {
    _collectionShares = [];
  }
  _renderCollectionShareList();
  _renderSharedWithMe();
}

function _renderCollectionShareList() {
  const listEl = document.getElementById('collectionShareList');
  if (!listEl) return;
  if (!_collectionShares.length) {
    listEl.innerHTML = '<p style="font-size:0.83rem;color:var(--text3);margin:0">Not sharing with anyone yet.</p>';
    return;
  }
  listEl.innerHTML = _collectionShares.map(s => `
    <div class="collab-row">
      <span class="collab-email">${escapeHtml(s.email)}</span>
      <button class="btn btn-ghost btn-sm" onclick="removeCollectionShare(${s.id})" title="Revoke access" style="color:var(--red);padding:2px 6px">✕</button>
    </div>
  `).join('');
}

function _renderSharedWithMe() {
  const el = document.getElementById('collectionSharedWithMe');
  if (!el) return;
  const sc = typeof sharedCollections !== 'undefined' ? sharedCollections : [];
  if (!sc.length) {
    el.innerHTML = '<p style="font-size:0.83rem;color:var(--text3);margin:0">No one has shared their collection with you yet.</p>';
    return;
  }
  el.innerHTML = sc.map(s => {
    const count = (s.cards || []).length;
    const uniqueNames = new Set((s.cards || []).map(c => c.name)).size;
    return `
      <div class="collab-row" style="cursor:pointer" onclick="viewSharedCollection(${s.ownerId})">
        <span class="collab-email">${escapeHtml(s.ownerEmail)}</span>
        <span style="font-size:0.75rem;color:var(--text3);white-space:nowrap">${uniqueNames.toLocaleString()} unique · ${count.toLocaleString()} cards</span>
        <span style="font-size:0.78rem;color:var(--teal);margin-left:4px">View →</span>
      </div>`;
  }).join('');
}


async function addCollectionShare() {
  const input = document.getElementById('collectionShareEmail');
  const errEl = document.getElementById('collectionShareError');
  const email = (input?.value || '').trim().toLowerCase();
  if (!email) return;
  if (errEl) errEl.textContent = '';
  try {
    await apiPostJson('/collection/shares', { email });
    if (input) input.value = '';
    showNotif(`Shared collection with ${email}`);
    await _refreshCollectionShareModal();
  } catch (e) {
    if (errEl) errEl.textContent = e.message || 'Could not share collection';
  }
}

async function removeCollectionShare(viewerId) {
  const errEl = document.getElementById('collectionShareError');
  if (errEl) errEl.textContent = '';
  try {
    await apiDelete('/collection/shares/' + viewerId);
    showNotif('Collection share removed');
    await _refreshCollectionShareModal();
  } catch (e) {
    if (errEl) errEl.textContent = e.message || 'Could not remove share';
  }
}

// Keep old name for backward compat (called from state.js and ui.js on load/tab switch)
async function renderCollectionSharePanel() { /* no-op — panel moved to modal */ }
