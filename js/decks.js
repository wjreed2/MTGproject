// Deck builder tab

// ── Deck options dropdown ─────────────────────────────────────────────────────

function toggleDeckOptionsDropdown() {
  document.getElementById('deckOptionsDropdown')?.classList.toggle('open');
}

function toggleDeckValidTooltip() {
  document.getElementById('deckValidBadge')?.classList.toggle('open');
}

function toggleDeckGameChangerTooltip() {
  document.getElementById('deckGameChangerBadge')?.classList.toggle('open');
}

// ⓘ badge next to the deck title — format, value, and game changers live here
// now (the header pills and the standalone GC badge are retired from view).
function toggleDeckInfoTooltip() {
  const badge = document.getElementById('deckInfoBadge');
  if (!badge) return;
  if (!badge.classList.contains('open')) _renderDeckInfoTooltip();
  badge.classList.toggle('open');
}

/** 'TCG' or 'CK' — whichever vendor Settings → Displayed price source selects. */
function _primaryVendorLabel() {
  const v = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  return v === 'ck' ? 'CK' : 'TCG';
}

/**
 * Deck total in the vendor the card badges are showing. Same finish rule as a badge:
 * the card's own finish, falling back to non-foil when the foil price is missing.
 */
function _deckPrimaryValue(cards) {
  const primary = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  return (cards || []).reduce((sum, c) => {
    const unit = typeof getPrimaryPriceForCard === 'function'
      ? getPrimaryPriceForCard(c, primary)
      : (Number(c?.priceTCG) || 0);
    return sum + (Number(unit) || 0) * (Number(c?.qty) || 1);
  }, 0);
}

function _renderDeckInfoTooltip() {
  const tip = document.getElementById('deckInfoTooltip');
  const deck = getActiveDeck();
  if (!tip || !deck) return;
  const totalValue = _deckPrimaryValue(deck.cards);
  const gcFormat = _isCommanderFormatForGameChangers(deck);
  const gcEntries = gcFormat && _gameChangerOracleIds ? _deckGameChangerEntries(deck) : null;
  const gcCount = gcEntries ? gcEntries.length : (gcFormat ? '…' : '—');
  const gcRows = (gcEntries && gcEntries.length) ? gcEntries.map(c => {
    const safe = (c.name || '').replace(/'/g, "\\'");
    return `<div class="deck-gc-row deck-gc-row-link" onclick="jumpToDeckIssue('${safe}')">
      <span class="deck-gc-row-name">${escapeHtml(c.name)}</span>
      <span style="color:var(--text3);font-size:0.7rem">view</span>
    </div>`;
  }).join('') : '';
  tip.innerHTML = `
    <div class="deck-info-row"><span class="deck-info-label">Format</span><span>${escapeHtml(deck.format || '—')}</span></div>
    <div class="deck-info-row"><span class="deck-info-label">Value (${_primaryVendorLabel()})</span><span>$${totalValue.toFixed(2)}</span></div>
    <div class="deck-info-row"><span class="deck-info-label">Game changers</span><span>${gcCount}</span></div>
    ${gcRows}`;
}

document.addEventListener('click', e => {
  const btn = document.getElementById('deckOptionsBtn');
  const menu = document.getElementById('deckOptionsDropdown');
  if (menu && btn && !btn.contains(e.target) && !menu.contains(e.target)) {
    menu.classList.remove('open');
  }

  const badge = document.getElementById('deckValidBadge');
  if (badge && !badge.contains(e.target)) {
    badge.classList.remove('open');
  }

  const gcBadge = document.getElementById('deckGameChangerBadge');
  if (gcBadge && !gcBadge.contains(e.target)) {
    gcBadge.classList.remove('open');
  }

  const infoBadge = document.getElementById('deckInfoBadge');
  if (infoBadge && !infoBadge.contains(e.target)) {
    infoBadge.classList.remove('open');
  }
});

// ── Validation ────────────────────────────────────────────────────────────────

const FORMAT_RULES = {
  'Standard':    { min: 60, max: null,  singleton: false },
  'Pioneer':     { min: 60, max: null,  singleton: false },
  'Modern':      { min: 60, max: null,  singleton: false },
  'Legacy':      { min: 60, max: null,  singleton: false },
  'Vintage':     { min: 60, max: null,  singleton: false },
  'Commander':   { min: 100, max: 100,  singleton: true  },
  'Brawl':       { min: 60,  max: 60,   singleton: true  },
  'Oathbreaker': { min: 60,  max: 60,   singleton: true  },
  'Pauper':      { min: 60,  max: null,  singleton: false },
  'Draft':       { min: 40,  max: null,  singleton: false },
  'Sealed':      { min: 40,  max: null,  singleton: false },
};

/** Change-format modal: { step: 1|2, deckId, pendingFormat? } */
let _changeDeckFormatFlow = null;

function _isCommanderFormatName(fmt) {
  return fmt === 'Commander' || fmt === 'Brawl' || fmt === 'Oathbreaker';
}

function _typeLineOfDeckCard(c) {
  return typeof resolveCardTypeLine === 'function'
    ? resolveCardTypeLine(c)
    : String(c?.type || c?.typeLine || c?.type_line || '');
}

function _deckCardEligibleCommander(c, format) {
  const tl = _typeLineOfDeckCard(c);
  if (!/legendary/i.test(tl)) return false;
  if (format === 'Oathbreaker') return /planeswalker/i.test(tl);
  return /creature/i.test(tl) || /planeswalker/i.test(tl);
}

function _commanderCandidatesFromDeck(deck, format) {
  if (!_isCommanderFormatName(format)) return [];
  return (deck.cards || []).filter(c => _deckCardEligibleCommander(c, format));
}

function _stripCommanderFlags(deck) {
  (deck.cards || []).forEach(c => { if (c && 'isCommander' in c) delete c.isCommander; });
}

function _clearDeckCommanderMetadata(deck) {
  deck.commander = null;
  deck.commanderColorIdentity = [];
  deck.commanderImage = null;
  _stripCommanderFlags(deck);
}

function _setDeckCommanderByInventoryKey(deck, key) {
  _stripCommanderFlags(deck);
  const c = (deck.cards || []).find(x => getCardInventoryKey(x) === key);
  if (!c) return false;
  c.isCommander = true;
  deck.commander = c.name;
  deck.commanderColorIdentity = sortColorsWUBRG(c.colorIdentity || []);
  deck.commanderImage = c.imageLarge || c.image || null;
  return true;
}

function _commanderStillValid(deck, newFormat) {
  if (!_isCommanderFormatName(newFormat)) return false;
  let cur = (deck.cards || []).find(c => c.isCommander);
  if (!cur && deck.commander) {
    const want = _normalizeCommanderNameKey(deck.commander);
    cur = (deck.cards || []).find(c => _normalizeCommanderNameKey(c.name) === want);
  }
  return !!(cur && _deckCardEligibleCommander(cur, newFormat));
}

/** Compare commander / deck card names ignoring case, trim, DFC `//` front face, and curly quotes. */
function _normalizeCommanderNameKey(name) {
  return String(name || '')
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .split('//')[0]
    .replace(/\u2212/g, '-')
    .trim()
    .toLowerCase();
}

function _ensureCommanderFlagOnCard(deck) {
  let cur = (deck.cards || []).find(c => c.isCommander);
  if (!cur && deck.commander) {
    const want = _normalizeCommanderNameKey(deck.commander);
    cur = (deck.cards || []).find(c => _normalizeCommanderNameKey(c.name) === want);
  }
  if (cur) cur.isCommander = true;
}

/**
 * Reliable commander for EDHREC-style queries: `deck.commander` name wins over a lone stale
 * `isCommander` tag; DFC/adventure names match on front face; partners merge color identity.
 */
function _resolveCommanderContextForEdhrec(deck) {
  if (!deck || !Array.isArray(deck.cards)) return null;
  _ensureCommanderFlagOnCard(deck);
  const cards = deck.cards;
  let tagged = cards.filter(c => c.isCommander);
  const seen = new Set();
  tagged = tagged.filter(c => {
    const k = String(c.scryfallId || '').toLowerCase() || _normalizeCommanderNameKey(c.name);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (tagged.length >= 2) {
    const displayName = tagged.map(c => String(c.name || '').split('//')[0].trim()).join(' · ');
    const ciSet = new Set();
    tagged.forEach(c => (c.colorIdentity || c.colors || []).forEach(col => ciSet.add(col)));
    let colors = sortColorsWUBRG([...ciSet]);
    if (!colors.length) colors = deck.commanderColorIdentity || [];
    return { primary: tagged[0], tagged, displayName, colors };
  }

  const want = String(deck.commander || '').trim() ? _normalizeCommanderNameKey(deck.commander) : '';
  const namePrimary = want ? cards.find(c => _normalizeCommanderNameKey(c.name) === want) : null;
  const primary = namePrimary || tagged[0] || null;
  const displayName = primary?.name || (String(deck.commander || '').trim() || null);
  const ciSet = new Set();
  (primary ? [primary] : tagged).forEach(c => {
    if (!c) return;
    (c.colorIdentity || c.colors || []).forEach(col => ciSet.add(col));
  });
  let colors = sortColorsWUBRG([...ciSet]);
  if (!colors.length) colors = deck.commanderColorIdentity || [];
  return { primary, tagged, displayName, colors };
}

function _formatSelectOrder() {
  const preferred = ['Commander', 'Standard', 'Modern', 'Pioneer', 'Legacy', 'Vintage', 'Pauper', 'Draft', 'Sealed', 'Brawl', 'Oathbreaker'];
  const keys = new Set(Object.keys(FORMAT_RULES));
  const out = [];
  for (const p of preferred) {
    if (keys.has(p)) {
      out.push(p);
      keys.delete(p);
    }
  }
  for (const k of [...keys].sort()) out.push(k);
  return out;
}

function _populateChangeDeckFormatSelect(deck) {
  const sel = document.getElementById('changeDeckFormatSelect');
  if (!sel) return;
  sel.innerHTML = '';
  if (deck.format && !FORMAT_RULES[deck.format]) {
    const o = document.createElement('option');
    o.value = deck.format;
    o.textContent = deck.format;
    sel.appendChild(o);
  }
  for (const fmt of _formatSelectOrder()) {
    const o = document.createElement('option');
    o.value = fmt;
    o.textContent = fmt;
    sel.appendChild(o);
  }
  if (deck.format) sel.value = deck.format;
}

function _populateCommanderSelectFromCandidates(sel, candidates) {
  if (!sel) return;
  sel.innerHTML = '';
  const ph = document.createElement('option');
  ph.value = '';
  ph.textContent = 'Choose a commander from this deck…';
  sel.appendChild(ph);
  for (const c of candidates) {
    const opt = document.createElement('option');
    opt.value = getCardInventoryKey(c);
    const set = c.set ? String(c.set).toUpperCase() : '';
    const num = c.number || '';
    opt.textContent = `${c.name}${set ? ` · ${set}` : ''}${num ? ` #${num}` : ''}`;
    sel.appendChild(opt);
  }
}

function _cdfDeckOrAbort() {
  const deck = getActiveDeck();
  if (!deck || !_changeDeckFormatFlow || deck.id !== _changeDeckFormatFlow.deckId) return null;
  return deck;
}

function changeDeckFormatGoBack() {
  if (!_changeDeckFormatFlow || _changeDeckFormatFlow.step !== 2) return;
  _changeDeckFormatFlow.step = 1;
  _changeDeckFormatFlow.pendingFormat = null;
  const s1 = document.getElementById('changeDeckFormatStep1');
  const s2 = document.getElementById('changeDeckFormatStep2');
  const back = document.getElementById('changeDeckFormatBackBtn');
  const prim = document.getElementById('changeDeckFormatPrimaryBtn');
  if (s1) s1.style.display = '';
  if (s2) s2.style.display = 'none';
  if (back) back.style.display = 'none';
  if (prim) prim.textContent = 'Continue';
}

function closeChangeDeckFormatModal() {
  document.getElementById('changeDeckFormatModal')?.classList.remove('open');
  _changeDeckFormatFlow = null;
  const s1 = document.getElementById('changeDeckFormatStep1');
  const s2 = document.getElementById('changeDeckFormatStep2');
  const back = document.getElementById('changeDeckFormatBackBtn');
  const prim = document.getElementById('changeDeckFormatPrimaryBtn');
  if (s1) s1.style.display = '';
  if (s2) s2.style.display = 'none';
  if (back) back.style.display = 'none';
  if (prim) prim.textContent = 'Continue';
}

function openChangeDeckFormatModal() {
  if (activeDeckIsShared) return;
  const deck = getActiveDeck();
  if (!deck) return;
  _populateChangeDeckFormatSelect(deck);
  _changeDeckFormatFlow = { step: 1, deckId: deck.id };
  const s1 = document.getElementById('changeDeckFormatStep1');
  const s2 = document.getElementById('changeDeckFormatStep2');
  const back = document.getElementById('changeDeckFormatBackBtn');
  const prim = document.getElementById('changeDeckFormatPrimaryBtn');
  if (s1) s1.style.display = '';
  if (s2) s2.style.display = 'none';
  if (back) back.style.display = 'none';
  if (prim) prim.textContent = 'Continue';
  document.getElementById('changeDeckFormatModal')?.classList.add('open');
}

function _cdfTryApplyFormatStep1(deck, next) {
  if (!FORMAT_RULES[next] && deck.format !== next) {
    showNotif('Choose a supported format', true);
    return;
  }

  if (next === deck.format) {
    if (!_isCommanderFormatName(next)) {
      closeChangeDeckFormatModal();
      return;
    }
    if (_commanderStillValid(deck, next)) {
      closeChangeDeckFormatModal();
      return;
    }
  }

  if (!_isCommanderFormatName(next)) {
    _clearDeckCommanderMetadata(deck);
    deck.format = next;
    saveActiveDeck(deck);
    renderActiveDeck();
    showNotif(`Deck format set to ${next}`);
    closeChangeDeckFormatModal();
    return;
  }

  const candidates = _commanderCandidatesFromDeck(deck, next);
  if (candidates.length === 0) {
    showNotif(
      next === 'Oathbreaker'
        ? 'Add a legendary planeswalker to this deck first.'
        : 'Add a legendary creature or planeswalker to this deck first.',
      true,
    );
    return;
  }

  if (next !== deck.format && _isCommanderFormatName(deck.format) && _commanderStillValid(deck, next)) {
    deck.format = next;
    _ensureCommanderFlagOnCard(deck);
    saveActiveDeck(deck);
    renderActiveDeck();
    showNotif(`Deck format set to ${next}`);
    closeChangeDeckFormatModal();
    return;
  }

  if (candidates.length === 1) {
    deck.format = next;
    if (!_setDeckCommanderByInventoryKey(deck, getCardInventoryKey(candidates[0]))) {
      showNotif('Could not set commander', true);
      return;
    }
    saveActiveDeck(deck);
    renderActiveDeck();
    showNotif(`Deck format set to ${next}`);
    closeChangeDeckFormatModal();
    return;
  }

  _changeDeckFormatFlow.step = 2;
  _changeDeckFormatFlow.pendingFormat = next;
  const cmdSel = document.getElementById('changeDeckCommanderSelect');
  _populateCommanderSelectFromCandidates(cmdSel, candidates);
  document.getElementById('changeDeckFormatStep1').style.display = 'none';
  document.getElementById('changeDeckFormatStep2').style.display = '';
  document.getElementById('changeDeckFormatBackBtn').style.display = '';
  document.getElementById('changeDeckFormatPrimaryBtn').textContent = 'Save format';
}

function changeDeckFormatPrimaryAction() {
  const deck = _cdfDeckOrAbort();
  if (!deck) return;
  const flow = _changeDeckFormatFlow;
  const selFmt = document.getElementById('changeDeckFormatSelect');
  const next = selFmt?.value;
  if (!next) {
    showNotif('Choose a format', true);
    return;
  }

  if (flow.step === 1) {
    _cdfTryApplyFormatStep1(deck, next);
    return;
  }

  const cmdSel = document.getElementById('changeDeckCommanderSelect');
  const key = cmdSel?.value;
  if (!key) {
    showNotif('Choose a commander from the list', true);
    return;
  }
  const pending = flow.pendingFormat;
  if (!pending || !_isCommanderFormatName(pending)) {
    closeChangeDeckFormatModal();
    return;
  }
  deck.format = pending;
  if (!_setDeckCommanderByInventoryKey(deck, key)) {
    showNotif('Could not apply commander', true);
    return;
  }
  saveActiveDeck(deck);
  renderActiveDeck();
  showNotif(`Deck format set to ${deck.format}`);
  closeChangeDeckFormatModal();
}

// Vintage restricted — max 1 copy
const VINTAGE_RESTRICTED = new Set([
  'Ancestral Recall','Balance','Black Lotus','Brainstorm','Chain of Vapor',
  'Chalice of the Void','Channel','Demonic Consultation','Demonic Tutor',
  'Dig Through Time','Fastbond','Flash','Flooded Strand','Gitaxian Probe',
  'Gush','Imperial Seal','Karn, the Great Creator','Library of Alexandria',
  'Lotus Petal','Mana Crypt','Mana Vault','Memory Jar','Mental Misstep',
  'Merchant Scroll','Mind\'s Desire','Monastery Mentor','Mox Emerald','Mox Jet',
  'Mox Pearl','Mox Ruby','Mox Sapphire','Mox Opal','Mystical Tutor',
  'Necropotence','Ponder','Sol Ring','Strip Mine','Strip Mine',
  'Time Vault','Time Walk','Timetwister','Tinker','Tolarian Academy',
  'Treasure Cruise','Trinisphere','Vampiric Tutor','Wheel of Fortune',
  'Windfall','Yawgmoth\'s Will',
]);

const BANNED = {
  standard: new Set([
    // Current Standard banned as of 2025
    'Geological Appraiser','Paradox Engine','Smuggler\'s Copter',
    'Leyline of the Guildpact',
  ]),
  pioneer: new Set([
    'Balustrade Spy','Bloodstained Mire','Felidar Guardian','Field of the Dead',
    'Flooded Strand','Inverter of Truth','Kethis, the Hidden Hand','Leyline of Abundance',
    'Lurrus of the Dream-Den','Nexus of Fate','Oko, Thief of Crowns',
    'Once Upon a Time','Polluted Delta','Smuggler\'s Copter','Teferi, Time Raveler',
    'Undercity Informer','Underworld Breach','Veil of Summer','Violent Outburst',
    'Walking Ballista','Wilderness Reclamation','Windswept Heath','Wooded Foothills',
  ]),
  modern: new Set([
    'Arcum\'s Astrolabe','Birthing Pod','Blazing Shoal','Bloodbraid Elf',
    'Chrome Mox','Cloudpost','Dark Depths','Deathrite Shaman','Dig Through Time',
    'Dread Return','Eye of Ugin','Gitaxian Probe','Glimpse of Nature',
    'Golgari Grave-Troll','Great Furnace','Green Sun\'s Zenith',
    'Hogaak, Arisen Necropolis','Hypergenesis','Krark-Clan Ironworks',
    'Mental Misstep','Mox Opal','Mycosynth Lattice','Once Upon a Time',
    'Punishing Fire','Rite of Flame','Seat of the Synod','Second Sunrise',
    'Sensei\'s Divining Top','Skullclamp','Splinter Twin','Summer Bloom',
    'Tree of Tales','Treasure Cruise','Umezawa\'s Jitte','Vault of Whispers',
    'Ancient Den',
  ]),
  legacy: new Set([
    'Ancestral Recall','Balance','Bazaar of Baghdad','Black Lotus',
    'Channel','Chaos Orb','Deathrite Shaman','Demonic Consultation','Dig Through Time',
    'Dreadhorde Arcanist','Earthcraft','Falling Star','Fastbond','Flash',
    'Frantic Search','Gitaxian Probe','Goblin Recruiter','Gush','Hermit Druid',
    'Imperial Seal','Library of Alexandria','Lurrus of the Dream-Den',
    'Mana Crypt','Mana Drain','Memory Jar','Mental Misstep','Mind Twist',
    'Mind\'s Desire','Mishra\'s Workshop','Monastery Mentor','Mox Emerald',
    'Mox Jet','Mox Pearl','Mox Ruby','Mox Sapphire','Mystical Tutor',
    'Necropotence','Oath of Druids','Oko, Thief of Crowns','Ragavan, Nimble Pilferer',
    'Sensei\'s Divining Top','Skullclamp','Sol Ring','Strip Mine',
    'Survival of the Fittest','Time Vault','Time Walk','Timetwister',
    'Tinker','Tolarian Academy','Treasure Cruise','Veil of Summer',
    'Wheel of Fortune','Windfall','Wrenn and Six','Yawgmoth\'s Bargain',
    'Yawgmoth\'s Will','Zirda, the Dawnwaker',
  ]),
  vintage: new Set([
    // Full bans (restricted is handled separately)
    'Chaos Orb','Falling Star','Lurrus of the Dream-Den','Shahrazad',
    'Ancestral Recall', // restricted but listing full bans here
  ]),
  commander: new Set([
    'Ancestral Recall','Balance','Biorhythm','Black Lotus',
    'Braids, Cabal Minion','Channel','Chaos Orb','Coalition Victory',
    'Dockside Extortionist','Emrakul, the Aeons Torn','Erayo, Soratami Ascendant',
    'Falling Star','Fastbond','Flash','Gifts Ungiven','Griselbrand',
    'Hullbreacher','Iona, Shield of Emeria','Karakas',
    'Leovold, Emissary of Trest','Library of Alexandria','Limited Resources',
    'Lutri, the Spellchaser','Mana Crypt','Mox Emerald','Mox Jet',
    'Mox Pearl','Mox Ruby','Mox Sapphire','Nadu, Winged Wisdom',
    'Panoptic Mirror','Primeval Titan','Prophet of Kruphix',
    'Recurring Nightmare','Rofellos, Llanowar Emissary','Sundering Titan',
    'Sway of the Stars','Sylvan Primordial','Time Vault','Time Walk',
    'Tinker','Tolarian Academy','Trade Secrets','Upheaval','Worldfire',
    'Yawgmoth\'s Bargain',
  ]),
  brawl: new Set([
    'Oko, Thief of Crowns','Sorcerous Spyglass',
  ]),
  pauper: new Set([
    'Arcum\'s Astrolabe','Atog','Bonder\'s Ornament','Chatterstorm',
    'Cloud of Faeries','Cloudpost','Cranial Plating','Daze',
    'Empty the Warrens','Expedition Map','Frantic Search',
    'Gitaxian Probe','Grapeshot','High Tide','Hymn to Tourach',
    'Invigorate','Pauper Monarch','Peregrine Drake','Prophetic Prism',
    'Sinkhole','Temporal Fissure','Treasure Cruise',
  ]),
};

const BASIC_LANDS = new Set([
  'Plains','Island','Swamp','Mountain','Forest',
  'Snow-Covered Plains','Snow-Covered Island','Snow-Covered Swamp',
  'Snow-Covered Mountain','Snow-Covered Forest','Wastes',
]);

function validateDeck(deck) {
  const issues = []; // { severity: 'error'|'warning', msg, cardName? }
  const fmt = deck.format || '';
  const fmtKey = fmt.toLowerCase();
  const rules = FORMAT_RULES[fmt];
  const total = deck.cards.reduce((s, c) => s + c.qty, 0);

  // ── Card count ────────────────────────────────────────────────────────────
  if (rules) {
    if (total < rules.min) {
      issues.push({ severity: 'error', msg: `Too few cards: ${total} / ${rules.min} required` });
    } else if (rules.max && total > rules.max) {
      issues.push({ severity: 'error', msg: `Too many cards: ${total} / ${rules.max} allowed` });
    }
  }

  // ── Duplicate checks ──────────────────────────────────────────────────────
  const isSingleton = rules?.singleton || false;
  const nameCounts = {};
  deck.cards.forEach(c => {
    if (BASIC_LANDS.has(c.name)) return; // basics always ok
    nameCounts[c.name] = (nameCounts[c.name] || 0) + c.qty;
  });

  if (isSingleton) {
    Object.entries(nameCounts).forEach(([name, qty]) => {
      if (qty > 1) {
        issues.push({
          severity: 'error', cardName: name, fix: 'duplicate', targetQty: 1,
          msg: `${name}: only 1 copy allowed in ${fmt} (found ${qty})`,
        });
      }
    });
  } else if (fmtKey === 'vintage') {
    // Vintage: restricted cards limited to 1
    Object.entries(nameCounts).forEach(([name, qty]) => {
      if (VINTAGE_RESTRICTED.has(name) && qty > 1) {
        issues.push({
          severity: 'error', cardName: name, fix: 'duplicate', targetQty: 1,
          msg: `${name} is Restricted in Vintage — max 1 copy (found ${qty})`,
        });
      } else if (qty > 4) {
        issues.push({
          severity: 'error', cardName: name, fix: 'duplicate', targetQty: 4,
          msg: `${name}: max 4 copies allowed (found ${qty})`,
        });
      }
    });
  } else {
    Object.entries(nameCounts).forEach(([name, qty]) => {
      if (qty > 4) {
        issues.push({
          severity: 'error', cardName: name, fix: 'duplicate', targetQty: 4,
          msg: `${name}: max 4 copies allowed (found ${qty})`,
        });
      }
    });
  }

  // ── Banned cards ──────────────────────────────────────────────────────────
  const banList = BANNED[fmtKey];
  if (banList) {
    deck.cards.forEach(c => {
      if (banList.has(c.name))
        issues.push({ severity: 'error', cardName: c.name, msg: `${c.name} is banned in ${fmt}` });
    });
  }
  // Vintage: also flag restricted cards if appearing as ban-level (full bans)
  if (fmtKey === 'vintage') {
    deck.cards.forEach(c => {
      if (BANNED.vintage.has(c.name) && c.name !== 'Ancestral Recall') // Ancestral Recall is restricted not banned outright in Vintage (except the set banned above)
        issues.push({ severity: 'error', cardName: c.name, msg: `${c.name} is banned in Vintage` });
    });
  }

  // ── Commander-specific ────────────────────────────────────────────────────
  const isCommanderFmt = fmt === 'Commander' || fmt === 'Brawl' || fmt === 'Oathbreaker';
  if (isCommanderFmt) {
    if (deck.commander) {
      const cmdInDeck = deck.cards.some(c =>
        c.name.toLowerCase() === deck.commander.toLowerCase() || c.isCommander
      );
      if (!cmdInDeck) issues.push({ severity: 'warning', msg: `Commander "${deck.commander}" not found in deck list` });

      // Color identity check
      if (deck.commanderColorIdentity !== undefined) {
        const cmdCI = new Set(deck.commanderColorIdentity);
        // Allowed basic lands per color
        const basicLandColors = { Plains:'W', Island:'U', Swamp:'B', Mountain:'R', Forest:'G',
          'Snow-Covered Plains':'W','Snow-Covered Island':'U','Snow-Covered Swamp':'B',
          'Snow-Covered Mountain':'R','Snow-Covered Forest':'G' };
        const violations = [];
        deck.cards.forEach(c => {
          if (c.name === deck.commander || c.isCommander) return;
          if (c.name === 'Wastes') return; // colorless basic, always ok
          // Check basic lands match color identity
          if (basicLandColors[c.name]) {
            if (!cmdCI.has(basicLandColors[c.name]))
              violations.push({ name: c.name, ci: [basicLandColors[c.name]] });
            return;
          }
          if (BASIC_LANDS.has(c.name)) return;
          const cardCI = c.colorIdentity || [];
          const bad = cardCI.filter(col => !cmdCI.has(col));
          if (bad.length) violations.push({ name: c.name, ci: cardCI, bad });
        });
        if (violations.length > 0) {
          const shown = violations.slice(0, 3);
          const extra = violations.length > 3 ? ` +${violations.length - 3} more` : '';
          shown.forEach(v => {
            issues.push({
              severity: 'error',
              cardName: v.name,
              fix: 'color_identity',
              msg: `${v.name} [{${(v.ci || []).join('')}}] is outside ${deck.commander}'s color identity [{${[...cmdCI].join('') || '∅'}}]`,
            });
          });
          if (extra) issues.push({ severity: 'error', msg: `…and ${violations.length - 3} more color identity violation${violations.length - 3 > 1 ? 's' : ''}` });
        }
      }
    } else {
      issues.push({ severity: 'warning', msg: `No commander set for ${fmt} deck` });
    }
  }

  // ── Format-specific land/set warnings ────────────────────────────────────
  if (fmt === 'Pauper') {
    deck.cards.forEach(c => {
      if (c.rarity && c.rarity !== 'common' && !BASIC_LANDS.has(c.name))
        issues.push({ severity: 'error', cardName: c.name, msg: `${c.name} is not common (Pauper only allows commons)` });
    });
  }

  return issues;
}

function _deckValidationErrorNameSet(deck) {
  const names = new Set();
  if (!deck) return names;
  for (const issue of validateDeck(deck)) {
    if (issue.severity === 'error' && issue.cardName)
      names.add(String(issue.cardName).toLowerCase());
  }
  return names;
}

function _deckCardValidationClass(c, errorNames) {
  if (!errorNames?.size) return '';
  return errorNames.has(String(c?.name || '').toLowerCase()) ? ' has-validation-error' : '';
}

/** Inline SVG for deck validity badges — avoids UTF-8 symbol corruption in minified bundle. */
function _deckValidIconSvg(kind) {
  if (kind === 'ok') {
    return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6"/></svg>';
  }
  if (kind === 'error') {
    // An exclamation, not an ✕: a red ✕ in a circle beside the deck title read as
    // "close" or "delete" rather than "this deck has problems".
    return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="8" y1="3.5" x2="8" y2="9.2"/><circle cx="8" cy="12.4" r="0.6" fill="currentColor" stroke="none"/></svg>';
  }
  return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.2l5.5 9.4H2.5z"/><line x1="8" y1="7" x2="8" y2="10"/><circle cx="8" cy="12.1" r="0.55" fill="currentColor" stroke="none"/></svg>';
}

function _validIssueSummary(nErr, nWarn) {
  const parts = [];
  if (nErr) parts.push(`${nErr} problem${nErr === 1 ? '' : 's'}`);
  if (nWarn) parts.push(`${nWarn} warning${nWarn === 1 ? '' : 's'}`);
  return parts.join(', ') || 'No issues';
}

function renderDeckValidation(deck) {
  const badge = document.getElementById('deckValidBadge');
  const panel = document.getElementById('deckValidationPanel');
  if (!badge) return;
  if (panel) panel.innerHTML = '';

  const issues = validateDeck(deck);
  const errors   = issues.filter(i => i.severity === 'error');
  const warnings = issues.filter(i => i.severity === 'warning');

  if (issues.length === 0) {
    badge.innerHTML = `<span class="deck-valid-circle deck-valid-ok" title="Deck is valid" aria-label="Deck is valid">${_deckValidIconSvg('ok')}</span>`;
    return;
  }

  const hasErrors = errors.length > 0;
  const circleClass = hasErrors ? 'deck-valid-error' : 'deck-valid-warn';
  const circleIcon  = _deckValidIconSvg(hasErrors ? 'error' : 'warn');

  window.__deckValidationIssues = issues;
  const rows = issues.map((i, idx) => {
    const clickable = !!(i.fix || i.cardName);
    const hint = i.fix
      ? '<span style="color:var(--teal);font-size:0.7rem"> · fix</span>'
      : (i.cardName ? '<span style="color:var(--teal);font-size:0.7rem"> · view</span>' : '');
    return `
    <div class="deck-valid-row${clickable ? ' deck-valid-row-link' : ''}" data-issue-idx="${idx}"${clickable ? ` onclick="handleDeckValidationClick(${idx})"` : ''}>
      <span class="deck-valid-row-icon" style="color:${i.severity === 'error' ? 'var(--red)' : 'var(--gold)'}">${_deckValidIconSvg(i.severity === 'error' ? 'error' : 'warn')}</span>
      <span>${escapeHtml(i.msg)}${hint}</span>
    </div>`;
  }).join('');

  badge.innerHTML = `
    <span class="deck-valid-circle ${circleClass}" role="button" tabindex="0" onclick="toggleDeckValidTooltip()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleDeckValidTooltip()}" title="${_validIssueSummary(errors.length, warnings.length)} — click to view" aria-label="${_validIssueSummary(errors.length, warnings.length)}">${circleIcon}</span>
    <div class="deck-valid-tooltip">${rows}</div>`;
}

function handleDeckValidationClick(index) {
  const issue = (window.__deckValidationIssues || [])[index];
  if (!issue) return;
  if (issue.fix && !activeDeckIsShared) {
    applyDeckValidationFix(issue);
    return;
  }
  if (issue.cardName) jumpToDeckIssue(issue.cardName);
}

function _trimDeckCardsByName(deck, cardName, targetQty) {
  const key = String(cardName || '').toLowerCase();
  const indices = [];
  for (let i = 0; i < deck.cards.length; i++) {
    if ((deck.cards[i].name || '').toLowerCase() === key) indices.push(i);
  }
  let remaining = Math.max(0, targetQty);
  const removeIdx = [];
  for (const i of indices) {
    const c = deck.cards[i];
    const q = c.qty || 1;
    if (remaining <= 0) {
      removeIdx.push(i);
      continue;
    }
    if (q <= remaining) {
      remaining -= q;
    } else {
      c.qty = remaining;
      recordDeckEvent('qty_change', c);
      remaining = 0;
    }
  }
  for (let r = removeIdx.length - 1; r >= 0; r--) {
    const i = removeIdx[r];
    recordDeckEvent('remove', deck.cards[i]);
    deck.cards.splice(i, 1);
  }
}

function _removeCardByNameFromAllDeckZones(deck, cardName) {
  const key = String(cardName || '').toLowerCase();
  const isMatch = c => (c.name || '').toLowerCase() === key;
  const cmd = (deck.commander || '').toLowerCase();

  deck.cards = deck.cards.filter(c => {
    if (!isMatch(c)) return true;
    if (cmd && (c.name || '').toLowerCase() === cmd) return true;
    recordDeckEvent('remove', c);
    return false;
  });

  const mb = _deckMaybeBoard(deck);
  for (let i = mb.length - 1; i >= 0; i--) {
    if (!isMatch(mb[i])) continue;
    recordDeckEvent('remove_sb', mb[i]);
    mb.splice(i, 1);
  }

  if (_deckMatchSideboardEnabled(deck)) {
    const sb = _deckMatchSideboard(deck);
    for (let i = sb.length - 1; i >= 0; i--) {
      if (!isMatch(sb[i])) continue;
      recordDeckEvent('remove_sb', sb[i]);
      sb.splice(i, 1);
    }
  }
}

function applyDeckValidationFix(issue) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared || !issue?.cardName) return;

  if (issue.fix === 'color_identity') {
    _removeCardByNameFromAllDeckZones(deck, issue.cardName);
    saveActiveDeck(deck);
    renderActiveDeck();
    showNotif(`Removed ${issue.cardName} (outside color identity)`);
    return;
  }

  if (issue.fix === 'duplicate') {
    const target = issue.targetQty ?? 1;
    _trimDeckCardsByName(deck, issue.cardName, target);
    saveActiveDeck(deck);
    renderActiveDeck();
    scheduleEDHRECRefresh();
    showNotif(`Set ${issue.cardName} to ${target} cop${target === 1 ? 'y' : 'ies'}`);
  }
}

function jumpToDeckIssue(cardName) {
  const deck = getActiveDeck();
  if (!deck) return;
  const hit = (deck.cards || []).find(c => (c.name || '').toLowerCase() === String(cardName || '').toLowerCase());
  if (!hit) return;
  openCardDetail(hit.uid || hit.scryfallId, 'deck');
}

// ── Commander game changers (Scryfall is:gamechanger) ─────────────────────────

const _COMMANDER_FMTS_WITH_GC = new Set(['Commander', 'Brawl', 'Oathbreaker']);
let _gameChangerOracleIds = null; // Set<string> | null
let _gameChangerNames = null;
let _gameChangerLoadPromise = null;

function _isCommanderFormatForGameChangers(deck) {
  return _COMMANDER_FMTS_WITH_GC.has(deck?.format || '');
}

async function ensureGameChangerIndex() {
  if (_gameChangerOracleIds) return;
  if (!_gameChangerLoadPromise) {
    _gameChangerLoadPromise = (async () => {
      const data = await apiFetch('/scryfall/game-changers');
      _gameChangerOracleIds = new Set((data.oracleIds || []).map(id => String(id).toLowerCase()));
      _gameChangerNames = new Set((data.names || []).map(n => String(n).toLowerCase()));
    })().catch(err => {
      _gameChangerLoadPromise = null;
      throw err;
    });
  }
  await _gameChangerLoadPromise;
}

function _gameChangerOracleIdForCard(card) {
  const raw = card?.oracleId
    || (card?.scryfallId && typeof _scryOracleByPrintId !== 'undefined' ? _scryOracleByPrintId.get(card.scryfallId) : '')
    || '';
  return raw && typeof _isUuidLike === 'function' && _isUuidLike(String(raw))
    ? String(raw).toLowerCase()
    : '';
}

function isGameChangerCard(card) {
  if (!_gameChangerOracleIds || !_gameChangerNames) return false;
  const oid = _gameChangerOracleIdForCard(card);
  if (oid && _gameChangerOracleIds.has(oid)) return true;
  const name = String(card?.name || '').trim().toLowerCase();
  return name && _gameChangerNames.has(name);
}

function _deckGameChangerEntries(deck) {
  const byKey = new Map();
  const add = (c) => {
    if (!c || !isGameChangerCard(c)) return;
    const key = _gameChangerOracleIdForCard(c) || String(c.name || '').trim().toLowerCase();
    if (!key || byKey.has(key)) return;
    byKey.set(key, c);
  };
  (deck?.cards || []).forEach(add);
  _deckExtraPoolsForAlloc(deck).forEach(add);
  return [...byKey.values()].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}

function renderDeckGameChangers(deck) {
  const badge = document.getElementById('deckGameChangerBadge');
  if (!badge) return;
  badge.innerHTML = '';
  badge.classList.remove('open');
  if (!deck || !_isCommanderFormatForGameChangers(deck)) {
    badge.style.display = 'none';
    return;
  }
  if (!_gameChangerOracleIds) {
    badge.style.display = 'inline-flex';
    badge.innerHTML = `<span class="deck-gc-circle deck-gc-loading" title="Loading game changers…">…</span>`;
    return;
  }
  const entries = _deckGameChangerEntries(deck);
  badge.style.display = 'inline-flex';
  if (!entries.length) {
    badge.innerHTML = `<span class="deck-gc-circle deck-gc-none" title="No Commander game changers in this deck">GC 0</span>`;
    return;
  }
  const rows = entries.map(c => {
    const safe = (c.name || '').replace(/'/g, "\\'");
    return `<div class="deck-gc-row deck-gc-row-link" onclick="jumpToDeckIssue('${safe}')">
      <span class="deck-gc-row-name">${escapeHtml(c.name)}</span>
      <span style="color:var(--text3);font-size:0.7rem">view</span>
    </div>`;
  }).join('');
  badge.innerHTML = `
    <span class="deck-gc-circle deck-gc-has" onclick="toggleDeckGameChangerTooltip()" title="Commander game changers in this deck">${entries.length} GC</span>
    <div class="deck-gc-tooltip">
      <div class="deck-gc-tooltip-title">Game changers</div>
      ${rows}
    </div>`;
}

let _gameChangerRefreshGen = 0;
function scheduleDeckGameChangerRefresh(deck) {
  const d = deck || getActiveDeck();
  if (!d || !_isCommanderFormatForGameChangers(d)) {
    renderDeckGameChangers(d);
    return;
  }
  const gen = ++_gameChangerRefreshGen;
  renderDeckGameChangers(d);
  ensureGameChangerIndex()
    .then(() => {
      if (gen !== _gameChangerRefreshGen) return;
      renderDeckGameChangers(getActiveDeck());
      if (getActiveDeck()?.id === d.id) renderDeckList(getActiveDeck());
    })
    .catch(() => {
      if (gen !== _gameChangerRefreshGen) return;
      const el = document.getElementById('deckGameChangerBadge');
      if (el) {
        el.style.display = 'inline-flex';
        el.innerHTML = `<span class="deck-gc-circle deck-gc-none" title="Could not load game changer list">GC ?</span>`;
      }
    });
}

let deckListView = (() => {
  const saved = localStorage.getItem('mtg_deck_list_view');
  if (saved === 'list' || saved === 'grid' || saved === 'architecture') return saved;
  return 'grid';
})();
let deckStackOrient = (localStorage.getItem('mtg_deck_stack_orient') === 'horizontal' ? 'horizontal' : 'vertical');
let archPanelLayout = (localStorage.getItem('mtg_arch_panel_layout') === 'vertical' ? 'vertical' : 'horizontal');
let archCardMode = (localStorage.getItem('mtg_arch_card_mode') === 'visual' ? 'visual' : 'text');
// Architecture stacked + card-image: auto-fit size (does not write mtg_deck_card_size).
let _archFitCardSize = 220;
let _archFitStacks = 1;
let _archFitWidth = -1;
let _archFitSubCount = 4;
let _archUserSizeAtWidth = null;
let _archStackResizeObserver = null;
let _archStackResizeTimer = null;
const _DECK_STACK_SORT_KEYS = new Set(['name', 'cmc', 'mana', 'price', 'badge', 'coloring']);
// Architecture briefly lived under Sort; move anyone who picked it over to Group By.
let _migrateArchSortToGroup = false;
let deckStackSort = (() => {
  let saved = localStorage.getItem('mtg_deck_stack_sort');
  if (saved === 'mana') saved = 'cmc'; // legacy "Mana cost" sort merged into Mana Value
  if (saved === 'architecture') {
    _migrateArchSortToGroup = true;
    try { localStorage.setItem('mtg_deck_stack_sort', 'name'); } catch (_) {}
    saved = 'name';
  }
  return _DECK_STACK_SORT_KEYS.has(saved) ? saved : 'name';
})();
let deckStackSortDir = localStorage.getItem('mtg_deck_stack_sort_dir') === 'desc' ? 'desc' : 'asc';
let deckGroupBy  = (() => {
  let saved = localStorage.getItem('mtg_deck_group_by');
  if (saved === 'custom_tag') saved = 'tag_all';
  if (_migrateArchSortToGroup) {
    saved = 'architecture';
    try { localStorage.setItem('mtg_deck_group_by', 'architecture'); } catch (_) {}
  }
  return saved || 'type';
})();
let deckCardSize = Math.max(120, Math.min(280, parseInt(localStorage.getItem('mtg_deck_card_size')) || 220));
const _DECK_TAG_CATALOG_FILTERS = new Set(['all', 'default', 'primary', 'secondary']);
const DECK_TAG_CATALOG_FILTER_KEY = 'mtg_deck_tag_catalog_filter';
function _loadDeckTagCatalogFilter() {
  try {
    const saved = localStorage.getItem(DECK_TAG_CATALOG_FILTER_KEY);
    if (_DECK_TAG_CATALOG_FILTERS.has(saved)) return saved;
  } catch { /* private mode / quota */ }
  return 'all';
}
function _saveDeckTagCatalogFilter(filter) {
  try { localStorage.setItem(DECK_TAG_CATALOG_FILTER_KEY, filter); } catch { /* private mode / quota */ }
}
let deckTagCatalogFilter = _loadDeckTagCatalogFilter();

function _applyDeckCardSize() {
  const px = deckCardSize + 'px';
  const panel = document.getElementById('deckListPanel');
  const list = document.getElementById('deckCardList');
  if (panel) panel.style.setProperty('--deck-card-w', px);
  if (list) list.style.setProperty('--deck-card-w', px);
}

function _archStackedLayoutActive() {
  return deckListView === 'architecture' && archPanelLayout === 'vertical';
}

function _archStackedVisualActive() {
  return _archStackedLayoutActive() && archCardMode === 'visual';
}

function _archStackContainerWidth(el) {
  const body = el && el.querySelector('.arch-panel-body');
  if (body && body.clientWidth > 40) return body.clientWidth;
  const list = document.getElementById('deckCardList');
  return list ? Math.max(0, list.clientWidth - 24) : 0;
}

function _archApplyFitFromWidth(width, honorUser, subCount) {
  const w = Math.max(0, Math.round(width || 0));
  if (honorUser && _archUserSizeAtWidth != null && Math.abs(w - _archUserSizeAtWidth) < 8) {
    _archFitWidth = w;
    return false;
  }
  const n = subCount || _archFitSubCount || 4;
  let stacks = 1;
  let cardSize = 220;
  if (_archStackedVisualActive() && typeof architectureStackFit === 'function') {
    const fit = architectureStackFit(w, n);
    stacks = fit.stacks;
    cardSize = fit.cardSize;
  } else if (typeof architectureColWidth === 'function') {
    cardSize = architectureColWidth(w, n).colWidth;
  }
  const changed = stacks !== _archFitStacks || cardSize !== _archFitCardSize;
  _archFitStacks = stacks;
  _archFitCardSize = cardSize;
  _archFitWidth = w;
  _archFitSubCount = n;
  return changed;
}

function _syncArchStackedSizeSlider() {
  const slider = document.getElementById('deckCardSizeSlider');
  if (!slider) return;
  const val = _archStackedVisualActive() ? _archFitCardSize : deckCardSize;
  if (+slider.value !== val) slider.value = val;
}

function _attachArchStackObserver(el, deck) {
  _detachArchStackObserver();
  if (!_archStackedLayoutActive() || !el) return;
  const view = el.querySelector('#deckArchitectureView') || el;
  _archStackResizeObserver = new ResizeObserver(() => {
    clearTimeout(_archStackResizeTimer);
    _archStackResizeTimer = setTimeout(() => {
      if (!_archStackedLayoutActive()) return;
      const w = _archStackContainerWidth(view);
      if (Math.abs(w - _archFitWidth) < 8) return;
      _archUserSizeAtWidth = null;
      _archApplyFitFromWidth(w, false, _archFitSubCount);
      _syncArchStackedSizeSlider();
      const d = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
      if (d) renderDeckList(d);
    }, 150);
  });
  _archStackResizeObserver.observe(view);
}

function _detachArchStackObserver() {
  if (_archStackResizeObserver) {
    _archStackResizeObserver.disconnect();
    _archStackResizeObserver = null;
  }
  clearTimeout(_archStackResizeTimer);
}

function setDeckCardSize(size) {
  const snapped = Math.max(120, Math.min(280, Math.round(size / 10) * 10));
  if (_archStackedVisualActive()) {
    _archFitCardSize = snapped;
    const view = document.getElementById('deckArchitectureView');
    _archUserSizeAtWidth = _archFitWidth >= 0 ? _archFitWidth : _archStackContainerWidth(view);
    if (view) view.style.setProperty('--deck-card-w', _archFitCardSize + 'px');
    _syncArchStackedSizeSlider();
    return;
  }
  deckCardSize = snapped;
  localStorage.setItem('mtg_deck_card_size', deckCardSize);
  _applyDeckCardSize();
  _syncArchStackedSizeSlider();
  const deck = getActiveDeck ? getActiveDeck() : null;
  if (deck && deckListView === 'grid') renderDeckList(deck);
  if (deck && deckListView === 'architecture' && archCardMode === 'visual') renderDeckList(deck);
}

// ── Deck History ──────────────────────────────────────────────────────────────

let _deckHistory = [];
let _deckHistoryVisible = false;

function recordDeckEvent(type, card, detail, deckIdOverride) {
  const deckId = deckIdOverride || activeDeckId;
  if (!deckId || !card) return;
  const event = {
    ts: Date.now(),
    type,
    uid: card.uid || card.scryfallId || '',
    name: card.name || '',
    foil: !!card.foil,
    qty: card.qty || 1,
    detail: detail || null,
    image: card.image || null,
    actorAccountId: (() => {
      if (currentUser?.id == null) return null;
      const n = Number(currentUser.id);
      return Number.isFinite(n) ? n : null;
    })(),
    actorEmail: currentUser?.email || null,
  };
  apiPostJson('/deck-history', { ...event, deckId }).catch(err => {
    console.warn('[deck-history] save failed:', err?.message || err);
  });
  if (_deckHistoryVisible && activeDeckId === deckId) {
    _deckHistory.unshift(event);
    renderDeckHistory();
  }
}

async function undoDeckHistoryEvent(historyId, ev) {
  const deck = getActiveDeck();
  if (!deck) return;
  try {
    await apiDelete(`/deck-history/${deck.id}/${historyId}`);
  } catch (e) {
    showNotif('Could not delete history entry: ' + (e?.message || e), true);
    return;
  }
  _deckHistory = _deckHistory.filter(e => e.id !== historyId);
  renderDeckHistory();

  const { type, uid, name, detail } = ev;
  if (type === 'add') {
    const slot = deck.cards.find(c => c.uid === uid || c.name === name);
    if (slot) {
      if (slot.qty > 1) { slot.qty--; recordDeckEvent('qty_change', slot); }
      else { recordDeckEvent('remove', slot); deck.cards = deck.cards.filter(c => c !== slot); }
      saveActiveDeck(deck); renderActiveDeck();
    }
  } else if (type === 'remove') {
    const pool = _ownershipCollection();
    const found = (window.Ownership?.preferredOwnedPrinting
      ? window.Ownership.preferredOwnedPrinting(pool, uid)
      : pool.find(c => c.uid === uid)) ||
      pool.find(c => c.name?.toLowerCase() === name?.toLowerCase());
    const card = found || { uid, name, image: ev.image, qty: 1, foil: !!ev.foil, cmc: 0, type: '', mana: '', colors: [], colorIdentity: [] };
    const existing = findDeckCardSlot(deck, card);
    if (existing) { existing.qty++; } else { deck.cards.push({ ...card, uid: uid || getCardInventoryKey(card), qty: 1 }); }
    saveActiveDeck(deck); renderActiveDeck();
  } else if (type === 'add_sb') {
    const mb = _deckMaybeBoard(deck);
    const slot = mb.find(c => c.uid === uid || c.name === name);
    if (slot) {
      if (slot.qty > 1) slot.qty--; else deck.maybeboard = mb.filter(c => c !== slot);
      saveActiveDeck(deck); renderActiveDeck();
    }
  } else if (type === 'remove_sb') {
    const pool = _ownershipCollection();
    const found = pool.find(c => c.uid === uid) || pool.find(c => c.name?.toLowerCase() === name?.toLowerCase());
    const card = found || { uid, name, image: ev.image, qty: 1, foil: !!ev.foil, cmc: 0, type: '', mana: '', colors: [], colorIdentity: [] };
    _addCardToDeckZone(deck, card, 'mb', 'maybe board');
    showNotif('Undid ' + (name || 'action'));
    return;
  } else if (type === 'to_main') {
    // zone → main: undo by moving from main back to the source zone
    const srcZone = (detail === 'mb' || detail === 'sb') ? detail : 'mb';
    const slot = deck.cards.find(c => c.uid === uid || c.name === name);
    if (slot) {
      const snap = { ...slot };
      if (slot.qty > 1) slot.qty--; else deck.cards = deck.cards.filter(c => c !== slot);
      const findSlot = srcZone === 'sb' ? findMatchSideboardCardSlot : findMaybeBoardCardSlot;
      const existing = findSlot(deck, snap);
      if (existing) existing.qty++; else _deckZonePool(deck, srcZone).push({ ...snap, qty: 1 });
      saveActiveDeck(deck); renderActiveDeck();
    }
  } else if (type === 'to_sb') {
    if (detail && detail.includes(':')) {
      // zone → zone: undo by moving from toZone back to fromZone
      const [fromZone, toZone] = detail.split(':');
      const toPool = _deckZonePool(deck, toZone);
      const slot = toPool.find(c => c.uid === uid || c.name === name);
      if (slot) {
        const snap = { ...slot };
        if (slot.qty > 1) slot.qty--; else { const i = toPool.indexOf(slot); toPool.splice(i, 1); }
        const findSlot = fromZone === 'sb' ? findMatchSideboardCardSlot : findMaybeBoardCardSlot;
        const existing = findSlot(deck, snap);
        if (existing) existing.qty++; else _deckZonePool(deck, fromZone).push({ ...snap, qty: 1 });
        saveActiveDeck(deck); renderActiveDeck();
      }
    } else {
      // main → zone: undo by moving from that zone back to main
      const tgtZone = (detail === 'mb' || detail === 'sb' || detail === 'add') ? detail : 'mb';
      const pool = _deckZonePool(deck, tgtZone);
      const slot = pool.find(c => c.uid === uid || c.name === name);
      if (slot) {
        const snap = { ...slot };
        if (slot.qty > 1) slot.qty--; else { const i = pool.indexOf(slot); pool.splice(i, 1); }
        const existing = findDeckCardSlot(deck, snap);
        if (existing) existing.qty++; else deck.cards.push({ ...snap, qty: 1 });
        if (tgtZone === 'add') _flagClearedPlanningIfEmpty(deck);
        saveActiveDeck(deck); renderActiveDeck();
      }
    }
  } else if (type === 'tag_add') {
    const slot = deck.cards.find(c => c.uid === uid);
    if (slot && detail && Array.isArray(slot.customTags)) {
      slot.customTags = slot.customTags.filter(t => t !== detail);
      saveActiveDeck(deck); renderActiveDeck();
    }
  } else if (type === 'tag_remove') {
    const slot = deck.cards.find(c => c.uid === uid);
    if (slot && detail) {
      if (!Array.isArray(slot.customTags)) slot.customTags = [];
      if (!slot.customTags.includes(detail)) slot.customTags.push(detail);
      saveActiveDeck(deck); renderActiveDeck();
    }
  }
  showNotif('Undid ' + (name || 'action'));
}

/** History is a folder tab now — this just pages to/from it. */
function toggleDeckHistory() {
  setDeckBuilderTab(_deckHistoryVisible ? 'list' : 'history');
}

function _escapeHistoryHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;');
}

/** Touch-primary (phone/tablet): hover-only affordances need a tap to appear. */
function _isTouchPrimaryUi() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** Touch-primary (phone/tablet): tap shows row actions, double-tap opens inspector. */
function _isDeckHistoryTouchUi() {
  return _isTouchPrimaryUi();
}

/**
 * History row gesture. Mouse click opens the inspector (hover shows actions).
 * Touch tap toggles actions; double-tap opens the inspector.
 */
function _historyEventGesture(kind, { onAction, isDoubleTap, hasActions } = {}) {
  if (onAction) return 'action';
  if (kind === 'touch') {
    if (isDoubleTap) return 'inspector';
    return hasActions === false ? 'inspector' : 'toggle-actions';
  }
  return 'inspector';
}

function _historyCardNameKey(name) {
  return typeof _deckCardNameKey === 'function'
    ? _deckCardNameKey(name)
    : String(name || '').trim().toLowerCase();
}

function _historyCardMatchesEvent(card, ev) {
  if (!card || !ev) return false;
  const uid = ev.uid || '';
  if (uid && (getCardInventoryKey(card) === uid || card.uid === uid)) return true;
  const nameKey = _historyCardNameKey(ev.name);
  if (!nameKey) return false;
  return _historyCardNameKey(card.name) === nameKey;
}

/** Live non-commander mainboard copy of a history row's card, if any. */
function _historyLiveMainSlot(ev, deck) {
  deck = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  if (!deck || !ev) return null;
  return (deck.cards || []).find(c => c && !c.isCommander && _historyCardMatchesEvent(c, ev)) || null;
}

/** Any live deck copy (main / maybe / sideboard / adds, including commander) for the inspector. */
function _historyLiveCard(ev, deck) {
  deck = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  if (!deck || !ev) return null;
  const main = _historyLiveMainSlot(ev, deck);
  if (main) return main;
  const mb = typeof _deckMaybeBoard === 'function' ? _deckMaybeBoard(deck) : (deck.maybeboard || []);
  const sb = (typeof _deckMatchSideboardEnabled === 'function' && _deckMatchSideboardEnabled(deck))
    ? (typeof _deckMatchSideboard === 'function' ? _deckMatchSideboard(deck) : (deck.sideboard || []))
    : [];
  const adds = typeof _deckPlannedAdds === 'function' ? _deckPlannedAdds(deck) : (deck.adds || []);
  const pools = [...(mb || []), ...(sb || []), ...(adds || []), ...(deck.cards || [])];
  return pools.find(c => _historyCardMatchesEvent(c, ev)) || null;
}

const _HIST_ICON = {
  undo: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8a5 5 0 1 1 1.6 3.7"/><path d="M3 4.5V8h3.5"/></svg>',
};

// Static icon buttons at the end of each row — no hover popover, so the actions
// are always visible and never move under the cursor.
function _htmlDeckHistoryQuickActions(opts) {
  const canEdit = opts?.canEdit !== false;
  if (!canEdit) return '';
  // Undo is the only row action; moving a card between zones belongs on the deck
  // list, not in the log.
  if (!opts?.canUndo) return '';
  const title = 'Delete entry and undo this change';
  return `<div class="history-event-quick-actions">`
    + `<button type="button" class="btn btn-outline btn-sm btn-icon history-row-btn history-undo-btn"`
    + ` data-history-action="undo" title="${title}" aria-label="${title}">${_HIST_ICON.undo}</button>`
    + `</div>`;
}

function _openDeckHistoryCardInspector(row) {
  const inspectUid = row?.dataset?.inspectUid;
  const name = row?.dataset?.cardName;
  if (inspectUid && typeof openCardDetail === 'function') {
    openCardDetail(inspectUid, 'deck');
    return;
  }
  if (name && typeof openCardDetailByName === 'function') openCardDetailByName(name);
}

function _deckHistoryCloseActions(exceptRow) {
  const panel = document.getElementById('deckHistoryPanel');
  if (!panel) return;
  panel.querySelectorAll('.history-event--actions-open').forEach(el => {
    if (el !== exceptRow) el.classList.remove('history-event--actions-open');
  });
}

let _deckHistoryTap = { t: 0, row: null };
let _deckHistoryOutsideBound = false;
const _DECK_HISTORY_DBL_MS = 450;

function _ensureDeckHistoryOutsideClose() {
  if (_deckHistoryOutsideBound || typeof document === 'undefined') return;
  _deckHistoryOutsideBound = true;
  document.addEventListener('click', e => {
    if (e.target.closest('#deckHistoryPanel')) return;
    _deckHistoryCloseActions();
  });
}

async function _runDeckHistoryAction(btn) {
  const action = btn?.getAttribute('data-history-action');
  const row = btn?.closest('.history-event');
  if (!action) return;
  if (action === 'undo') {
    const id = Number(row?.dataset.historyId);
    if (!Number.isFinite(id)) return;
    let ev = {};
    try { ev = JSON.parse(row.dataset.ev || '{}'); } catch (_) { ev = {}; }
    await undoDeckHistoryEvent(id, ev);
    return;
  }
  const uid = btn.getAttribute('data-live-uid') || row?.dataset.liveUid;
  if (!uid) {
    showNotif('That card is not in the mainboard anymore', true);
    return;
  }
  if (action === 'adds') moveMainToAdds(uid);
  else if (action === 'cuts') await markPlannedCut(uid);
  else if (action === 'maybe') moveToSideboard(uid);
  if (_deckHistoryVisible) renderDeckHistory();
}

function _bindDeckHistoryPanel(panel) {
  _ensureDeckHistoryOutsideClose();
  panel.onclick = e => {
    const actionBtn = e.target.closest('[data-history-action]');
    if (actionBtn && panel.contains(actionBtn)) {
      e.preventDefault();
      e.stopPropagation();
      _runDeckHistoryAction(actionBtn);
      return;
    }
    if (e.target.closest('.history-event-quick-actions')) return;
    const row = e.target.closest('.history-event[data-card-name]');
    if (!row || !panel.contains(row)) {
      _deckHistoryCloseActions();
      return;
    }
    const kind = _isDeckHistoryTouchUi() ? 'touch' : 'mouse';
    const now = Date.now();
    const isDoubleTap = kind === 'touch'
      && _deckHistoryTap.row === row
      && (now - _deckHistoryTap.t) < _DECK_HISTORY_DBL_MS;
    if (kind === 'touch') _deckHistoryTap = { t: now, row };
    const gesture = _historyEventGesture(kind, {
      onAction: false,
      isDoubleTap,
      hasActions: !!row.querySelector('.history-event-quick-actions'),
    });
    if (gesture === 'inspector') {
      _deckHistoryCloseActions();
      _openDeckHistoryCardInspector(row);
      if (kind === 'touch') _deckHistoryTap = { t: 0, row: null };
      return;
    }
    if (gesture === 'toggle-actions') {
      const open = !row.classList.contains('history-event--actions-open');
      _deckHistoryCloseActions(open ? row : null);
      row.classList.toggle('history-event--actions-open', open);
    }
  };
}

function renderDeckHistory() {
  const panel = document.getElementById('deckHistoryPanel');
  if (!panel) return;
  if (!_deckHistory.length) {
    panel.innerHTML = '<div class="history-empty">No history for this deck yet. Changes are saved while you are signed in.</div>';
    _bindDeckHistoryPanel(panel);
    return;
  }
  const todayKey = new Date().toDateString();
  const yestKey  = new Date(Date.now() - 86400000).toDateString();
  const days = {};
  for (const ev of _deckHistory) {
    const key = new Date(ev.ts).toDateString();
    (days[key] = days[key] || []).push(ev);
  }
  const dayMaxTs = key => Math.max(...(days[key] || []).map(e => Number(e.ts) || 0), 0);
  const sortedDayKeys = Object.keys(days).sort((a, b) => dayMaxTs(b) - dayMaxTs(a));
  const TYPE = {
    add:        { label: '+ Main',  cls: 'history-add'    },
    remove:     { label: '− Main',  cls: 'history-remove'  },
    add_sb:     { label: '+ MB',    cls: 'history-add'    },
    remove_sb:  { label: '− MB',    cls: 'history-remove'  },
    to_sb:      { label: '→ MB',    cls: 'history-move'   },
    to_main:    { label: '← Main',  cls: 'history-move'   },
    tag_add:    { label: '+ Tag',   cls: 'history-tag'    },
    tag_remove: { label: '− Tag',   cls: 'history-tag'    },
  };
  const canEdit = typeof canEditActiveDeck === 'function' ? canEditActiveDeck() : true;
  const swapsOn = typeof _deckSwapsEnabled === 'function' ? _deckSwapsEnabled() : true;
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  panel.innerHTML = sortedDayKeys.map(key => {
    const events = days[key].slice().sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const label = key === todayKey ? 'Today'
      : key === yestKey ? 'Yesterday'
      : new Date(events[0].ts).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return `
      <div class="history-day-group">
      <div class="history-day-label">${label}</div>
      ${events.map(ev => {
        const d    = new Date(ev.ts);
        const time = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                   + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const t    = TYPE[ev.type] || { label: ev.type, cls: '' };
        const isTagEv = ev.type === 'tag_add' || ev.type === 'tag_remove';
        const badgeLabel = isTagEv && ev.detail
          ? `${ev.type === 'tag_add' ? '+' : '−'} ${ev.detail}`
          : (ev.type === 'to_sb' && ev.detail === 'add') ? '→ Adds'
          : t.label;
        const meta = !isTagEv && ev.detail && ev.detail !== 'add' ? String(ev.detail) : '';
        const aid = ev.actorAccountId != null ? Number(ev.actorAccountId) : null;
        const myId = currentUser?.id != null ? Number(currentUser.id) : null;
        const actorLabel = aid == null && !ev.actorEmail
          ? ''
          : (myId != null && aid === myId ? 'You' : (ev.actorEmail || 'Collaborator'));
        const actorLine = actorLabel
          ? `<div class="history-event-actor">by ${_escapeHistoryHtml(actorLabel)}</div>`
          : '';
        const img  = ev.image
          ? `<img class="history-card-img" src="${escapeHtml(ev.image)}" alt="" loading="lazy">`
          : `<div class="history-card-img-placeholder"></div>`;
        const evJson = JSON.stringify({ type: ev.type, uid: ev.uid, name: ev.name, foil: ev.foil, image: ev.image, detail: ev.detail }).replace(/"/g, '&quot;');
        const liveMain = _historyLiveMainSlot(ev, deck);
        const liveAny = _historyLiveCard(ev, deck);
        const liveUid = liveMain ? (typeof _deckCardDragKey === 'function' ? _deckCardDragKey(liveMain) : (liveMain.uid || '')) : '';
        const inspectUid = liveAny
          ? (typeof _deckCardDragKey === 'function' ? _deckCardDragKey(liveAny) : (liveAny.uid || liveAny.scryfallId || ''))
          : '';
        const actions = _htmlDeckHistoryQuickActions({
          canEdit,
          canUndo: ev.id != null && canEdit,
          liveUid,
          inMain: !!liveMain,
          isCommander: !!(liveMain && liveMain.isCommander),
          swapsOn,
        });
        const safeName = (ev.name || '').replace(/"/g, '&quot;');
        const inspectAttr = inspectUid ? ` data-inspect-uid="${_escapeHistoryHtml(inspectUid)}"` : '';
        const histIdAttr = ev.id != null ? ` data-history-id="${ev.id}"` : '';
        const evAttr = ev.id != null ? ` data-ev="${evJson}"` : '';
        return `<div class="history-event history-event--deck" data-card-name="${safeName}"${inspectAttr}${histIdAttr}${evAttr} style="cursor:pointer" title="View ${_escapeHistoryHtml(ev.name)}">
          ${img}
          <div class="history-event-info">
            <div class="history-event-name">${_escapeHistoryHtml(ev.name)}</div>
            ${meta ? `<div class="history-event-meta">${_escapeHistoryHtml(meta)}</div>` : ''}
            <div class="history-event-time">${time}</div>
            ${actorLine}
            <div class="history-event-kind">${_escapeHistoryHtml(badgeLabel)}</div>
          </div>
          ${actions}
        </div>`;
      }).join('')}
    </div>`;
  }).join('');

  _bindDeckHistoryPanel(panel);
}

// ─────────────────────────────────────────────────────────────────────────────
let deckListSearchQ = '';
let _deckListFilter = { q: '', colors: new Set() };
// Deck-switcher sidebar retired (2026-09-03): always collapsed, no toggle.
let deckSidebarCollapsed = true;

// "Shared With Me" sections (deck grid + deck sidebar) collapse together — user-wide.
function _sharedDecksCollapsed() {
  return localStorage.getItem('mtg_shared_decks_collapsed') === '1';
}

function toggleSharedDecksCollapsed() {
  localStorage.setItem('mtg_shared_decks_collapsed', _sharedDecksCollapsed() ? '0' : '1');
  renderDeckGrid();
  renderDeckSidebar();
}
let _deckCardTagPickerTarget = null; // { deckId, cardUid }
let activeDeckIsShared = false;

function activeDeckPermission() {
  if (!activeDeckIsShared) return 'owner';
  const deck = getActiveDeck();
  return (deck?.userPermission) || 'view';
}

function canEditActiveDeck() {
  return activeDeckPermission() !== 'view';
}

const SCRYFALL_AUTO_TAGS = (typeof PROJECT_ROLE_TAGS !== 'undefined' && Array.isArray(PROJECT_ROLE_TAGS))
  ? PROJECT_ROLE_TAGS
  : [
  { label: 'Ramp',           otag: 'ramp' },
  { label: 'Card Draw',      otag: 'draw' },
  { label: 'Removal',        otag: 'removal' },
  { label: 'Board Wipe',     otag: 'board-wipe' },
  { label: 'Tutor',          otag: 'tutor' },
  { label: 'Counterspell',   otag: 'counterspell' },
  { label: 'Protection',     query: '(o:"protection from" or o:hexproof or o:indestructible or o:"phase out")' },
  { label: 'Bounce',         otag: 'bounce' },
  { label: 'Control',        query: '(o:"gain control" or o:"exchange control")' },
  { label: 'Burn',           otag: 'burn' },
  { label: 'Burn.Any',       otag: 'burn.any' },
  { label: 'Burn.Creature',  otag: 'burn.creature' },
  { label: 'Burn.Player',    otag: 'burn.player' },
  { label: 'Burn.Opponents', query: 'otag:burn (o:"each opponent" OR o:"all opponents" OR o:"to each opponent" OR o:"each other player")' },
  { label: 'Group Slug',     otag: 'group-slug' },
  { label: 'Stax',           otag: 'tax' },
  { label: 'Hatebear',       otag: 'hatebear' },
  { label: 'Anthem',         otag: 'anthem' },
  { label: 'Evasion',        otag: 'evasion' },
  { label: 'Pump',           query: '(o:"target creature gets +" or o:"creatures you control get +" or (o:"gets +" and o:"until end of turn"))' },
  { label: 'Combat Trick',   otag: 'combat-trick' },
  { label: 'Bite',           otag: 'bite' },
  { label: 'Extra Combat',   otag: 'extra-combat' },
  { label: 'Attack Trigger', otag: 'attack-trigger' },
  { label: 'Saboteur',       otag: 'saboteur' },
  { label: 'Token Maker',    query: '(o:create o:token)' },
  { label: 'Blink',          otag: 'blink' },
  { label: 'Copy',           otag: 'copy' },
  { label: 'Treasure',       query: 'o:"treasure token"' },
  { label: 'Lifegain',       otag: 'lifegain' },
  { label: 'Discard',        otag: 'discard' },
  { label: 'Mill',           otag: 'mill' },
  { label: 'Wheel',          otag: 'wheel' },
  { label: 'Landfall',       otag: 'landfall' },
  { label: 'Recursion',      otag: 'recursion' },
  { label: 'Reanimate',      otag: 'reanimate' },
  { label: 'Graveyard Cast', otag: 'synergy-graveyard-cast' },
  { label: 'Self-Mill',      otag: 'self-mill' },
  { label: 'Sac Outlet',     otag: 'sacrifice-outlet' },
  { label: 'Death Trigger',  otag: 'death-trigger' },
  { label: 'Drain',          otag: 'drain-life' },
  { label: 'Sac Synergy',    otag: 'synergy-sacrifice' },
];
const SCRYFALL_PROTECTED_TAGS = new Set(['Commander', 'Land', ...SCRYFALL_AUTO_TAGS.map(t => t.label)]);
const _scryTagsByOracleId = new Map();    // oracleId -> string[]
const _scryOracleByPrintId = new Map();   // scryfallId -> oracleId|null
const _scryTagInflight = new Map();       // oracleId -> Promise<string[]>
const _scrySyncDecks = new Set();         // deck ids currently refreshing tags
let _scryRefreshTimer = null;
const _SCRY_AUTO_LABEL_SET = new Set(SCRYFALL_AUTO_TAGS.map(t => t.label));

// ─── Default-tag badges ──────────────────────────────────────────────────────
// Each protected/role tag (Land, Commander + the Scryfall auto tags) gets a
// distinct color and an inline line icon. The deck viewer paints a small badge
// for one role tag per card — see _badgeTagForCard() for Primary → Secondary →
// default priority (_roleTagsForCard() order is the "first listed" tie-break).
// Icons are 24×24 line icons (stroke=currentColor) to match the app's SVG style.
/**
 * Symbols a user-made badge can wear.
 *
 * One 24x24 stroke path set each, drawn with the same attributes the built-in
 * badges use so a custom badge is indistinguishable from a stock one. The first
 * block is exactly the art the default role badges use, named so a new tag can
 * borrow it; the rest is a general set to pick from.
 */
const BADGE_SYMBOLS = {
  // ── the default role-tag art ───────────────────────────────────────────────
  land:        '<path d="M3 19l6-9 4 5 2-3 6 7z"/>',
  crown:       '<path d="M4 18h16M4 18l-1.5-9 5 4 4.5-7 4.5 7 5-4L20 18"/>',
  ramp:        '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  draw:        '<rect x="3" y="8" width="10" height="13" rx="1.5"/><path d="M18 9V3m-3 3l3-3 3 3"/>',
  target:      '<circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  starburst:   '<path d="M12 2l2.2 6.2L20 6l-2.5 5.6L23 14l-6.3.4L18 21l-6-3.4L6 21l1.3-6.6L1 14l5.5-2.4L4 6l5.8 2.2z"/>',
  search:      '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  counter:     '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
  shield:      '<path d="M12 3l7 3v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z"/>',
  bounce:      '<path d="M9 10L4 15l5 5"/><path d="M4 15h11a5 5 0 005-5V6"/>',
  swap:        '<path d="M4 9h14l-4-4M20 15H6l4 4"/>',
  flame:       '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>',
  brokenheart: '<path d="M12 20s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.5-7 9-7 9z"/><path d="M4 4l16 16"/>',
  lock:        '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  bears:       '<circle cx="7" cy="10" r="1.8"/><circle cx="12" cy="8.5" r="1.8"/><circle cx="17" cy="10" r="1.8"/><path d="M7.5 15a4.5 4.5 0 009 0c0-2-2-3-4.5-3s-4.5 1-4.5 3z"/>',
  banner:      '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>',
  wings:       '<path d="M3 12c4-4 7-1.5 9-7 2 5.5 5 3 9 7-4 1.5-7-.5-9 2.5-2-3-5-1-9-2.5z"/>',
  chevrons:    '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>',
  bolt:        '<path d="M13 2L4 14h7l-2 8 9-12h-7z"/>',
  fangs:       '<path d="M4 6h16v2c0 4-3 5-4 9-1-4-2-5-4-5s-3 1-4 5c-1-4-4-5-4-9z"/>',
  swords:      '<path d="M5 5l9 9M19 5l-9 9M3 17l3 3M21 17l-3 3"/>',
  token:       '<rect x="3" y="3" width="11" height="11" rx="1.5"/><path d="M19 11v8m-4-4h8"/>',
  eye:         '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  copy:        '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/>',
  gem:         '<path d="M6 9l-2 4 8 9 8-9-2-4z"/><path d="M4 13h16M9 4h6l3 5M9 4L6 9M15 4l3 5"/>',
  heartplus:   '<path d="M12 20s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.5-7 9-7 9z"/><path d="M12 9v5m-2.5-2.5h5"/>',
  discard:     '<rect x="3" y="3" width="10" height="13" rx="1.5"/><path d="M18 15v6m-3-3l3 3 3-3"/>',
  mill:        '<path d="M4 6h11M4 10h11M4 14h7"/><path d="M19 8v9m-3-3l3 3 3-3"/>',
  refresh:     '<path d="M20 11A8 8 0 105.7 6.3"/><path d="M20 3v4h-4"/>',
  landfall:    '<path d="M12 3v11m-4-4l4 4 4-4"/><path d="M4 20h16"/>',
  // ── a wider set to choose from ─────────────────────────────────────────────
  star:        '<path d="M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L12 16.8 6.4 20l1.4-6.2L3 9.5l6.4-.6z"/>',
  heart:       '<path d="M12 20s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.5-7 9-7 9z"/>',
  skull:       '<path d="M12 3a7 7 0 00-7 7v3l2 2v3h10v-3l2-2v-3a7 7 0 00-7-7z"/><circle cx="9.5" cy="11" r="1.3"/><circle cx="14.5" cy="11" r="1.3"/>',
  ghost:       '<path d="M5 20V10a7 7 0 0114 0v10l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2z"/><circle cx="9.5" cy="10" r="1.2"/><circle cx="14.5" cy="10" r="1.2"/>',
  crownsmall:  '<path d="M5 17h14l1-9-4.5 3.5L12 5l-3.5 6.5L4 8z"/>',
  anvil:       '<path d="M4 9h11l3 3h3v3H6l-2-3z"/><path d="M9 15v3H7v2h10v-2h-2v-3"/>',
  hammer:      '<path d="M11 4l6 6-3 3-6-6z"/><path d="M8 10l-5 8 2 2 8-5"/>',
  axe:         '<path d="M14 3l7 5-4 5-4-3z"/><path d="M13 10L4 19l2 2 8-9"/>',
  bow:         '<path d="M5 3c8 2 13 7 15 15"/><path d="M5 3v6M5 3h6"/><path d="M8 16l8-8"/>',
  wand:        '<path d="M5 19L16 8"/><path d="M18 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
  potion:      '<path d="M10 3h4v4l4 8a4 4 0 01-3.6 6H9.6A4 4 0 016 15l4-8z"/><path d="M8 14h8"/>',
  scroll:      '<path d="M6 4h11a2 2 0 012 2v12a2 2 0 01-2 2H6"/><path d="M6 4a2 2 0 00-2 2v2h4"/><path d="M9 10h7M9 14h7"/>',
  book:        '<path d="M5 4h9a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M8 4v16"/>',
  key:         '<circle cx="8" cy="9" r="4"/><path d="M11 12l8 8M17 18l2-2M15 16l2-2"/>',
  chain:       '<path d="M9 13a4 4 0 005.7 0l2.3-2.3a4 4 0 00-5.7-5.7L10 6.3"/><path d="M15 11a4 4 0 00-5.7 0L7 13.3a4 4 0 005.7 5.7L14 17.7"/>',
  anchor:      '<circle cx="12" cy="5" r="2"/><path d="M12 7v13M5 13a7 7 0 0014 0"/>',
  clock:       '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  hourglass:   '<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 8 5 8 9s-8 4-8 9"/><path d="M16 3c0 5-8 5-8 9s8 4 8 9"/>',
  dice:        '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.3"/><circle cx="15" cy="15" r="1.3"/><circle cx="12" cy="12" r="1.3"/>',
  coin:        '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10h5M9.5 14h5"/>',
  bag:         '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 016 0v2"/>',
  chest:       '<rect x="3" y="9" width="18" height="11" rx="1.5"/><path d="M3 9l2-4h14l2 4M12 9v11M9 14h6"/>',
  flag:        '<path d="M6 21V4h11l-2 4 2 4H6"/>',
  tower:       '<path d="M7 21V8l-2-3h14l-2 3v13z"/><path d="M10 21v-5h4v5"/>',
  gate:        '<path d="M4 21V9a8 8 0 0116 0v12"/><path d="M12 21V9M4 15h16"/>',
  mountain:    '<path d="M3 19l6-10 4 6 2-3 6 7z"/><path d="M9 9l1.6 2.6"/>',
  tree:        '<path d="M12 3l5 7h-3l4 6H6l4-6H7z"/><path d="M12 16v5"/>',
  droplet:     '<path d="M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z"/>',
  sun:         '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  moon:        '<path d="M20 14a8.5 8.5 0 01-10-10 8.5 8.5 0 1010 10z"/>',
  cloud:       '<path d="M7 18h10a4 4 0 000-8 6 6 0 00-11.3 2A3.5 3.5 0 007 18z"/>',
  wave:        '<path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  snow:        '<path d="M12 3v18M4 8l16 8M20 8L4 16"/>',
  spiral:      '<path d="M12 12a3 3 0 113-3 5 5 0 01-5 5 7 7 0 01-7-7"/>',
  infinity:    '<path d="M8.5 9a3 3 0 100 6c3 0 4-6 7-6a3 3 0 110 6c-3 0-4-6-7-6z"/>',
  recycle:     '<path d="M7 7l3-4 3 4"/><path d="M17 11l3 4-3 4"/><path d="M10 3l6 10M20 15H8M4 13l4-6"/>',
  scales:      '<path d="M12 4v16M7 20h10"/><path d="M4 9l4-4 4 4M4 9a4 4 0 008 0"/><path d="M12 9l4-4 4 4M12 9a4 4 0 008 0"/>',
  handshake:   '<path d="M3 12l4-4 3 3 3-3 4 4"/><path d="M7 15l3 3 3-3 3 3 4-4"/>',
  fist:        '<path d="M6 11V8a2 2 0 014 0M10 11V7a2 2 0 014 0v4M14 11V8a2 2 0 014 0v6a6 6 0 01-6 6H9l-4-4 1-1 3 2"/>',
  footprint:   '<ellipse cx="10" cy="9" rx="4" ry="6"/><ellipse cx="16" cy="19" rx="2.5" ry="2"/>',
  wing:        '<path d="M3 8c6 0 10 3 12 8 3-3 5-3 6-2-2-6-9-9-18-6z"/>',
  claw:        '<path d="M5 4c3 5 4 9 4 16M11 3c2 5 2 10 1 17M17 5c1 5 0 10-2 15"/>',
  horn:        '<path d="M5 19c0-8 5-14 14-15-2 9-6 14-14 15z"/>',
  egg:         '<path d="M12 3c4 0 7 6 7 10a7 7 0 01-14 0c0-4 3-10 7-10z"/>',
  seed:        '<path d="M12 21c-5-3-7-7-7-11a7 7 0 0114 0c0 4-2 8-7 11z"/><path d="M12 21V9"/>',
  flower:      '<circle cx="12" cy="12" r="2.5"/><path d="M12 3a3.5 3.5 0 010 7 3.5 3.5 0 010-7zM21 12a3.5 3.5 0 01-7 0 3.5 3.5 0 017 0zM12 21a3.5 3.5 0 010-7 3.5 3.5 0 010 7zM3 12a3.5 3.5 0 017 0 3.5 3.5 0 01-7 0z"/>',
  leaf:        '<path d="M20 4C9 4 4 9 4 16c0 2 1 3 2 4 7 0 14-5 14-16z"/><path d="M6 20c4-6 8-9 12-11"/>',
  bone:        '<path d="M6 15a2.5 2.5 0 113-3l6-6a2.5 2.5 0 113 3 2.5 2.5 0 11-3 3l-6 6a2.5 2.5 0 11-3-3z"/>',
  grave:       '<path d="M6 21V10a6 6 0 0112 0v11z"/><path d="M12 8v6M9.5 11h5"/>',
  cauldron:    '<path d="M4 10h16a8 8 0 01-16 0z"/><path d="M8 10V7M16 10V7M9 20h6"/>',
  portal:      '<ellipse cx="12" cy="12" rx="5" ry="9"/><ellipse cx="12" cy="12" rx="9" ry="5"/>',
  compass:     '<circle cx="12" cy="12" r="9"/><path d="M15 9l-2 5-5 2 2-5z"/>',
  map:         '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  pin:         '<path d="M12 21s6-6.5 6-11a6 6 0 10-12 0c0 4.5 6 11 6 11z"/><circle cx="12" cy="10" r="2.3"/>',
  arrows:      '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  shuffle:     '<path d="M3 7h4l10 10h4M3 17h4l4-4"/><path d="M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  filter:      '<path d="M3 5h18l-7 8v6l-4-2v-4z"/>',
  layers:      '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  grid:        '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  stack:       '<rect x="4" y="14" width="16" height="6" rx="1.5"/><rect x="6" y="9" width="12" height="4" rx="1.2"/><rect x="8" y="4" width="8" height="4" rx="1"/>',
  scale:       '<path d="M4 20V8M10 20V4M16 20v-9M22 20v-5"/>',
  chart:       '<path d="M4 20V6M4 20h16"/><path d="M8 16l4-5 3 3 5-7"/>',
  gauge:       '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/>',
  bell:        '<path d="M7 17V11a5 5 0 0110 0v6l2 2H5z"/><path d="M10 21h4"/>',
  megaphone:   '<path d="M4 10v4l10 4V6z"/><path d="M14 9a3 3 0 010 6"/><path d="M6 15v3h3"/>',
  spark:       '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
  crystal:     '<path d="M12 2l7 8-7 12-7-12z"/><path d="M5 10h14M12 2v20"/>',
  ring:        '<circle cx="12" cy="14" r="6"/><path d="M9 6l3-3 3 3-3 3z"/>',
  helm:        '<path d="M5 12a7 7 0 0114 0v7H5z"/><path d="M12 12v7M5 15h14"/>',
  boots:       '<path d="M7 3h4v10c0 3 2 4 5 4h3v4H7z"/>',
  cloak:       '<path d="M12 3l6 4c0 8-2 12-6 14-4-2-6-6-6-14z"/>',
  torch:       '<path d="M12 3c2 3 4 4 4 7a4 4 0 01-8 0c0-3 2-4 4-7z"/><path d="M10 14l1 7h2l1-7"/>',
  lantern:     '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 7V5h6v2M10 20h4M12 17v3"/>',
  chalice:     '<path d="M7 4h10l-1 6a4 4 0 01-8 0z"/><path d="M12 14v5M9 20h6"/>',
  crossswords: '<path d="M4 4l16 16M20 4L4 20"/><path d="M2 18l4 4M22 18l-4 4"/>',
  tombstone:   '<path d="M5 21V11a7 7 0 0114 0v10z"/><path d="M9 21v-4h6v4"/>',
  vial:        '<path d="M9 3h6M10 3v8l-3 6a3 3 0 003 4h4a3 3 0 003-4l-3-6V3"/>',
  feather:     '<path d="M20 4C10 4 5 10 5 19"/><path d="M20 4c0 9-6 13-13 13"/><path d="M5 19l4-4"/>',
  hexagon:     '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/>',
  triangle:    '<path d="M12 4l9 16H3z"/>',
  square:      '<rect x="4" y="4" width="16" height="16" rx="2"/>',
  circle:      '<circle cx="12" cy="12" r="8"/>',
  diamond:     '<path d="M12 3l9 9-9 9-9-9z"/>',
  plus:        '<path d="M12 5v14M5 12h14"/>',
  minus:       '<path d="M5 12h14"/>',
  check:       '<path d="M4 13l5 5L20 6"/>',
  cross:       '<path d="M6 6l12 12M18 6L6 18"/>',
  question:    '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.7-1.5 1.2-1.5 2.5"/><circle cx="12" cy="17.5" r="0.8"/>',
  exclaim:     '<circle cx="12" cy="12" r="9"/><path d="M12 7v6"/><circle cx="12" cy="16.5" r="0.8"/>',
};

const DEFAULT_TAG_BADGE = {
  'Land':          { color: '#8a6f3e', icon: '<path d="M3 19l6-9 4 5 2-3 6 7z"/>' },
  'Commander':     { color: '#9b6dff', icon: '<path d="M4 18h16M4 18l-1.5-9 5 4 4.5-7 4.5 7 5-4L20 18"/>' },
  'Ramp':          { color: '#3fae5a', icon: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>' },
  'Card Draw':     { color: '#3d8bd4', icon: '<rect x="3" y="8" width="10" height="13" rx="1.5"/><path d="M18 9V3m-3 3l3-3 3 3"/>' },
  'Removal':       { color: '#d4483f', icon: '<circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>' },
  'Board Wipe':    { color: '#b02a37', icon: '<path d="M12 2l2.2 6.2L20 6l-2.5 5.6L23 14l-6.3.4L18 21l-6-3.4L6 21l1.3-6.6L1 14l5.5-2.4L4 6l5.8 2.2z"/>' },
  'Tutor':         { color: '#00b3a4', icon: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>' },
  'Counterspell':  { color: '#5b6dd8', icon: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>' },
  'Protection':    { color: '#4aa3d4', icon: '<path d="M12 3l7 3v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z"/>' },
  'Bounce':        { color: '#56b4e0', icon: '<path d="M9 10L4 15l5 5"/><path d="M4 15h11a5 5 0 005-5V6"/>' },
  'Control':       { color: '#7a52cc', icon: '<path d="M4 9h14l-4-4M20 15H6l4 4"/>' },
  'Burn':          { color: '#e8632a', icon: '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>' },
  'Burn.Any':      { color: '#e8632a', icon: '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>' },
  'Burn.Creature': { color: '#e8632a', icon: '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>' },
  'Burn.Player':   { color: '#e8632a', icon: '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>' },
  'Burn.Opponents':{ color: '#e8632a', icon: '<path d="M12 3c1 4 5 5 5 9a5 5 0 01-10 0c0-2 1-3 2.2-4 .2 2 1 2.8 1.8 3-1-3 .5-5 1-8z"/>' },
  'Group Slug':    { color: '#c43d5a', icon: '<path d="M12 20s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.5-7 9-7 9z"/><path d="M4 4l16 16"/>' },
  'Stax':          { color: '#6b7280', icon: '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 018 0v3"/>' },
  'Hatebear':      { color: '#a9744f', icon: '<circle cx="7" cy="10" r="1.8"/><circle cx="12" cy="8.5" r="1.8"/><circle cx="17" cy="10" r="1.8"/><path d="M7.5 15a4.5 4.5 0 009 0c0-2-2-3-4.5-3s-4.5 1-4.5 3z"/>' },
  'Anthem':        { color: '#d4a017', icon: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>' },
  'Evasion':       { color: '#2fb6c4', icon: '<path d="M3 12c4-4 7-1.5 9-7 2 5.5 5 3 9 7-4 1.5-7-.5-9 2.5-2-3-5-1-9-2.5z"/>' },
  'Pump':          { color: '#7cb342', icon: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>' },
  'Combat Trick':  { color: '#e0a020', icon: '<path d="M13 2L4 14h7l-2 8 9-12h-7z"/>' },
  'Bite':          { color: '#5a8a3c', icon: '<path d="M4 6h16v2c0 4-3 5-4 9-1-4-2-5-4-5s-3 1-4 5c-1-4-4-5-4-9z"/>' },
  'Extra Combat':  { color: '#d65a31', icon: '<path d="M5 5l9 9M19 5l-9 9M3 17l3 3M21 17l-3 3"/>' },
  'Attack Trigger':{ color: '#b5482a', icon: '<path d="M6 11V8a2 2 0 014 0M10 11V7a2 2 0 014 0v4M14 11V8a2 2 0 014 0v6a6 6 0 01-6 6H9l-4-4 1-1 3 2"/>' },
  'Saboteur':      { color: '#5e548e', icon: '<path d="M12 3l6 4c0 8-2 12-6 14-4-2-6-6-6-14z"/>' },
  'Token Maker':   { color: '#1fa8a0', icon: '<rect x="3" y="3" width="11" height="11" rx="1.5"/><path d="M19 11v8m-4-4h8"/>' },
  'Blink':         { color: '#6cc4e8', icon: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>' },
  'Copy':          { color: '#8b6fd8', icon: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/>' },
  'Treasure':      { color: '#d4af37', icon: '<path d="M6 9l-2 4 8 9 8-9-2-4z"/><path d="M4 13h16M9 4h6l3 5M9 4L6 9M15 4l3 5"/>' },
  'Lifegain':      { color: '#e066a3', icon: '<path d="M12 20s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.5-7 9-7 9z"/><path d="M12 9v5m-2.5-2.5h5"/>' },
  'Discard':       { color: '#8a5cb0', icon: '<rect x="3" y="3" width="10" height="13" rx="1.5"/><path d="M18 15v6m-3-3l3 3 3-3"/>' },
  'Mill':          { color: '#5f7da8', icon: '<path d="M4 6h11M4 10h11M4 14h7"/><path d="M19 8v9m-3-3l3 3 3-3"/>' },
  'Wheel':         { color: '#d98324', icon: '<path d="M20 11A8 8 0 105.7 6.3"/><path d="M20 3v4h-4"/>' },
  'Landfall':      { color: '#7a9a3e', icon: '<path d="M12 3v11m-4-4l4 4 4-4"/><path d="M4 20h16"/>' },
  'Recursion':     { color: '#9159c4', icon: '<path d="M4 12a8 8 0 0114-5"/><path d="M18 3v4h-4"/><path d="M20 12a8 8 0 01-14 5"/><path d="M6 21v-4h4"/>' },
  'Reanimate':     { color: '#4a7a52', icon: '<path d="M5 21V11a7 7 0 0114 0v10"/><path d="M12 18v-9m-3 3l3-3 3 3"/>' },
  'Graveyard Cast':{ color: '#6b6f8a', icon: '<path d="M5 21V11a7 7 0 0114 0v10"/><path d="M12 8v6m-3-3h6"/>' },
  'Self-Mill':     { color: '#5c7a9a', icon: '<path d="M12 3v9m-3-3l3 3 3-3"/><path d="M4 13a8 8 0 0016 0"/>' },
  'Sac Outlet':    { color: '#b04a4a', icon: '<path d="M5 19l9-9 1 1-9 9-2 1z"/><path d="M14 7l3-3 3 3-3 3z"/>' },
  'Death Trigger': { color: '#4b4f5a', icon: '<path d="M5 11a7 7 0 1114 0v3l-1.5 1.5V19H7.5v-3.5L6 14z"/><circle cx="9.2" cy="11" r="1.3"/><circle cx="14.8" cy="11" r="1.3"/>' },
  'Drain':         { color: '#a93f8a', icon: '<path d="M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z"/><path d="M9 14h6"/>' },
  'Sac Synergy':   { color: '#9a5a4a', icon: '<circle cx="8.5" cy="12" r="4.5"/><circle cx="15.5" cy="12" r="4.5"/>' },
};

function _tagBadgeSvg(inner) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/**
 * Role tag chosen for the single per-card badge (and Badge sort).
 * Priority: manually-set primary → manually-set secondary → default role-tag
 * order from `_roleTagsForCard` (Land → Commander → Scryfall auto). "First
 * listed" among multiple primaries/secondaries means that same array order.
 * Only explicit stored tiers count as manual (`_getCardCustomTagTierRaw`).
 */
/**
 * The tag a card's badge stands for, under the current badge mode.
 *
 * Primary and secondary look at every tag on the card, not just its default
 * role tags — a tag you made and marked primary is exactly the thing you asked
 * the badge to show. They paint nothing when the card has no tag at that tier,
 * which is the point: the board then shows only the cards you have ranked.
 */
function _badgeTagForCard(card) {
  const mode = typeof deckTagBadgeMode === 'string' ? deckTagBadgeMode : 'default';
  if (mode === 'off') return null;
  let roles = [];
  try {
    roles = (typeof _roleTagsForCard === 'function') ? (_roleTagsForCard(card) || []) : [];
  } catch (_) {
    roles = [];
  }
  if (mode === 'primary' || mode === 'secondary') {
    if (typeof _getCardCustomTagTierRaw !== 'function') return null;
    const seen = new Set(roles.map(t => String(t).toLowerCase()));
    const extra = (card?.customTags || []).filter(t => !seen.has(String(t).toLowerCase()));
    for (const tag of [...roles, ...extra]) {
      if (_getCardCustomTagTierRaw(card, tag) === mode) return tag;
    }
    return null;
  }
  return roles[0] || null;
}

/** Badge HTML for a card's role tag (Primary → Secondary → default role order). */
function _defaultTagBadgeHtml(card, opts = {}) {
  const tag = _badgeTagForCard(card);
  const meta = tag ? badgeMetaForTag(tag) : null;
  if (!meta) return '';
  if (!deckTagBadgesEnabled) return '';
  const corner = opts.variant === 'corner' ? ' deck-tag-badge--corner' : '';
  const safeTag = escapeHtml(tag);
  // No native `title`: it never fires on touch and is clipped inside grid tiles.
  // We paint a custom bubble instead — hover on desktop, tap on touch.
  return `<span class="deck-tag-badge${corner}" style="--badge-color:${meta.color}" data-tag-badge="${safeTag}" role="img" aria-label="${safeTag}" onpointerdown="event.stopPropagation()" onclick="_toggleTagBadgeTip(event,this)">${_tagBadgeSvg(meta.icon)}</span>`;
}

// ─── Role-tag badge explainer bubble (hover on desktop, tap on touch) ─────────
// A single floating element reused for every badge. position:fixed + viewport
// coords from getBoundingClientRect, so it's never clipped by the deck tiles.
let _tagBadgeTipEl = null;
let _tagBadgeTipAnchor = null;

function _tagTipTouchMode() {
  return !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
}

function _ensureTagBadgeTip() {
  if (_tagBadgeTipEl && document.body.contains(_tagBadgeTipEl)) return _tagBadgeTipEl;
  const el = document.createElement('div');
  el.className = 'tag-badge-tip';
  el.setAttribute('role', 'tooltip');
  document.body.appendChild(el);
  _tagBadgeTipEl = el;
  return el;
}

function _showTagBadgeTip(badge) {
  if (!badge) return;
  if (_tagBadgeTipAnchor === badge && _tagBadgeTipEl && _tagBadgeTipEl.classList.contains('show')) return;
  const tag = badge.getAttribute('data-tag-badge');
  if (!tag) return;
  const tip = _ensureTagBadgeTip();
  tip.textContent = tag;
  _tagBadgeTipAnchor = badge;
  tip.classList.add('show');
  _positionTagBadgeTip(badge, tip);
}

function _positionTagBadgeTip(badge, tip) {
  const r = badge.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight, pad = 6;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(pad, Math.min(left, window.innerWidth - tw - pad));
  let top = r.top - th - 8;
  if (top < pad) top = r.bottom + 8;        // flip below when there's no room above
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function _hideTagBadgeTip() {
  if (_tagBadgeTipEl) _tagBadgeTipEl.classList.remove('show');
  _tagBadgeTipAnchor = null;
}

function _toggleTagBadgeTip(e, badge) {
  if (e) { e.stopPropagation(); e.preventDefault(); }
  if (!_tagTipTouchMode()) { _showTagBadgeTip(badge); return; }  // desktop: hover owns it
  if (_tagBadgeTipAnchor === badge) _hideTagBadgeTip();
  else _showTagBadgeTip(badge);
}

(function _initTagBadgeTips() {
  if (typeof document === 'undefined') return;
  document.addEventListener('mouseover', e => {
    if (_tagTipTouchMode()) return;
    const t = e.target;
    const badge = t && t.closest ? t.closest('.deck-tag-badge') : null;
    if (badge) _showTagBadgeTip(badge);
  });
  document.addEventListener('mouseout', e => {
    if (_tagTipTouchMode()) return;
    const t = e.target;
    const badge = t && t.closest ? t.closest('.deck-tag-badge') : null;
    if (!badge || _tagBadgeTipAnchor !== badge) return;
    const to = e.relatedTarget;
    if (to && to.closest && to.closest('.deck-tag-badge') === badge) return;  // moved within badge
    _hideTagBadgeTip();
  });
  // Badge taps stopPropagation, so this only fires for taps elsewhere → dismiss.
  document.addEventListener('click', () => { if (_tagBadgeTipAnchor) _hideTagBadgeTip(); });
  window.addEventListener('scroll', () => { if (_tagBadgeTipAnchor) _hideTagBadgeTip(); }, true);
  window.addEventListener('resize', () => { if (_tagBadgeTipAnchor) _hideTagBadgeTip(); });
})();

/**
 * Which tags the deck-list badges stand for: off, the card's own default role
 * tags, or the tags you have marked primary or secondary on it.
 *
 * It used to be a plain on/off toggle that always painted primary-then-
 * secondary-then-default, so there was no way to ask "show me only what I
 * called primary". Migrates the old 1/0 setting: on becomes Default.
 */
const DECK_BADGE_MODES = ['off', 'default', 'primary', 'secondary'];
let deckTagBadgeMode = (() => {
  const saved = localStorage.getItem('mtg_deck_tag_badge_mode');
  if (DECK_BADGE_MODES.includes(saved)) return saved;
  return localStorage.getItem('mtg_deck_tag_badges') === '0' ? 'off' : 'default';
})();
// Kept as a derived flag: plenty of code asks only whether badges show at all.
let deckTagBadgesEnabled = deckTagBadgeMode !== 'off';

function _applyDeckTagBadgesSetting() {
  deckTagBadgesEnabled = deckTagBadgeMode !== 'off';
  const sel = document.getElementById('deckTagBadgeModeSelect');
  if (sel && sel.value !== deckTagBadgeMode) sel.value = deckTagBadgeMode;
  if (typeof _glassSelectSyncLabels === 'function') _glassSelectSyncLabels();
}

function setDeckTagBadgeMode(mode) {
  deckTagBadgeMode = DECK_BADGE_MODES.includes(mode) ? mode : 'default';
  localStorage.setItem('mtg_deck_tag_badge_mode', deckTagBadgeMode);
  localStorage.setItem('mtg_deck_tag_badges', deckTagBadgeMode === 'off' ? '0' : '1');
  _applyDeckTagBadgesSetting();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) renderDeckList(deck);
}
globalThis.setDeckTagBadgeMode = setDeckTagBadgeMode;

// Kept for anything still calling it: cycles off ↔ the last real mode.
function toggleDeckTagBadges() {
  setDeckTagBadgeMode(deckTagBadgeMode === 'off' ? 'default' : 'off');
}

/**
 * Badges made by the user for their own tags: tag name → symbol + colour.
 *
 * Per account rather than per device — a tag's badge is part of what the tag
 * means — so it rides in preferences with the tag catalogue itself.
 */
let deckTagBadges = {};

function _normBadgeKey(tag) {
  return String(tag || '').trim().toLowerCase();
}

/** The badge for a tag: the user's if they made one, else the built-in. */
function badgeMetaForTag(tag) {
  if (!tag) return null;
  const custom = deckTagBadges[_normBadgeKey(tag)];
  if (custom && custom.icon && BADGE_SYMBOLS[custom.icon]) {
    return { color: custom.color || '#5aa9f0', icon: BADGE_SYMBOLS[custom.icon] };
  }
  return DEFAULT_TAG_BADGE[tag] || null;
}

function setTagBadge(tag, icon, color) {
  const key = _normBadgeKey(tag);
  if (!key) return false;
  if (!icon) delete deckTagBadges[key];
  else deckTagBadges[key] = { icon, color: color || '#5aa9f0', label: String(tag).trim() };
  save('prefs');
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) renderDeckList(deck);
  return true;
}
globalThis.setTagBadge = setTagBadge;
globalThis.badgeMetaForTag = badgeMetaForTag;

let _tagOverridesByOracleId = new Map();  // oracleId -> { addTags:string[], removeTags:string[], updatedAt:number, cardName?:string }
let _tagOverridesLoaded = false;
let _tagOverridesLoadPromise = null;
let _tagSettingsTarget = null;            // { oracleId, cardName, defaultTags:Set, add:Set, remove:Set }
const _SCRY_TAG_SCHEMA_VERSION = '5';
function _isUuidLike(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '').trim());
}
try {
  const prev = sessionStorage.getItem('mtg_scry_tag_schema_v') || '';
  if (prev !== _SCRY_TAG_SCHEMA_VERSION) {
    _scryTagsByOracleId.clear();
    _scryOracleByPrintId.clear();
    sessionStorage.setItem('mtg_scry_tag_schema_v', _SCRY_TAG_SCHEMA_VERSION);
  }
} catch (_) {}


// Returns the active deck from either decks[] or sharedDecks[]
function getActiveDeck() {
  const deck = activeDeckIsShared
    ? sharedDecks.find(d => d.id === activeDeckId)
    : decks.find(d => d.id === activeDeckId);
  return deck ? _ensureDeckZones(deck) : null;
}

/** Migrate legacy `sideboard` (maybe board) → `maybeboard` + optional match `sideboard`. */
function _ensureDeckZones(deck) {
  if (!deck) return deck;
  if (!Array.isArray(deck.adds)) deck.adds = [];
  if (!Array.isArray(deck.cuts)) deck.cuts = [];
  if (typeof _dedupeDeckMainboardCards === 'function') _dedupeDeckMainboardCards(deck);
  if (deck.zoneLayout === 2) {
    if (!Array.isArray(deck.maybeboard)) deck.maybeboard = [];
    if (!Array.isArray(deck.sideboard)) deck.sideboard = [];
    if (deck.sideboardEnabled == null) deck.sideboardEnabled = false;
    return deck;
  }
  if (deck.maybeboard == null) {
    deck.maybeboard = Array.isArray(deck.sideboard) ? deck.sideboard.slice() : [];
    deck.sideboard = [];
  }
  if (!Array.isArray(deck.sideboard)) deck.sideboard = [];
  if (deck.sideboardEnabled == null) deck.sideboardEnabled = false;
  deck.zoneLayout = 2;
  return deck;
}

function _deckMaybeBoard(deck) {
  _ensureDeckZones(deck);
  if (!deck.maybeboard) deck.maybeboard = [];
  return deck.maybeboard;
}

function _deckMatchSideboard(deck) {
  _ensureDeckZones(deck);
  if (!deck.sideboard) deck.sideboard = [];
  return deck.sideboard;
}

function _deckMatchSideboardEnabled(deck) {
  _ensureDeckZones(deck);
  return !!deck.sideboardEnabled;
}

// ── Adds & Cuts planning zones (deck.adds / deck.cuts, gated by the user-wide toggle) ──
// Adds: cards planned to go in — shown in the deck list; deck-size count stays as-is until applied.
// Cuts: copies of mainboard cards planned to come out — the real card stays in the deck until cut.
// Commander Gameplan (and semantic "after swaps" analysis) treat adds as mainboard and cuts as out.
// The toggle (Settings → Adds & Cuts, like deck ownership) only shows/hides the feature;
// each deck's adds/cuts pools are kept, so turning it back on restores the plan.

function _deckPlannedAdds(deck) {
  _ensureDeckZones(deck);
  if (!deck.adds) deck.adds = [];
  return deck.adds;
}

function _deckPlannedCuts(deck) {
  _ensureDeckZones(deck);
  if (!deck.cuts) deck.cuts = [];
  return deck.cuts;
}

/** Mark intentional empty plan so the server won't treat the write as a stale wipe. */
function _flagClearedPlanningIfEmpty(deck) {
  if (!deck) return;
  const adds = Array.isArray(deck.adds) ? deck.adds : [];
  const cuts = Array.isArray(deck.cuts) ? deck.cuts : [];
  if (!adds.length && !cuts.length) deck.clearAddsCuts = true;
}

function _deckSwapsEnabled() {
  return typeof deckSwapsFeatureEnabled === 'undefined' || deckSwapsFeatureEnabled !== false;
}

/** Swap projection label — plain text (iOS can mangle the → glyph in tight headers). */
function _deckSwapsProjectedLabel(projected) {
  return `(after swaps: ${projected})`;
}

function _deckSwapsProjectedHtml(projected, title) {
  const tip = title || 'Deck size if all planned adds and cuts were applied';
  return ` <span class="deck-swaps-projected" title="${tip}">${_deckSwapsProjectedLabel(projected)}</span>`;
}

function _deckZoneIsPlanning(zone) {
  return zone === 'add' || zone === 'cut';
}

function _deckExtraPoolsForAlloc(deck) {
  if (!deck) return [];
  _ensureDeckZones(deck);
  const pools = [..._deckMaybeBoard(deck)];
  if (_deckMatchSideboardEnabled(deck)) pools.push(..._deckMatchSideboard(deck));
  // Planned adds hold their own copies; planned cuts reference mainboard cards
  // already allocated, so including them would double-count.
  if (_deckSwapsEnabled(deck)) pools.push(..._deckPlannedAdds(deck));
  return pools;
}

function _deckAllZoneCards(deck) {
  if (!deck) return [];
  return [...(deck.cards || []), ..._deckExtraPoolsForAlloc(deck)];
}

function _deckZoneCollapseKey(zone, deckId) {
  return `mtg_deck_${zone}_collapsed_${deckId || 'none'}`;
}

function _deckZoneCollapsed(zone) {
  const deck = getActiveDeck();
  if (!deck) return false;
  return localStorage.getItem(_deckZoneCollapseKey(zone, deck.id)) === '1';
}

function toggleDeckExtraZoneCollapsed(zone) {
  const deck = getActiveDeck();
  if (!deck) return;
  const key = _deckZoneCollapseKey(zone, deck.id);
  localStorage.setItem(key, _deckZoneCollapsed(zone) ? '0' : '1');
  renderDeckList(deck);
}

/** Bring every extra zone back — what the collapsed column's square button does. */
function expandAllDeckExtraZones() {
  const deck = getActiveDeck();
  if (!deck) return;
  ['mb', 'sb', 'add', 'cut'].forEach(z => {
    try { localStorage.setItem(_deckZoneCollapseKey(z, deck.id), '0'); } catch (_) { /* private mode */ }
  });
  renderDeckList(deck);
}
globalThis.expandAllDeckExtraZones = expandAllDeckExtraZones;

function _handleDeckExtraZoneToggleClick(e) {
  const btn = e.target.closest('[data-zone-toggle]');
  if (!btn) return false;
  e.preventDefault();
  e.stopPropagation();
  toggleDeckExtraZoneCollapsed(btn.dataset.zoneToggle);
  return true;
}

function _deckExtraZonesExpanded(deck) {
  const mbOpen = !_deckZoneCollapsed('mb');
  const sbOpen = _deckMatchSideboardEnabled(deck) && !_deckZoneCollapsed('sb');
  const addOpen = _deckSwapsEnabled(deck) && !_deckZoneCollapsed('add');
  const cutOpen = _deckSwapsEnabled(deck) && !_deckZoneCollapsed('cut');
  return mbOpen || sbOpen || addOpen || cutOpen;
}

function _deckExtraZoneColumnPx(deck) {
  if (!_deckExtraZonesExpanded(deck)) return _DECK_EXTRA_ZONE_PILL_W;
  // Desktop zones sit in glass boxes — widen the column by the box chrome
  // (padding + border) so card tiles inside keep their full size. Phones keep
  // the original bare zones (mobile.css reverts the boxes there).
  return deckCardSize + 6 + (_deckIsPhone() ? 0 : 56);
}

/** Phone-width viewport — same breakpoint as mobile.css (tablets are 769px+). */
function _deckIsPhone() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches;
}

/**
 * Phones get the default Architecture view only — the panel-layout and card-mode
 * toggles are hidden there, so a stacked or visual preference picked on desktop
 * would otherwise strand a phone in a mode with no control to leave it by.
 * Deliberately does not touch localStorage: the desktop preference survives, and
 * the same browser at a wider width still opens in whatever mode it was left in.
 */
function _archForceMobileDefaults() {
  if (!_deckIsPhone()) return;
  archPanelLayout = 'horizontal';
  archCardMode = 'text';
}

function _deckZonesBesideMainboard(el, deck, numCols) {
  const zoneW = _deckExtraZoneColumnPx(deck);
  const cols = Math.max(1, numCols || 1);
  const mainW = cols * (deckCardSize + 36);
  return el.clientWidth >= mainW + zoneW + 44;
}

function _deckExtraZonesWrapOpenHtml(deck, innerHtml, extraClass = '') {
  const expanded = _deckExtraZonesExpanded(deck);
  const w = _deckExtraZoneColumnPx(deck);
  const cls = `deck-extra-zones-wrap${expanded ? ' is-expanded' : ''}${extraClass ? ` ${extraClass}` : ''}`;
  const style = `width:${w}px;min-width:0;max-width:${w}px;overflow:visible;box-sizing:border-box`;
  // With every zone collapsed there is nothing to read in four stacked header
  // pills — they become one square that brings them all back.
  const inner = expanded ? innerHtml
    : `<button type="button" class="decklist-collapse-btn deck-zones-reopen-btn is-rotated"
         onclick="expandAllDeckExtraZones()" title="Show maybe board, adds and cuts"
         aria-label="Show maybe board, adds and cuts">&#9662;</button>`;
  return `<div class="${cls}" style="${style}">${inner}</div>`;
}

function _deckStackZoneLayout(el, deck, isVertical) {
  const zoneW = _deckExtraZoneColumnPx(deck);
  let numCols = 1;
  let zonesBeside = false;
  if (_deckIsPhone()) {
    // phone: single column — decklist on top, zones stacked below
  } else if (isVertical) {
    numCols = _calcVertColCount(el, deck, true);
    zonesBeside = _deckZonesBesideMainboard(el, deck, numCols);
    if (!zonesBeside) numCols = _calcVertColCount(el, deck, false);
  } else {
    zonesBeside = el.clientWidth >= deckCardSize + zoneW + 80;
  }
  const layoutClass = zonesBeside ? ' deck-stack-view--zones-beside' : ' deck-stack-view--zones-below';
  const stackStyle = `--deck-extra-zone-w:${zoneW}px`;
  return { numCols, zonesBeside, layoutClass, stackStyle };
}

function _deckExtraZoneSectionStyle() {
  return 'width:100%;max-width:100%;min-width:0;box-sizing:border-box';
}

function setDeckSideboardEnabled(enabled) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  _ensureDeckZones(deck);
  deck.sideboardEnabled = !!enabled;
  saveActiveDeck(deck);
  renderActiveDeck();
}

function toggleDeckSideboardEnabled() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  setDeckSideboardEnabled(!_deckMatchSideboardEnabled(deck));
}

function renderDeckSideboardEnabledBtn() {
  const btn = document.getElementById('deckSideboardEnabledBtn');
  if (!btn) return;
  const deck = getActiveDeck();
  const on = !!(deck && _deckMatchSideboardEnabled(deck));
  btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><rect x="2" y="3" width="12" height="10" rx="1"/><path d="M3 6.5h10M3 9.5h6"/></svg>${toggleRowHtml('Sideboard')}`;
  // "On" reads as the Badges button's active state, not teal text on a teal outline.
  btn.style.color = '';
  btn.style.borderColor = '';
  btn.classList.toggle('active', on);
}

function _syncDeckSideboardToggle() {
  const btn = document.getElementById('deckSideboardEnabledBtn');
  if (!btn) return;
  const deck = getActiveDeck();
  const show = deck && !activeDeckIsShared;
  btn.style.display = show ? '' : 'none';
  if (show) renderDeckSideboardEnabledBtn();
}

/** User-wide Deck Goal / semantic-analysis toggle — mirrors the Adds & Cuts setting. */
function _deckGoalEnabled() {
  return typeof deckGoalFeatureEnabled === 'undefined' || deckGoalFeatureEnabled !== false;
}

function toggleDeckGoalSetting() {
  deckGoalFeatureEnabled = !deckGoalFeatureEnabled;
  localStorage.setItem('mtg_deck_goal', deckGoalFeatureEnabled ? '1' : '0');
  renderDeckGoalSettingBtn();
  _e2AnalysisCache = { key: null, data: null };
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck && typeof renderDeckList === 'function') renderDeckList(deck);
  showNotif(deckGoalFeatureEnabled
    ? 'Deck goal analysis enabled — pick Classic, Hybrid, or Semantic in the suggestion panels'
    : 'Deck goal analysis hidden — suggestions use the classic role heuristics');
}

function renderDeckGoalSettingBtn() {
  const btn = document.getElementById('settingsDeckGoalBtn');
  if (!btn) return;
  const on = _deckGoalEnabled();
  btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.5"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2"/></svg>${toggleRowHtml('Deck goal analysis')}`;
  // Menu rows show "on" as the shared active state, not teal text + outline.
  btn.style.color = '';
  btn.style.borderColor = '';
  btn.classList.toggle('active', !!on);
}

// Developer/admin kill switch for the Hybrid (wizard) suggestion mode. Off removes
// the Hybrid option from the suggestion-panel toggles entirely; anyone parked on
// Hybrid is coerced to Semantic. Data (deck plans, wizard prefs) is never cleared.
function _hybridFeatureEnabled() {
  try { return localStorage.getItem('mtg_hybrid_adds') !== '0'; }
  catch { return true; }
}

function toggleHybridAddsSetting() {
  const next = !_hybridFeatureEnabled();
  try { localStorage.setItem('mtg_hybrid_adds', next ? '1' : '0'); } catch { /* quota */ }
  if (!next && _suggestAlgoMode === 'hybrid') setSuggestAlgoMode('semantic');
  renderHybridAddsSettingBtn();
  _syncSuggestAlgoUI();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) { _renderCutSuggestions(deck); _renderAddSuggestions(deck); }
  showNotif(next
    ? 'Hybrid (wizard) suggestions enabled'
    : 'Hybrid (wizard) suggestions disabled — panels offer Classic and Semantic only');
}

function renderHybridAddsSettingBtn() {
  const btn = document.getElementById('settingsHybridAddsBtn');
  if (!btn) return;
  const on = _hybridFeatureEnabled();
  btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><path d="M6 2h4M7 2v4.5L3.5 12a1.5 1.5 0 0 0 1.3 2.2h6.4a1.5 1.5 0 0 0 1.3-2.2L9 6.5V2"/><path d="M5 10.5h6"/></svg>${toggleRowHtml('Hybrid adds')}`;
  // Menu rows show "on" as the shared active state, not teal text + outline.
  btn.style.color = '';
  btn.style.borderColor = '';
  btn.classList.toggle('active', !!on);
}

/**
 * User-wide Adds & Cuts toggle. Synced to the account (via /api/preferences),
 * not just localStorage — otherwise Safari and a Home Screen PWA (separate
 * localStorage per browser/app) can disagree on whether the whole Adds/Cuts
 * UI (zones, CUT/ADD badges, "after swaps" counts) even shows for the same
 * deck, which looks like a data bug but is really just this setting drifting
 * per device. Data (deck.adds/deck.cuts) is never cleared by this toggle.
 */
function toggleDeckSwapsSetting() {
  deckSwapsFeatureEnabled = !deckSwapsFeatureEnabled;
  localStorage.setItem('mtg_deck_swaps', deckSwapsFeatureEnabled ? '1' : '0');
  renderDeckSwapsSettingBtn();
  if (typeof renderDecks === 'function') renderDecks();
  if (typeof _renderDeckSearchGrid === 'function') _renderDeckSearchGrid();
  if (typeof save === 'function') save('prefs');
  showNotif(deckSwapsFeatureEnabled
    ? 'Adds & Cuts planning enabled for all decks (syncs across your devices)'
    : 'Adds & Cuts planning hidden — your planned adds and cuts are kept and come back when you re-enable it');
}

/** Custom tag badges arrive with the rest of the account's preferences. */
function applyTagBadgePrefsFromServer(prefs) {
  const v = prefs?.deck_tag_badges;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return;
  const next = {};
  for (const [key, def] of Object.entries(v)) {
    if (!def || typeof def !== 'object') continue;
    const icon = String(def.icon || '');
    if (!BADGE_SYMBOLS[icon]) continue;
    next[String(key).toLowerCase()] = {
      icon,
      color: /^#[0-9a-f]{6}$/i.test(String(def.color || '')) ? String(def.color).toLowerCase() : '#5aa9f0',
      label: String(def.label || key),
    };
  }
  deckTagBadges = next;
}
globalThis.applyTagBadgePrefsFromServer = applyTagBadgePrefsFromServer;

/** Apply the account's Adds & Cuts preference on login — server value wins over local cache. */
function applyDeckSwapsPrefsFromServer(prefs) {
  const v = prefs?.deck_swaps_enabled;
  if (typeof v !== 'boolean') return; // never saved server-side yet — keep local default
  if (deckSwapsFeatureEnabled === v) return;
  deckSwapsFeatureEnabled = v;
  try { localStorage.setItem('mtg_deck_swaps', v ? '1' : '0'); } catch { /* quota */ }
  renderDeckSwapsSettingBtn();
}

function renderDeckSwapsSettingBtn() {
  const btn = document.getElementById('settingsDeckSwapsBtn');
  if (!btn) return;
  const on = _deckSwapsEnabled();
  btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><path d="M2.5 5.5h9"/><path d="M9 3l2.5 2.5L9 8"/><path d="M13.5 10.5h-9"/><path d="M7 8l-2.5 2.5L7 13"/></svg>${toggleRowHtml('Adds &amp; Cuts')}`;
  // Menu rows show "on" as the shared active state, not teal text + outline.
  btn.style.color = '';
  btn.style.borderColor = '';
  btn.classList.toggle('active', !!on);
}

// Routes save to the right path depending on ownership.
// opts.planningOnly → owner or collaborator uses PATCH /decks/:id/planning (adds/cuts
// only). Bulk PUT/PATCH races and render-time prune must not wipe cut markers.
function saveActiveDeck(deck, opts) {
  if (opts && opts.planningOnly && typeof scheduleSaveSharedDeckPlanning === 'function') {
    scheduleSaveSharedDeckPlanning(deck, opts.planningImmediate ? { immediate: true } : undefined);
    return;
  }
  if (activeDeckIsShared) {
    if (typeof scheduleSaveSharedDeck === 'function') {
      scheduleSaveSharedDeck(deck);
    }
  } else {
    save('decks');
  }
}

function applyDeckSidebarState() {
  const detail = document.getElementById('deckDetailArea');
  if (!detail) return;
  detail.classList.toggle('sidebar-collapsed', deckSidebarCollapsed);
}

// The deck action cluster (Add cards / History / Manage Tags / ⋮) rides the deck
// header row next to the title. With a deck open the always-visible top row has
// nothing left to show — New Deck / Import are hidden and "All Decks" sits above
// the folder tabs — so it collapses and the deck header moves up into its place.
function _placeDeckActionCluster() {
  const cluster = document.getElementById('deckActionCluster');
  const header = document.getElementById('deckTopBar');
  const phone = window.matchMedia('(max-width: 768px)').matches;
  if (cluster) {
    cluster.style.display = activeDeckId ? 'flex' : 'none';
    // Phones give the actions their own row under the commander line — that is
    // .deck-back-row, which already sits between the commander and the folder
    // tabs. Wider screens keep them beside the title in #deckTopBar.
    // Moving the same node keeps ids, listeners, and the options dropdown's anchor intact.
    const backRow = document.querySelector('#activeDeckArea .deck-back-row');
    const target = (phone && backRow) ? backRow : header;
    if (target && cluster.parentElement !== target) target.appendChild(cluster);
    // Phones centre the wrapped button row instead of pushing it right.
    cluster.style.marginLeft = phone ? '' : 'auto';
  }
  const topBar = document.getElementById('deckBuilderTopBar');
  if (topBar) topBar.style.display = activeDeckId ? 'none' : 'flex';
  _placeDeckHeaderIcons();
}

// Every header control lives in #deckTopBar on all widths. Phones re-stack it
// into two rows — ⋮ / Add cards / Manage Tags on top, then the name with its
// ✓/✗, ⓘ and value badges — but purely through flex `order` in mobile.css, not
// by moving nodes. This function only restores the authored placement, which
// matters because earlier builds did relocate these three into .deck-back-row:
// a session that ran that code still has them there after a resize.
function _placeDeckHeaderIcons() {
  const titleRow = document.querySelector('#activeDeckArea .deck-top-title-row');
  const cluster = document.getElementById('deckActionCluster');
  if (!titleRow || !cluster) return;
  const info = document.getElementById('deckInfoBadge');
  const addBtn = document.getElementById('deckBuilderVoiceBtn');
  const tagsBtn = document.getElementById('deckManageTagsBtn');
  if (info && info.parentElement !== titleRow) {
    titleRow.insertBefore(info, document.getElementById('deckGameChangerBadge'));
  }
  const menuWrap = document.getElementById('deckTopMenuWrap');
  for (const el of [addBtn, tagsBtn]) {
    if (el && el.parentElement !== cluster) cluster.insertBefore(el, menuWrap);
  }
}
window.addEventListener('resize', _placeDeckActionCluster);

function setDeckGroupBy(val) {
  if (val === 'custom_tag') val = 'tag_all';
  deckGroupBy = val;
  localStorage.setItem('mtg_deck_group_by', deckGroupBy);
  const sel = document.getElementById('deckGroupBySelect');
  if (sel && sel.value !== deckGroupBy) sel.value = deckGroupBy;
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

/**
 * Sort by the number on the card, not always TCG — otherwise a CK-primary user sees a
 * list ordered by prices that aren't the ones being displayed. `primary` is resolved
 * once per sort by the caller: this runs inside a comparator, and letting
 * getPrimaryPriceForCard resolve it re-read localStorage on every comparison.
 */
function _deckCardSortPrice(c, primary) {
  if (typeof getPrimaryPriceForCard === 'function') return Number(getPrimaryPriceForCard(c, primary)) || 0;
  if (typeof getTCGPriceForCard === 'function') return Number(getTCGPriceForCard(c)) || 0;
  return Number(c?.priceTCG) || 0;
}

/**
 * Sort key for "Coloring" — round the hue wheel, uncoloured cards last.
 *
 * Hue rather than hex so colours that look alike land together however they
 * were picked; the two are unrelated orders (#ff0000 and #ff0010 are adjacent
 * hues but far apart as strings).
 */
function _deckCardColorSortKey(card) {
  const hex = typeof cardColorHex === 'function' ? cardColorHex(card) : null;
  if (!hex) return 1e6;
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 1e5 + Math.round(max * 100);      // greys together, before "none"
  let h = 0;
  if (max === r) h = 60 * (((g - b) / d) % 6);
  else if (max === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  return (h + 360) % 360;
}

/** Sort key for "Badge" sort — same tag as the painted badge; un-badged last. */
function _deckCardBadgeSortKey(card) {
  const tag = (typeof _badgeTagForCard === 'function' ? _badgeTagForCard(card) : null) || '';
  // Prefix so badged cards ('0…') always sort before un-badged ('1'), locale-safe.
  return tag ? '0' + tag : '1';
}

// `cardOf` lets callers sort wrappers around a card (architecture rows) with the
// same comparator the grid and list views use.
function _deckStackSortCards(items, cardOf) {
  const dir = deckStackSortDir === 'desc' ? -1 : 1;
  const card = typeof cardOf === 'function' ? cardOf : (x => x || {});
  const pricePrimary = deckStackSort === 'price' && typeof getPrimaryPriceVendor === 'function'
    ? getPrimaryPriceVendor()
    : null;
  const tieName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
  return items.slice().sort((x, y) => {
    const a = card(x);
    const b = card(y);
    let cmp = 0;
    if (deckStackSort === 'cmc') {
      cmp = (a.cmc || 0) - (b.cmc || 0);
    } else if (deckStackSort === 'mana') {
      cmp = (a.cmc || 0) - (b.cmc || 0);
      if (cmp === 0) cmp = String(a.mana || '').localeCompare(String(b.mana || ''));
    } else if (deckStackSort === 'price') {
      cmp = _deckCardSortPrice(a, pricePrimary) - _deckCardSortPrice(b, pricePrimary);
    } else if (deckStackSort === 'badge') {
      cmp = _deckCardBadgeSortKey(a).localeCompare(_deckCardBadgeSortKey(b), undefined, { sensitivity: 'base' });
    } else if (deckStackSort === 'coloring') {
      cmp = _deckCardColorSortKey(a) - _deckCardColorSortKey(b);
    } else {
      cmp = tieName(a, b);
    }
    if (cmp === 0) cmp = tieName(a, b);
    return cmp * dir;
  });
}

function setDeckStackSort(val) {
  deckStackSort = _DECK_STACK_SORT_KEYS.has(val) ? val : 'name';
  localStorage.setItem('mtg_deck_stack_sort', deckStackSort);
  const sel = document.getElementById('deckStackSortSelect');
  if (sel && sel.value !== deckStackSort) sel.value = deckStackSort;
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function setDeckStackSortDir(val) {
  deckStackSortDir = val === 'desc' ? 'desc' : 'asc';
  localStorage.setItem('mtg_deck_stack_sort_dir', deckStackSortDir);
  const sel = document.getElementById('deckStackSortDirSelect');
  if (sel && sel.value !== deckStackSortDir) sel.value = deckStackSortDir;
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function _syncDeckStackSortControls() {
  const sortSel = document.getElementById('deckStackSortSelect');
  const dirSel = document.getElementById('deckStackSortDirSelect');
  if (sortSel && sortSel.value !== deckStackSort) sortSel.value = deckStackSort;
  if (dirSel && dirSel.value !== deckStackSortDir) dirSel.value = deckStackSortDir;
}

// ── Glass dropdowns for the deck-list toolbar ─────────────────────────────────
// The native <select>s stay in the DOM (hidden) as the source of truth — every
// existing setter reads/writes their .value — and each gets a pill trigger
// button plus a frosted menu. Labels resync on every renderDeckList.
const _GLASS_DD_CARET = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:11px;height:11px;opacity:0.6;flex-shrink:0"><path d="M4 6.5 8 10.5 12 6.5"/></svg>';

function _glassMenuCloseAll() {
  document.querySelectorAll('.glass-menu').forEach(m => m.remove());
}
document.addEventListener('click', _glassMenuCloseAll);
document.addEventListener('keydown', e => { if (e.key === 'Escape') _glassMenuCloseAll(); });

// Icons for fixed-label triggers, by select id — the Badges control keeps the
// shield it has always had.
const _GLASS_STATIC_ICONS = {
  deckTagBadgeModeSelect: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0"><path d="M8 1.8l5 1.8v3.4c0 3.3-2.3 5.3-5 6.2-2.7-.9-5-2.9-5-6.2V3.6z"/></svg>',
};

function _glassSelectSyncLabels() {
  document.querySelectorAll('select[data-glassified]').forEach(sel => {
    // Dynamically built selects often have no id, so the trigger is linked
    // directly rather than looked up by `${id}GlassBtn`.
    const btn = sel._glassBtn || (sel.id ? document.getElementById(sel.id + 'GlassBtn') : null);
    if (!btn || !btn.isConnected) return;
    const opt = sel.options[sel.selectedIndex];
    // A select can keep a fixed trigger: the same icon and word whatever is
    // chosen, lit when the choice is anything but the "off" one. That is the
    // Badges control — it was a toggle button, and it should still read as one
    // even though choosing between four things now happens in its menu.
    const staticLabel = sel.dataset.glassStatic;
    if (staticLabel) {
      const icon = _GLASS_STATIC_ICONS[sel.id] || '';
      btn.innerHTML = `${icon}<span class="glass-dd-text">${escapeHtml(staticLabel)}</span>`;
      const offValue = sel.dataset.glassOffValue;
      const on = offValue == null ? true : sel.value !== offValue;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = `${staticLabel}: ${opt ? opt.text : ''}`;
      btn.disabled = sel.disabled;
      return;
    }
    const prefix = sel.dataset.glassLabel;
    // The label goes in a span so it can be clipped: as a bare text node it was
    // an anonymous flex item, which no rule can reach, and a long option ran
    // straight out of both sides of the trigger.
    btn.innerHTML = (prefix ? `<span class="glass-dd-prefix">${escapeHtml(prefix)}</span>` : '')
      + `<span class="glass-dd-text">${escapeHtml(opt ? (opt.dataset.glassText || opt.text) : '')}</span>${_GLASS_DD_CARET}`;
    btn.disabled = sel.disabled;
  });
  const dirSel = document.getElementById('deckStackSortDirSelect');
  // _glassSelectEnsure names the trigger `${select.id}GlassBtn`, so this is
  // deckStackSortDirSelectGlassBtn — the old shorter id matched nothing, and the
  // direction box kept the dropdown caret this line exists to strip.
  const dirBtn = document.getElementById('deckStackSortDirSelectGlassBtn');
  if (dirSel && dirBtn) dirBtn.textContent = dirSel.value === 'desc' ? '↓' : '↑';
}

const _GLASS_CHEVRON_RIGHT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:11px;height:11px;flex-shrink:0" aria-hidden="true"><path d="M6 4 10 8 6 12"/></svg>';
const _GLASS_CHEVRON_LEFT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:11px;height:11px;flex-shrink:0" aria-hidden="true"><path d="M10 4 6 8 10 12"/></svg>';

// Menu pages an option can open in place of closing the menu, named by the
// option's data-glass-panel. Each fills `menu` below the back row.
const _GLASS_MENU_PANELS = {
  deckTagPick: _renderDeckTagPickPanel,
};

function _glassMenuOpen(sel, wrap) {
  const menu = document.createElement('div');
  menu.className = 'glass-menu';

  const choose = opt => {
    if (sel.value !== opt.value) {
      sel.value = opt.value;
      sel.dispatchEvent(new Event('change')); // runs the select's inline onchange
    }
    _glassSelectSyncLabels();
  };
  const addRow = (parent, text, selected, onClick) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'glass-menu-item' + (selected ? ' selected' : '');
    item.textContent = text;
    item.addEventListener('click', onClick);
    parent.appendChild(item);
    return item;
  };
  // Moving between pages keeps the menu open, so the click must not reach the
  // document listener that closes it.
  const addPageRow = (text, selected, open) => {
    const item = addRow(menu, text, selected, e => { e.stopPropagation(); open(); });
    item.classList.add('glass-menu-item--drill');
    item.insertAdjacentHTML('beforeend', _GLASS_CHEVRON_RIGHT);
  };
  const startPage = (backLabel, goBack) => {
    menu.replaceChildren();
    if (!backLabel) return;
    const back = addRow(menu, backLabel, false, e => { e.stopPropagation(); goBack(); });
    back.classList.add('glass-menu-item--back');
    back.setAttribute('aria-label', `Back from ${backLabel}`);
    back.insertAdjacentHTML('afterbegin', _GLASS_CHEVRON_LEFT);
  };
  const refit = () => { if (menu.isConnected) _glassMenuFit(menu, wrap); };

  const showPanel = (opt, goBack) => {
    startPage(opt.text, goBack);
    _GLASS_MENU_PANELS[opt.dataset.glassPanel](menu);
    refit();
  };
  // `parent` is the <select> for the first page, or one of its <optgroup>s.
  const showPage = parent => {
    startPage(parent === sel ? '' : parent.label, () => showPage(sel));
    for (const node of parent.children) {
      if (node.hidden) continue;
      if (node.tagName === 'OPTGROUP') {
        addPageRow(node.label, node.contains(sel.options[sel.selectedIndex]), () => showPage(node));
      } else if (_GLASS_MENU_PANELS[node.dataset.glassPanel]) {
        addPageRow(node.text, node.value === sel.value, () => {
          choose(node);
          showPanel(node, () => showPage(parent));
        });
      } else {
        addRow(menu, node.text, node.value === sel.value, () => { _glassMenuCloseAll(); choose(node); });
      }
    }
    refit();
  };

  // Open on the page holding the current choice, so changing it again is direct.
  const current = sel.options[sel.selectedIndex];
  const home = current && current.parentNode.tagName === 'OPTGROUP' ? current.parentNode : sel;
  if (current && _GLASS_MENU_PANELS[current.dataset.glassPanel]) showPanel(current, () => showPage(home));
  else showPage(home);

  // A menu inside a scrolling/clipping ancestor cannot just be absolutely
  // positioned: it grows that ancestor's scroll area instead of overlaying the
  // page. The collection's quick-filter row is `overflow-x: auto` (which makes
  // overflow-y `auto` too), so opening the rarity menu took the row's
  // scrollHeight from 36px to 212px, scrolled it to the menu, and pushed all
  // eleven filter chips out of sight. Those menus are hoisted to <body> and
  // anchored to the trigger instead.
  if (_glassMenuClippingAncestor(wrap)) {
    menu.dataset.floating = '1';
    document.body.appendChild(menu);
  } else {
    wrap.appendChild(menu);
  }
  _glassMenuFit(menu, wrap);
}

/** Group → Tags → Choose tags: a checkbox per tag in the open deck. */
function _renderDeckTagPickPanel(menu) {
  const deck = getActiveDeck();
  const options = _deckTagPickOptions(deck);
  const body = document.createElement('div');
  body.className = 'glass-menu-checks';
  // Ticking several boxes in a row must not close the menu.
  body.addEventListener('click', e => e.stopPropagation());
  menu.appendChild(body);
  if (!options.length) {
    body.innerHTML = '<div class="glass-menu-empty">No tags in this deck yet</div>';
    return;
  }
  const picked = _deckPickedTagKeys(deck.id);
  body.innerHTML = `<div class="glass-menu-check-actions">
      <button type="button" class="glass-menu-item" data-pick="all">All</button>
      <button type="button" class="glass-menu-item" data-pick="none">None</button>
    </div>`
    + options.map(o => `<label class="glass-menu-item glass-menu-check">
      <input type="checkbox" value="${escapeHtml(o.key)}"${!picked || picked.has(o.key) ? ' checked' : ''}>
      <span class="glass-menu-check-label">${escapeHtml(o.label)}</span>
      <span class="glass-menu-check-count">${o.count}</span>
    </label>`).join('');
  const apply = keys => {
    _setDeckPickedTagKeys(deck.id, keys);
    renderDeckList(deck);
  };
  const boxes = [...body.querySelectorAll('input[type="checkbox"]')];
  body.addEventListener('change', e => {
    // Start from the saved choice so a chosen tag whose cards are out of the
    // deck right now is still chosen when they come back.
    const next = new Set(_deckPickedTagKeys(deck.id) || options.map(o => o.key));
    if (e.target.checked) next.add(e.target.value);
    else next.delete(e.target.value);
    apply(next);
  });
  body.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => {
    const all = btn.dataset.pick === 'all';
    boxes.forEach(b => { b.checked = all; });
    apply(all ? null : []);
  }));
}

/** Nearest ancestor that would clip or scroll an absolutely-positioned child. */
function _glassMenuClippingAncestor(wrap) {
  let el = wrap && wrap.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    const o = getComputedStyle(el);
    if (o.overflowX !== 'visible' || o.overflowY !== 'visible') return el;
    el = el.parentElement;
  }
  return null;
}

// A hoisted menu is position:fixed, so it cannot follow its trigger. Close on
// scroll rather than leave it stranded mid-page.
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', (e) => {
    // ...but scrolling the menu's OWN list is not the page moving under it. Capture-phase
    // document listeners see non-bubbling scroll events from any element, so without this
    // the first drag inside a capped, internally-scrolling menu closed it — exactly what
    // _glassMenuFit exists to make possible.
    const t = e.target;
    if (t && t.nodeType === 1 && t.closest && t.closest('.glass-menu[data-floating]')) return;
    if (document.querySelector('.glass-menu[data-floating]')) _glassMenuCloseAll();
  }, true);
}

/**
 * Keep an open glass menu on screen and scrollable.
 * The menu is absolutely positioned under its trigger with no height cap, so a
 * long option list simply ran off the bottom of the window with nothing to
 * scroll — the New Game commander picker has 739 options and measured 23,660px
 * tall against an 800px viewport, which made the lower entries unreachable.
 * Caps it to the room actually available, flips it above the trigger when
 * there is more space there, and lets it scroll internally.
 */
function _glassMenuFit(menu, wrap) {
  if (!menu || !wrap) return;
  const r = wrap.getBoundingClientRect();
  const margin = 12;
  const below = window.innerHeight - r.bottom - margin;
  const above = r.top - margin;
  // Only flip when below is genuinely cramped and above is roomier, so menus
  // keep opening downward in the ordinary case.
  const flip = below < 180 && above > below;
  const room = Math.max(140, flip ? above : below);
  // The room above measures in screen px but max-height is set in CSS px, and a
  // zoomed ancestor makes those differ — the cap would then render scaled up and
  // still overflow. offsetHeight is unzoomed, so their ratio is the factor.
  // A hoisted menu sits on <body>, outside any zoomed subtree, so it measures 1.
  const floating = menu.dataset.floating === '1';
  const scale = wrap.offsetHeight > 0 ? r.height / wrap.offsetHeight : 1;
  const zoom = floating || !Number.isFinite(scale) || scale <= 0.1 ? 1 : scale;
  menu.style.maxHeight = Math.min(340, room) / zoom + 'px';
  menu.style.overflowY = 'auto';
  menu.style.overscrollBehavior = 'contain';
  menu.style.webkitOverflowScrolling = 'touch';
  if (floating) {
    // Anchored to the trigger's viewport rect, since there is no positioned
    // parent to be `absolute` against any more.
    menu.style.position = 'fixed';
    menu.style.minWidth = Math.max(r.width, 150) + 'px';
    const width = Math.max(r.width, 150);
    menu.style.left = Math.round(Math.max(margin, Math.min(r.left, window.innerWidth - width - margin))) + 'px';
    if (flip) {
      menu.style.top = 'auto';
      menu.style.bottom = Math.round(window.innerHeight - r.top + 6) + 'px';
    } else {
      menu.style.bottom = 'auto';
      menu.style.top = Math.round(r.bottom + 6) + 'px';
    }
  } else if (flip) {
    menu.style.top = 'auto';
    menu.style.bottom = 'calc(100% + 6px)';
  }
  // Long lists open on the current value rather than at the top.
  const sel = menu.querySelector('.glass-menu-item.selected');
  if (sel && typeof sel.scrollIntoView === 'function') {
    sel.scrollIntoView({ block: 'nearest' });
  }
}

// Every single-choice <select> gets the glass trigger. Opt out with
// data-no-glass; multi/list-box selects are skipped (the menu can't express them).
function _glassSelectSkip(sel) {
  return sel.multiple || sel.size > 1 || sel.hasAttribute('data-no-glass')
    || sel.closest('[data-no-glass]') != null;
}

function _glassSelectEnsure() {
  document.querySelectorAll('select:not([data-glassified])').forEach(sel => {
    if (_glassSelectSkip(sel) || !sel.parentNode) return;
    sel.dataset.glassified = '1';
    const wrap = document.createElement('span');
    wrap.className = 'glass-dd-wrap';
    // The trigger replaces the select in the flex flow, and it does not carry
    // the select's id — so per-control layout rules have nothing to hook. Carry
    // the id here instead (mobile.css orders the Badges trigger with it).
    if (sel.id) wrap.dataset.for = sel.id;
    // Visibility toggles (e.g. classic-engine-only controls) target this class
    // with style.display — carry it so the trigger hides with its select.
    if (sel.classList.contains('suggest-classic-only')) wrap.classList.add('suggest-classic-only');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline btn-sm glass-dd-btn';
    if (sel.id) btn.id = sel.id + 'GlassBtn';
    sel._glassBtn = btn;
    if (sel.title) btn.title = sel.title;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      e.preventDefault();
      const open = wrap.querySelector('.glass-menu');
      _glassMenuCloseAll();
      if (!open) _glassMenuOpen(sel, wrap);
    });
    wrap.appendChild(btn);
  });
  // Sort direction: two options — a click-to-flip pill instead of a menu.
  const dirSel = document.getElementById('deckStackSortDirSelect');
  if (dirSel && !dirSel.dataset.glassified) {
    dirSel.dataset.glassified = '1';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline btn-sm glass-dd-btn glass-dir-btn';
    btn.id = 'deckStackSortDirGlassBtn';
    btn.title = 'Sort direction';
    btn.addEventListener('click', () => {
      dirSel.value = dirSel.value === 'desc' ? 'asc' : 'desc';
      dirSel.dispatchEvent(new Event('change'));
      _glassSelectSyncLabels();
    });
    dirSel.parentNode.insertBefore(btn, dirSel.nextSibling);
  }
  _glassSelectSyncLabels();
}

// Selects created later by innerHTML renders (trade, games, playgroups, modals)
// pick up the glass trigger without every render site having to call in.
let _glassObserverQueued = false;
function _glassSelectObserve() {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  new MutationObserver(muts => {
    if (_glassObserverQueued) return;
    const touched = muts.some(m => [...m.addedNodes].some(n =>
      n.nodeType === 1 && (n.tagName === 'SELECT' || n.querySelector?.('select:not([data-glassified])'))));
    if (!touched) return;
    _glassObserverQueued = true;
    requestAnimationFrame(() => { _glassObserverQueued = false; _glassSelectEnsure(); });
  }).observe(document.body, { childList: true, subtree: true });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { _glassSelectEnsure(); _glassSelectObserve(); });
  } else {
    _glassSelectEnsure();
    _glassSelectObserve();
  }
  document.addEventListener('change', e => {
    if (e.target instanceof HTMLSelectElement && e.target.dataset.glassified) _glassSelectSyncLabels();
  }, true);
}

function _isTagGroupByMode(groupBy) {
  return groupBy === 'tag_all' || groupBy === 'tag_default' || groupBy === 'tag_primary' || groupBy === 'tag_secondary'
    || groupBy === 'tag_pick';
}

/** Tags on a card used for deck-list grouping (includes disabled-for-deck tags). */
function _tagsOnCardForGrouping(card) {
  const out = new Set();
  if (typeof _getGlobalCustomTagsForCard === 'function') {
    _getGlobalCustomTagsForCard(card).forEach(t => out.add(t));
  } else {
    (card.customTags || []).forEach(t => {
      const s = String(t || '').trim();
      if (s && _isUserMyTag(s)) out.add(s);
    });
  }
  return [...out];
}

/** Every tag the card actually has (role cache, stored roleTags, My Tags). */
function _allTagsOnCard(card) {
  const out = new Set();
  const add = (t) => {
    const s = String(t || '').trim();
    if (s) out.add(s);
  };
  if (typeof _probTagsOnCard === 'function') {
    try { (_probTagsOnCard(card) || []).forEach(add); } catch (_) { /* fall through */ }
  }
  if (typeof _roleTagsForCard === 'function') {
    try { (_roleTagsForCard(card) || []).forEach(add); } catch (_) { /* fall through */ }
  }
  (card && card.roleTags || []).forEach(add);
  _tagsOnCardForGrouping(card).forEach(add);
  return [...out];
}

// Group-by dropdown tiers are STRICT: a card with nothing at the requested tier
// lands in Untagged — seeing what still needs curation is the point of the view.
// (A full-tag fallback briefly lived here and hid exactly that; Architecture
// placement keeps its own fallback via deck-architecture's _roles, untouched.)
function _tagsOnCardForGroupTier(card, tier) {
  if (tier === 'tag_default') {
    const roleTags = typeof _roleTagsForCard === 'function' ? _roleTagsForCard(card) : [];
    return roleTags.filter(t => _tagMatchesDeckGroupTier(card, t, tier));
  }
  const userTags = _tagsOnCardForGrouping(card);
  if (tier === 'tag_primary' || tier === 'tag_secondary') {
    // Default tags with a manual or auto primary/secondary tier count here too.
    const tieredDefaults = typeof _tieredDefaultTagsForCard === 'function' ? _tieredDefaultTagsForCard(card) : [];
    return [...new Set([...userTags, ...tieredDefaults])].filter(t => _tagMatchesDeckGroupTier(card, t, tier));
  }
  if (tier === 'tag_all') return _allTagsOnCard(card);
  if (tier === 'tag_pick') {
    const picked = _deckPickedTagKeys(typeof activeDeckId !== 'undefined' ? activeDeckId : null);
    const tags = _allTagsOnCard(card);
    return picked ? tags.filter(t => picked.has(_tagTierKey(t))) : tags;
  }
  return userTags;
}

// ── Group → Tags → Choose tags ──────────────────────────────────────────────
// Which tags get their own group, picked from a checklist. Remembered per deck
// on this device. null means never narrowed: every tag shows, later ones too.
const _deckTagPickCache = new Map();

function _deckTagPickStorageKey(deckId) {
  return `mtg_deck_group_tag_pick_${deckId || 'none'}`;
}

/** Set of chosen tag keys for a deck, or null when all tags are shown. */
function _deckPickedTagKeys(deckId) {
  const id = deckId || 'none';
  if (_deckTagPickCache.has(id)) return _deckTagPickCache.get(id);
  let picked = null;
  try {
    const parsed = JSON.parse(localStorage.getItem(_deckTagPickStorageKey(id)) || 'null');
    if (Array.isArray(parsed)) picked = new Set(parsed.map(String));
  } catch (_) { /* private mode / bad data: show everything */ }
  _deckTagPickCache.set(id, picked);
  return picked;
}

function _setDeckPickedTagKeys(deckId, keys) {
  const id = deckId || 'none';
  const picked = keys ? new Set(keys) : null;
  _deckTagPickCache.set(id, picked);
  try {
    if (picked) localStorage.setItem(_deckTagPickStorageKey(id), JSON.stringify([...picked]));
    else localStorage.removeItem(_deckTagPickStorageKey(id));
  } catch (_) { /* private mode / quota: still applies for this visit */ }
}

/** Every tag on the deck's mainboard as { key, label, count }, A to Z. */
function _deckTagPickOptions(deck) {
  const byKey = new Map();
  for (const card of (deck && deck.cards) || []) {
    if (card.isCommander) continue; // always in its own group
    const seen = new Set();
    for (const t of _allTagsOnCard(card)) {
      const key = _tagTierKey(t);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!byKey.has(key)) byKey.set(key, { key, label: normalizeDeckTagName(t) || t, count: 0 });
      byKey.get(key).count += Number(card.qty) || 1;
    }
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

let _deckListSearchDebounce = null;
function setDeckListSearch(q) {
  _deckListFilter.q = String(q || '').trim();
  deckListSearchQ = _deckListFilter.q.toLowerCase(); // legacy compat
  _updateDeckListFilterUI();
  // renderDeckList is heavy (suggestions passes + a full collection ownership
  // re-index before it even filters) — debounce so fast typing pays once.
  clearTimeout(_deckListSearchDebounce);
  _deckListSearchDebounce = setTimeout(() => {
    _deckListSearchDebounce = null;
    const deck = getActiveDeck();
    if (deck) renderDeckList(deck);
  }, 150);
}

function toggleDeckListColorFilter(color) {
  if (_deckListFilter.colors.has(color)) _deckListFilter.colors.delete(color);
  else _deckListFilter.colors.add(color);
  _updateDeckListFilterUI();
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function clearDeckListFilters() {
  _deckListFilter.q = '';
  _deckListFilter.colors.clear();
  deckListSearchQ = '';
  const inp = document.getElementById('deckListFilterInput');
  if (inp) inp.value = '';
  _updateDeckListFilterUI();
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function toggleDeckListFilterBar() {
  const bar = document.getElementById('deckListFilterBar');
  const btn = document.getElementById('deckListFilterToggleBtn');
  if (!bar) return;
  const open = bar.style.display === 'none' || bar.style.display === '';
  bar.style.display = open ? 'block' : 'none';
  if (btn) btn.classList.toggle('active', open);
  if (open) document.getElementById('deckListFilterInput')?.focus();
}

function _updateDeckListFilterUI() {
  const { q, colors } = _deckListFilter;
  const hasFilter = q.trim() || colors.size > 0;
  const clearBtn = document.getElementById('deckListFilterClear');
  if (clearBtn) clearBtn.style.display = hasFilter ? '' : 'none';
  const toggleBtn = document.getElementById('deckListFilterToggleBtn');
  if (toggleBtn) toggleBtn.classList.toggle('active', hasFilter);
  _syncDeckListColorMenuUi();
}

function _syncDeckListColorMenuUi() {
  const btn = document.getElementById('deckListColorMenuBtn');
  if (!btn) return;
  const n = _deckListFilter.colors.size;
  btn.textContent = n > 0 ? `Color (${n})` : 'Color';
  btn.classList.toggle('active', n > 0);
}

/** True when the deck list's colour filter has `code` on. Read by the shared menu. */
function deckListColorFilterOn(code) {
  return _deckListFilter.colors.has(code);
}

function toggleDeckListColorMenu(event) {
  if (event) { event.stopPropagation(); event.preventDefault(); }
  if (typeof _openFindMenu !== 'function') return;
  const open = !!document.querySelector('.deck-list-color-menu');
  _closeFindMenus();
  if (!open) _openFindMenu('dlcolor');
}

globalThis.deckListColorFilterOn = deckListColorFilterOn;
globalThis.toggleDeckListColorMenu = toggleDeckListColorMenu;

/**
 * @param {Array} cards
 * @param {{reportCount?: boolean}} [opts] Only the mainboard pass should report
 *   its result to the "n / total" readout. A render also filters the planned
 *   adds, and that list is usually empty — left to report, it ran second and
 *   overwrote the readout with 0, so a filter that matched looked like one that
 *   matched nothing.
 */
function _applyDeckListFilter(cards, opts) {
  const { q, colors } = _deckListFilter;
  let out = cards;

  if (q.trim()) {
    const { orGroups } = parseSearchQuery(q);
    out = out.filter(c => {
      // Merge customTags into roleTags so tag: searches cover both
      const augmented = { ...c, roleTags: [...(c.roleTags || []), ...(c.customTags || [])] };
      return orGroups.some(({ tokens, nameTerms }) => {
        if (nameTerms.length && !nameTerms.every(t =>
          (c.name || '').toLowerCase().includes(t) ||
          (c.type || '').toLowerCase().includes(t) ||
          (c.oracleText || '').toLowerCase().includes(t)
        )) return false;
        return tokens.every(tok => matchToken(augmented, tok));
      });
    });
  }

  if (colors.size > 0) {
    const selected = [...colors];
    const hasColorless = selected.includes('C');
    const colorCols = selected.filter(c => c !== 'C');
    out = out.filter(c => {
      const cc = [...new Set((c.colors || []).filter(Boolean).map(x => String(x).toUpperCase()))];
      if (hasColorless && cc.length === 0) return true;
      if (!cc.length) return hasColorless;
      return cc.every(col => colorCols.includes(col));
    });
  }

  const countEl = opts && opts.reportCount ? document.getElementById('deckListFilterCount') : null;
  const deck = countEl ? getActiveDeck() : null;
  if (countEl && deck) {
    const total = (deck.cards || []).length;
    const hasFilter = q.trim() || colors.size > 0;
    countEl.textContent = hasFilter ? `${out.length} / ${total}` : '';
  }

  return out;
}

function normalizeDeckTagName(v) {
  return String(v || '').trim().replace(/\s+/g, ' ').slice(0, 32);
}

function _dedupeCustomTags(tags) {
  const seen = new Map();
  for (const raw of tags || []) {
    const t = normalizeDeckTagName(raw);
    if (!t) continue;
    const key = t.toLowerCase();
    if (!seen.has(key)) seen.set(key, t);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function _customTagsHas(tags, tag) {
  const key = normalizeDeckTagName(tag).toLowerCase();
  if (!key) return false;
  return (tags || []).some(t => normalizeDeckTagName(t).toLowerCase() === key);
}

function _tagTierKey(tag) {
  return normalizeDeckTagName(tag).toLowerCase();
}

function _ensureCardCustomTagTiers(card) {
  if (!card) return {};
  if (!card.customTagTiers || typeof card.customTagTiers !== 'object') card.customTagTiers = {};
  return card.customTagTiers;
}

function _normalizeCustomTagTiers(tiers) {
  const out = {};
  if (!tiers || typeof tiers !== 'object') return out;
  for (const [k, v] of Object.entries(tiers)) {
    const tag = normalizeDeckTagName(k);
    if (!tag) continue;
    out[_tagTierKey(tag)] = v === 'secondary' ? 'secondary' : 'primary';
  }
  return out;
}

function _pruneCardCustomTagTiers(card) {
  if (!card?.customTagTiers) return;
  // Keep tiers for custom My Tags AND for any default/role tag currently present on
  // the card (tiers can attach to default tags in place, e.g. Discard as primary).
  const allowed = new Set((card.customTags || []).map(t => _tagTierKey(t)));
  try {
    (typeof _roleTagsForCard === 'function' ? _roleTagsForCard(card) : []).forEach(t => allowed.add(_tagTierKey(t)));
  } catch (_) {}
  for (const k of Object.keys(card.customTagTiers)) {
    if (!allowed.has(k)) delete card.customTagTiers[k];
  }
}

/** Tier explicitly set for this tag on this card/oracle, or null if none. */
function _getCardCustomTagTierRaw(card, tag, oracleId) {
  const key = _tagTierKey(tag);
  if (!key) return null;
  if (card) {
    const tiers = card.customTagTiers;
    if (tiers && tiers[key]) return tiers[key] === 'secondary' ? 'secondary' : 'primary';
  }
  const oid = _normalizeTagOracleId(oracleId || (card ? _oracleIdForMyTags(card) : ''));
  if (oid && _tagOverridesByOracleId.has(oid)) {
    const ovTiers = _tagOverridesByOracleId.get(oid).customTagTiers;
    if (ovTiers && ovTiers[key]) return ovTiers[key] === 'secondary' ? 'secondary' : 'primary';
  }
  return null;
}

function _getCardCustomTagTier(card, tag, oracleId) {
  return _getCardCustomTagTierRaw(card, tag, oracleId) || 'primary';
}

// ─── Auto primary/secondary from default tags ────────────────────────────────
// Kill switch: set to false (and rebuild bundle) to restore pre-feature behavior.
// All auto-tier logic flows through `_autoDisplayTierForDefaultTag`, so this one
// flag disables pills, grouping, sorting, and MY TAGS inclusion for auto tiers.
const AUTO_DEFAULT_TAG_TIERS = false;

/**
 * Default tags in inspector order (Land → Scryfall auto, alpha in DB), excluding
 * Commander. Index 0 / 1 are the candidates for auto primary / secondary.
 */
function _defaultTagsForAutoTier(card) {
  if (!AUTO_DEFAULT_TAG_TIERS || !card) return [];
  let tags = [];
  try {
    tags = (typeof _defaultTagsForCardInspector === 'function'
      ? _defaultTagsForCardInspector(card)
      : (typeof _roleTagsForCard === 'function' ? _roleTagsForCard(card) : [])) || [];
  } catch (_) {}
  return tags.filter(t => t && t !== 'Commander');
}

/** True when any tag on this card/oracle has an explicit stored primary or secondary tier. */
function _cardHasExplicitTier(card, tier, oracleId) {
  const want = tier === 'secondary' ? 'secondary' : 'primary';
  const check = (tiers) => {
    if (!tiers || typeof tiers !== 'object') return false;
    for (const v of Object.values(tiers)) {
      if ((v === 'secondary' ? 'secondary' : 'primary') === want) return true;
    }
    return false;
  };
  if (card && check(card.customTagTiers)) return true;
  const oid = _normalizeTagOracleId(oracleId || (card ? _oracleIdForMyTags(card) : ''));
  if (oid && _tagOverridesByOracleId.has(oid)) {
    return check(_tagOverridesByOracleId.get(oid).customTagTiers);
  }
  return false;
}

/**
 * Fallback tier for a default tag when the primary/secondary slot has no manual
 * value. Not written to storage — first click/cycle still promotes to a real tier —
 * but it counts for display, grouping, and sorting the same as a manual tier.
 * @returns {'primary'|'secondary'|null}
 */
function _autoDisplayTierForDefaultTag(card, tag, oracleId) {
  if (!AUTO_DEFAULT_TAG_TIERS) return null;
  const t = String(tag || '').trim();
  if (!card || !t || t === 'Commander') return null;
  if (typeof _isProtectedDeckTag === 'function' && !_isProtectedDeckTag(t)) return null;
  if (_getCardCustomTagTierRaw(card, tag, oracleId)) return null;
  const defaults = _defaultTagsForAutoTier(card);
  if (!defaults.length) return null;
  const key = _tagTierKey(t);
  const idx = defaults.findIndex(x => _tagTierKey(x) === key);
  if (idx < 0) return null;
  if (idx === 0 && !_cardHasExplicitTier(card, 'primary', oracleId)) return 'primary';
  if (idx === 1 && !_cardHasExplicitTier(card, 'secondary', oracleId)) return 'secondary';
  return null;
}

/** True when this tag's primary/secondary comes from auto fallback (not a manual tier). */
function _isAutoDisplayTierForDefaultTag(card, tag, oracleId) {
  return !!_autoDisplayTierForDefaultTag(card, tag, oracleId);
}

/**
 * Effective importance for a tag on a card: manual tier → auto fallback →
 * My Tag default (primary) / untiered default tag (default).
 * Use for display, grouping, and sorting. Prefer `_getCardCustomTagTierRaw` when
 * deciding what to persist on click/cycle.
 * @returns {'primary'|'secondary'|'default'}
 */
function _getCardEffectiveTagTier(card, tag, oracleId) {
  const raw = _getCardCustomTagTierRaw(card, tag, oracleId);
  if (raw) return raw;
  const auto = _autoDisplayTierForDefaultTag(card, tag, oracleId);
  if (auto) return auto;
  if (_isProtectedDeckTag(String(tag || ''))) return 'default';
  return 'primary';
}
// ─── End auto primary/secondary from default tags ────────────────────────────

function _setCardCustomTagTier(card, tag, tier) {
  if (!card || !tag) return;
  const tiers = _ensureCardCustomTagTiers(card);
  tiers[_tagTierKey(tag)] = tier === 'secondary' ? 'secondary' : 'primary';
}

function _removeCardCustomTagTier(card, tag) {
  if (!card?.customTagTiers) return;
  delete card.customTagTiers[_tagTierKey(tag)];
}

function _setOverrideCustomTagTier(ov, tag, tier) {
  if (!ov) return;
  if (!ov.customTagTiers || typeof ov.customTagTiers !== 'object') ov.customTagTiers = {};
  ov.customTagTiers[_tagTierKey(tag)] = tier === 'secondary' ? 'secondary' : 'primary';
}

function _removeOverrideCustomTagTier(ov, tag) {
  if (!ov?.customTagTiers) return;
  delete ov.customTagTiers[_tagTierKey(tag)];
}

function _tierForTagPickerAssign() {
  const f = deckTagCatalogFilter || 'all';
  return f === 'secondary' ? 'secondary' : 'primary';
}

function _setCardCustomTags(card, tags) {
  if (!card) return;
  card.customTags = _dedupeCustomTags(tags);
  _pruneCardCustomTagTiers(card);
}

function sanitizeAllDeckCustomTags() {
  let changed = false;
  const touch = c => {
    if (!c || !Array.isArray(c.customTags)) return;
    const next = _dedupeCustomTags(c.customTags);
    if (next.length !== c.customTags.length || next.some((t, i) => t !== c.customTags[i])) {
      c.customTags = next;
      changed = true;
    }
  };
  (collection || []).forEach(touch);
  [...(decks || []), ...(sharedDecks || [])].forEach(d => {
    _deckAllZoneCards(d).forEach(touch);
  });
  for (const ov of _tagOverridesByOracleId.values()) {
    if (Array.isArray(ov.customTags)) {
      const next = _dedupeCustomTags(ov.customTags);
      if (next.length !== ov.customTags.length) { ov.customTags = next; changed = true; }
    }
  }
  return changed;
}

function _userDeckTagsUnion() {
  return [...new Set((deckCustomTags || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/**
 * Determine whose tags a card-tag picker should show/write. Tags are unique to a
 * user; when collaborating on someone else's (shared) deck, the picker operates on
 * the deck OWNER's tags, not the current user's.
 */
function _resolveTagPickerOwnerScope(card, cardUid) {
  const onDecksTab = !!document.getElementById('tab-decks')?.classList.contains('active');
  if (onDecksTab && activeDeckIsShared) {
    const active = getActiveDeck();
    if (active && active.ownerId != null) {
      const ref = cardUid || card?.uid || card?.scryfallId;
      const inDeck = _deckAllZoneCards(active).some(c => (card && c === card) || _cardMatchesRef(c, ref));
      if (inDeck) {
        return { kind: 'shared', deckId: active.id, ownerId: active.ownerId, ownerCustomTags: active.ownerCustomTags || [] };
      }
    }
  }
  return { kind: 'self' };
}

/** Catalog of My Tags available in the given owner scope (self → your catalog; shared → the deck owner's). */
function _ownerTagCatalogForScope(scope) {
  if (scope && scope.kind === 'shared') {
    const allow = s => !!s && (!_isProtectedDeckTag(s) || (scope.ownerCustomTags || []).includes(s)) && s !== 'Commander';
    const set = new Set((scope.ownerCustomTags || []).map(t => String(t || '').trim()).filter(allow));
    const deck = (sharedDecks || []).find(d => d.id === scope.deckId);
    if (deck) {
      _deckAllZoneCards(deck).forEach(c => (c.customTags || []).forEach(t => {
        const s = String(t || '').trim();
        if (allow(s)) set.add(s);
      }));
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }
  return _userDeckTagsUnion();
}

function _syncDeckCustomTagsUnion() {
  deckCustomTags = _userDeckTagsUnion();
  localStorage.setItem('mtg_deck_custom_tags', JSON.stringify(deckCustomTags));
  deckPrimaryTags = [];
  deckSecondaryTags = [];
  localStorage.removeItem('mtg_deck_primary_tags');
  localStorage.removeItem('mtg_deck_secondary_tags');
}

/** Register a user tag in the shared My Tags catalog. */
function _ensureUserTagInCatalog(tag) {
  const t = normalizeDeckTagName(tag);
  if (!t || !_pickerTagAllowed(t)) return false;
  if (!Array.isArray(deckCustomTags)) deckCustomTags = [];
  if (!deckCustomTags.includes(t)) deckCustomTags.push(t);
  deckCustomTags.sort((a, b) => a.localeCompare(b));
  _syncDeckCustomTagsUnion();
  return true;
}

/** Tags that may appear in My Tags UI (catalog names always allowed). */
function _pickerTagAllowed(tag) {
  const t = String(tag || '').trim();
  if (!t || t === 'Commander') return false;
  if (_isUserCatalogTag(t)) return true;
  return !_isProtectedDeckTag(t);
}

/** Reconcile My Tags catalog (legacy primary/secondary lists merge into one). */
function normalizeDeckTagPrefs() {
  if (!Array.isArray(deckCustomTags)) deckCustomTags = [];
  const legacyPri = Array.isArray(deckPrimaryTags) ? deckPrimaryTags : [];
  const legacySec = Array.isArray(deckSecondaryTags) ? deckSecondaryTags : [];
  const catalog = new Set(
    [...deckCustomTags, ...legacyPri, ...legacySec].filter(_pickerTagAllowed),
  );
  deckCustomTags = [...catalog].sort((a, b) => a.localeCompare(b));
  deckPrimaryTags = [];
  deckSecondaryTags = [];
  _syncDeckCustomTagsUnion();
}

function applyDeckTagPrefsFromServer(prefs) {
  const p = prefs || {};
  const custom = Array.isArray(p.deck_custom_tags) ? p.deck_custom_tags.filter(Boolean) : [];
  const legacyPri = Array.isArray(p.deck_primary_tags) ? p.deck_primary_tags.filter(Boolean) : [];
  const legacySec = Array.isArray(p.deck_secondary_tags) ? p.deck_secondary_tags.filter(Boolean) : [];
  deckCustomTags = [...new Set([...custom, ...legacyPri, ...legacySec].filter(_pickerTagAllowed))]
    .sort((a, b) => a.localeCompare(b));
  deckPrimaryTags = [];
  deckSecondaryTags = [];
  normalizeDeckTagPrefs();
  _seedUserTagCatalogFromUsage();
}

function _seedUserTagCatalogFromUsage() {
  if (_userDeckTagsUnion().length) return false;
  const discovered = _collectUsedUserTags();
  if (!discovered.length) return false;
  discovered.forEach(t => _ensureUserTagInCatalog(t));
  return true;
}

function _getUserTagTier(tag, opts = {}) {
  const t = String(tag || '');
  if (opts.card || opts.oracleId) {
    return _getCardEffectiveTagTier(opts.card, tag, opts.oracleId);
  }
  if (_isProtectedDeckTag(t)) return 'default';
  if (opts.filter === 'secondary' || deckTagCatalogFilter === 'secondary') return 'secondary';
  return 'primary';
}

/** Sort key: primary on card first, then secondary, then alpha. */
function _userTagTierSortRank(tag, card) {
  if (card) return _getCardEffectiveTagTier(card, tag) === 'secondary' ? 1 : 0;
  return 0;
}

function _sortUserTagsForDisplay(tags, card) {
  return [...new Set((tags || []).filter(Boolean))].sort((a, b) => {
    const ra = _userTagTierSortRank(a, card);
    const rb = _userTagTierSortRank(b, card);
    if (ra !== rb) return ra - rb;
    return String(a).localeCompare(String(b));
  });
}

/**
 * Name for the leftover bucket in tag grouping. Only "All tags" looks at every tag a card
 * carries, so only it can honestly call a card untagged. The tier-scoped modes group by one
 * slice of a card's tags, and a card whose tags are all in another slice used to land under
 * "Untagged" — which reads as if the tag you just added never took.
 */
function _deckTagGroupLeftoverLabel(groupBy) {
  if (groupBy === 'tag_default') return 'No default tag';
  if (groupBy === 'tag_primary') return 'No primary tag';
  if (groupBy === 'tag_secondary') return 'No secondary tag';
  if (groupBy === 'tag_pick' && _deckPickedTagKeys(typeof activeDeckId !== 'undefined' ? activeDeckId : null)) {
    return 'No chosen tag';
  }
  return 'Untagged';
}

function _isDeckTagLeftoverLabel(key) {
  return key === 'Untagged' || key === 'No default tag'
    || key === 'No primary tag' || key === 'No secondary tag'
    || key === 'No chosen tag';
}

function _compareDeckTagGroupKeys(a, b) {
  if (_isDeckTagLeftoverLabel(a)) return 1;
  if (_isDeckTagLeftoverLabel(b)) return -1;
  if (a === 'Commander') return -1;
  if (b === 'Commander') return 1;
  return a.localeCompare(b);
}

function _tagMatchesDeckGroupTier(card, tag, groupTier) {
  const t = String(tag || '');
  if (groupTier === 'tag_default') return _isProtectedDeckTag(t);
  // Effective tier includes auto primary/secondary fallbacks from default tags.
  if (groupTier === 'tag_primary') return _getCardEffectiveTagTier(card, tag) === 'primary';
  if (groupTier === 'tag_secondary') return _getCardEffectiveTagTier(card, tag) === 'secondary';
  return true;
}

function _tagClassForTier(tag, opts = {}) {
  const tier = _getUserTagTier(tag, opts);
  if (tier === 'default') return 'tag-scryfall';
  if (tier === 'secondary') return 'tag-secondary';
  return 'tag-primary';
}

function _ensureDeckDisabledTags(deck) {
  if (deck && !Array.isArray(deck.disabledTags)) deck.disabledTags = [];
}

function _isDeckTagDisabled(deck, tag) {
  return !!(deck && Array.isArray(deck.disabledTags) && deck.disabledTags.includes(tag));
}

function _tagsForCatalogFilter(filter) {
  const f = filter || deckTagCatalogFilter || 'all';
  if (f === 'default') {
    return [...SCRYFALL_PROTECTED_TAGS].filter(t => t !== 'Commander').sort((a, b) => a.localeCompare(b));
  }
  return _allDeckTagsForUI();
}

function setDeckTagCatalogFilter(filter) {
  deckTagCatalogFilter = _DECK_TAG_CATALOG_FILTERS.has(filter) ? filter : 'all';
  _saveDeckTagCatalogFilter(deckTagCatalogFilter);
  document.querySelectorAll('[data-deck-tag-filter]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.deckTagFilter === deckTagCatalogFilter);
  });
  renderDeckTagManager();
  if (_deckCardTagPickerTarget) renderDeckCardTagPicker();
}

function _deckTagChipHtml(tag, opts = {}) {
  const deck = opts.deck != null ? opts.deck : (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  const interactive = !!opts.interactive;
  const size = opts.size || '0.84rem';
  const safe = escapeHtml(tag);
  const esc = String(tag || '').replace(/'/g, "\\'");
  const cls = _tagClassForTier(tag, { card: opts.card });
  const disabled = deck && _isDeckTagDisabled(deck, tag);
  const disabledCls = disabled ? ' tag-deck-disabled' : '';
  const canToggleDeck = interactive && deck && !activeDeckIsShared;
  const title = canToggleDeck
    ? (disabled ? 'Right-click to enable for this deck' : 'Right-click to disable for this deck')
    : '';
  const ctx = canToggleDeck
    ? ` oncontextmenu="event.preventDefault();event.stopPropagation();toggleDeckTagDisabled('${esc}')"`
    : '';
  return `<span class="tag ${cls}${disabledCls}" style="font-size:${size}" title="${title}"${ctx}>${safe}</span>`;
}

function toggleDeckTagDisabled(tag) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared || !tag) return;
  _ensureDeckDisabledTags(deck);
  const t = String(tag);
  if (deck.disabledTags.includes(t)) {
    deck.disabledTags = deck.disabledTags.filter(x => x !== t);
    showNotif(`"${t}" enabled for this deck`);
  } else {
    deck.disabledTags.push(t);
    showNotif(`"${t}" disabled for this deck (still on card & in collection)`);
  }
  saveActiveDeck(deck);
  renderActiveDeck();
  if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
}

function _deckCardSubtypeGroup(card) {
  const t = _typeLineOfDeckCard(card).trim();
  if (!t) return 'Other';
  const parts = t.split(/\s*[—–]\s*|\s+-\s+/);
  if (parts.length >= 2) {
    const sub = parts.slice(1).join(' — ').trim();
    return sub || parts[0].trim() || 'Other';
  }
  if (/\bland\b/i.test(parts[0])) return 'Land';
  return parts[0].trim() || 'Other';
}

function ensureDefaultDeckRoleTags() {
  // Retained for compatibility; role tags now come from Scryfall + protected list.
}

function _isProtectedDeckTag(tag) {
  return SCRYFALL_PROTECTED_TAGS.has(String(tag || ''));
}

function _normalizeTagOracleId(oracleId) {
  return String(oracleId || '').toLowerCase();
}

async function loadTagOverrides(force = false) {
  if (_tagOverridesLoaded && !force) return;
  // Never race two loads: a force reload racing an in-flight load would end
  // last-writer-wins on the whole map. Chain behind the current one instead.
  if (_tagOverridesLoadPromise) {
    await _tagOverridesLoadPromise;
    if (_tagOverridesLoaded && !force) return;
  }
  _tagOverridesLoadPromise = (async () => {
    try {
      const rows = await apiFetch('/tag-overrides');
      const fresh = new Map((rows || []).map(r => [
        String(r.oracleId || '').toLowerCase(),
        {
          addTags: Array.isArray(r.addTags) ? r.addTags.filter(Boolean) : [],
          removeTags: Array.isArray(r.removeTags) ? r.removeTags.filter(Boolean) : [],
          customTags: Array.isArray(r.customTags) ? r.customTags.filter(Boolean) : [],
          customTagTiers: _normalizeCustomTagTiers(r.customTagTiers),
          color: r.color || null,
          updatedAt: Number(r.updatedAt || 0),
          cardName: r.cardName || null,
        },
      ]));
      // Merge, don't clobber: keep any local row newer than the server's copy.
      // The boot resync force-reloads while the user may already be tagging —
      // this GET's snapshot predates their PUT, and replacing the map wholesale
      // silently erased just-added tags ("tag didn't stick").
      for (const [oid, local] of _tagOverridesByOracleId) {
        const srv = fresh.get(oid);
        if ((Number(local.updatedAt) || 0) > (Number(srv?.updatedAt) || 0)) fresh.set(oid, local);
      }
      _tagOverridesByOracleId = fresh;
      _tagOverridesLoaded = true;
    } catch (_) {}
  })().finally(() => { _tagOverridesLoadPromise = null; });
  return _tagOverridesLoadPromise;
}

// Per-oracle background save queue: tag toggles apply locally + render first,
// then persist here. Chaining serializes rapid clicks on the same card (each
// save reads the latest override row when it runs), and failures surface as a
// notif instead of freezing the picker on every click's network round-trip.
const _tagSaveChains = new Map();
function _queueGlobalCustomTagsSave(oracleId) {
  const oid = _normalizeTagOracleId(oracleId);
  if (!oid) return Promise.resolve();
  const prev = _tagSaveChains.get(oid) || Promise.resolve();
  const next = prev
    .then(() => _saveGlobalCustomTags(oid))
    .catch(e => showNotif((e && e.message) || 'Could not save tags — change may not persist', true));
  _tagSaveChains.set(oid, next);
  return next;
}

function _applyTagOverrides(oracleId, tags) {
  const oid = String(oracleId || '').toLowerCase();
  if (!oid || !_tagOverridesByOracleId.has(oid)) return [...new Set(tags || [])];
  const ov = _tagOverridesByOracleId.get(oid) || {};
  const add = new Set(Array.isArray(ov.addTags) ? ov.addTags : []);
  const remove = new Set(Array.isArray(ov.removeTags) ? ov.removeTags : []);
  const out = new Set((tags || []).filter(t => !remove.has(t)));
  add.forEach(t => out.add(t));
  return [...out];
}

function _hasTagOverrideChanges(overrideRow) {
  const addLen = Array.isArray(overrideRow?.addTags) ? overrideRow.addTags.filter(Boolean).length : 0;
  const remLen = Array.isArray(overrideRow?.removeTags) ? overrideRow.removeTags.filter(Boolean).length : 0;
  return addLen > 0 || remLen > 0;
}

function _allDeckTagsForUI() {
  const userTags = _userDeckTagsUnion().filter(t => !_isProtectedDeckTag(t));
  const merged = [...SCRYFALL_PROTECTED_TAGS, ...userTags];
  return [...new Set(merged)].sort((a, b) => a.localeCompare(b));
}

function openDeckTagManager() {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  deckTagCatalogFilter = 'all';
  if (_seedUserTagCatalogFromUsage()) save('prefs');
  renderDeckTagManager();
  const modal = document.getElementById('deckTagManagerModal');
  modal.classList.add('open');
  setTimeout(() => document.getElementById('deckTagInput')?.focus(), 60);
}

function closeDeckTagManager() {
  document.getElementById('deckTagManagerModal').classList.remove('open');
}

function _renderDeckTagFilterBar(containerId) {
  const bar = document.getElementById(containerId);
  if (!bar) return;
  // Only the card tag picker has real filters; elsewhere the bar was a single
  // "All tags" button that set the filter to what it already was.
  if (containerId !== 'deckCardTagFilterBar') { bar.innerHTML = ''; bar.style.display = 'none'; return; }
  const filters = [
    { id: 'all', label: 'All tags' },
    { id: 'default', label: 'Default tags' },
    { id: 'primary', label: 'Apply as primary' },
    { id: 'secondary', label: 'Apply as secondary' },
  ];
  bar.innerHTML = filters.map(f => `
    <button type="button" class="btn btn-sm ${deckTagCatalogFilter === f.id ? 'btn-primary' : 'btn-outline'}"
      data-deck-tag-filter="${f.id}" onclick="setDeckTagCatalogFilter('${f.id}')">${f.label}</button>
  `).join('');
}

function renderMyTagsCatalog(opts = {}) {
  const filterBarId = opts.filterBarId || 'deckTagManagerFilterBar';
  const listId = opts.listId || 'deckTagManagerList';
  ensureDefaultDeckRoleTags();
  _renderDeckTagFilterBar(filterBarId);
  const el = document.getElementById(listId);
  if (!el) return;
  // Always the full catalog — the picker's filter must not silently hide tags
  // here now that there is no control to clear it.
  const allTags = _sortUserTagsForDisplay(_tagsForCatalogFilter('all'));
  if (!allTags.length) {
    el.innerHTML = '<div style="padding:0.75rem;color:var(--text3);font-size:0.82rem">No My Tags yet — create one below. Assign primary or secondary when tagging cards.</div>';
    return;
  }
  el.innerHTML = allTags.map(tag => {
    const isProtected = _isProtectedDeckTag(tag) && !_isUserCatalogTag(tag);
    const esc = tag.replace(/'/g, "\\'");
    // Each tag carries its badge: what it looks like on a card, and the way in
    // to change it. A tag with none shows a dashed placeholder rather than
    // nothing, so "this tag has no badge" is a visible state.
    const meta = typeof badgeMetaForTag === 'function' ? badgeMetaForTag(tag) : null;
    const custom = deckTagBadges[_normBadgeKey(tag)];
    const preview = meta
      ? `<span class="tagcat-badge" style="--badge-color:${meta.color}">${_tagBadgeSvg(meta.icon)}</span>`
      : '<span class="tagcat-badge tagcat-badge--none" aria-hidden="true"></span>';
    return `
    <span class="tag tag-primary tagcat-row">
      <button type="button" class="tagcat-badge-btn" onclick="openTagBadgeEditor('${esc}')"
        title="${meta ? (custom ? 'Change this badge' : 'Built-in badge — click to replace it') : 'Give this tag a badge'}">${preview}</button>
      ${escapeHtml(tag)}
      ${isProtected
        ? ''
        : `<button class="btn btn-ghost btn-sm btn-icon" style="padding:0 4px;font-size:0.72rem" onclick="removeDeckCustomTag('${esc}')" title="Delete tag">✕</button>`}
    </span>`;
  }).join('');
}

// ── Badge designer ───────────────────────────────────────────────────────────
let _badgeEditorTag = null;
let _badgeEditorIcon = null;
let _badgeEditorColor = '#5aa9f0';

/** Pick a symbol and a colour for one tag's badge. */
function openTagBadgeEditor(tag) {
  const name = String(tag || '').trim();
  if (!name) return;
  _badgeEditorTag = name;
  const existing = deckTagBadges[_normBadgeKey(name)];
  const builtIn = DEFAULT_TAG_BADGE[name];
  _badgeEditorIcon = existing?.icon
    || (builtIn ? Object.keys(BADGE_SYMBOLS).find(k => BADGE_SYMBOLS[k] === builtIn.icon) : null)
    || null;
  _badgeEditorColor = existing?.color || builtIn?.color || '#5aa9f0';
  const modal = document.getElementById('tagBadgeModal');
  if (!modal) return;
  document.getElementById('tagBadgeTitle').textContent = `Badge for "${name}"`;
  _renderTagBadgeEditor();
  modal.classList.add('open');
}
globalThis.openTagBadgeEditor = openTagBadgeEditor;

function closeTagBadgeEditor() {
  document.getElementById('tagBadgeModal')?.classList.remove('open');
  _badgeEditorTag = null;
}
globalThis.closeTagBadgeEditor = closeTagBadgeEditor;

function _renderTagBadgeEditor() {
  const grid = document.getElementById('tagBadgeSymbols');
  const preview = document.getElementById('tagBadgePreview');
  const swatch = document.getElementById('tagBadgeColorDot');
  if (preview) {
    preview.innerHTML = _badgeEditorIcon
      ? `<span class="deck-tag-badge deck-tag-badge--corner" style="--badge-color:${_badgeEditorColor};position:static">${_tagBadgeSvg(BADGE_SYMBOLS[_badgeEditorIcon])}</span>`
      : '<span class="tagcat-badge tagcat-badge--none"></span>';
  }
  if (swatch) swatch.style.setProperty('--sw', _badgeEditorColor);
  if (grid) {
    grid.innerHTML = Object.keys(BADGE_SYMBOLS).map(key => `
      <button type="button" class="tagbadge-sym${key === _badgeEditorIcon ? ' is-picked' : ''}"
        data-sym="${key}" title="${key}" onclick="pickTagBadgeSymbol('${key}')"
        style="--badge-color:${_badgeEditorColor}">${_tagBadgeSvg(BADGE_SYMBOLS[key])}</button>`).join('');
  }
}

function pickTagBadgeSymbol(key) {
  if (!BADGE_SYMBOLS[key]) return;
  _badgeEditorIcon = key;
  _renderTagBadgeEditor();
}
globalThis.pickTagBadgeSymbol = pickTagBadgeSymbol;

function openTagBadgeColorPicker(btn) {
  if (typeof pgOpenColorPicker !== 'function') return;
  pgOpenColorPicker(null, null, btn, {
    current: _badgeEditorColor,
    presets: [...new Set([
      ...Object.values(DEFAULT_TAG_BADGE).map(b => b.color),
      ...(typeof cardColorRecents === 'function' ? cardColorRecents() : []),
    ])].slice(0, 24),
    align: 'right',
    onPreview: hex => { _badgeEditorColor = hex; _renderTagBadgeEditor(); },
    onCommit: hex => { _badgeEditorColor = hex; },
    onClose: () => _renderTagBadgeEditor(),
  });
}
globalThis.openTagBadgeColorPicker = openTagBadgeColorPicker;

function saveTagBadge() {
  if (!_badgeEditorTag) return;
  if (!_badgeEditorIcon) { showNotif('Pick a symbol first', true); return; }
  setTagBadge(_badgeEditorTag, _badgeEditorIcon, _badgeEditorColor);
  showNotif(`Badge set for "${_badgeEditorTag}"`);
  closeTagBadgeEditor();
  _refreshMyTagsCatalogUIs();
}
globalThis.saveTagBadge = saveTagBadge;

/** Drop a custom badge — a tag with a built-in one falls back to it. */
function clearTagBadge() {
  if (!_badgeEditorTag) return;
  setTagBadge(_badgeEditorTag, null);
  closeTagBadgeEditor();
  _refreshMyTagsCatalogUIs();
}
globalThis.clearTagBadge = clearTagBadge;

function _refreshMyTagsCatalogUIs() {
  renderMyTagsCatalog({ filterBarId: 'deckTagManagerFilterBar', listId: 'deckTagManagerList' });
  renderMyTagsCatalog({ filterBarId: 'tagSettingsMyTagsFilterBar', listId: 'tagSettingsMyTagsList' });
}

function renderDeckTagManager() {
  _refreshMyTagsCatalogUIs();
}

function addDeckCustomTag(inputId) {
  const input = document.getElementById(inputId || 'deckTagInput')
    || document.getElementById('tagSettingsTagInput');
  const tag = normalizeDeckTagName(input?.value);
  if (!tag) return;
  if (_isProtectedDeckTag(tag)) { showNotif('That name is reserved for default tags'); return; }
  const existed = _userDeckTagsUnion().includes(tag);
  _ensureUserTagInCatalog(tag);
  if (input) input.value = '';
  save('prefs');
  _refreshMyTagsCatalogUIs();
  if (_deckCardTagPickerTarget) renderDeckCardTagPicker();
  showNotif(existed ? `"${tag}" is already in My Tags` : `Created tag "${tag}"`);
}

function _stripCustomTagFromCard(card, tag) {
  if (!card || !Array.isArray(card.customTags)) return;
  const norm = normalizeDeckTagName(tag).toLowerCase();
  card.customTags = card.customTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== norm);
  _removeCardCustomTagTier(card, tag);
}

async function _purgeCustomTagFromOverrides(tag) {
  const norm = normalizeDeckTagName(tag).toLowerCase();
  const touched = [];
  for (const [oid, ov] of _tagOverridesByOracleId.entries()) {
    if (!Array.isArray(ov.customTags) || !ov.customTags.some(t => normalizeDeckTagName(t).toLowerCase() === norm)) continue;
    ov.customTags = ov.customTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== norm);
    _removeOverrideCustomTagTier(ov, tag);
    touched.push(oid);
  }
  for (const oid of touched) {
    try {
      await _saveGlobalCustomTags(oid);
    } catch (e) {
      console.warn('Could not update tag override after delete', oid, e);
    }
  }
}

async function removeDeckCustomTag(tag) {
  if (_isProtectedDeckTag(tag)) {
    showNotif('Scryfall tags cannot be removed');
    return;
  }
  const t = String(tag);
  const ok = await showConfirmModal({
    title: 'Delete tag?',
    body: `<p>Delete <strong>${escapeHtml(t)}</strong> from your tag catalog? It will be removed from every card that has it.</p>`,
    okLabel: 'Delete tag',
    okClass: 'btn-danger',
  });
  if (!ok) return;
  deckCustomTags = (deckCustomTags || []).filter(x => x !== t);
  normalizeDeckTagPrefs();
  (collection || []).forEach(c => _stripCustomTagFromCard(c, t));
  [...(decks || []), ...(sharedDecks || [])].forEach(d => {
    _ensureDeckDisabledTags(d);
    d.disabledTags = d.disabledTags.filter(x => x !== t);
    _deckAllZoneCards(d).forEach(c => _stripCustomTagFromCard(c, t));
  });
  save('collection', 'decks', 'prefs');
  _refreshMyTagsCatalogUIs();
  if (_deckCardTagPickerTarget) renderDeckCardTagPicker();
  renderActiveDeck();
  if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
  showNotif(`Deleted tag "${t}"`);
  void _purgeCustomTagFromOverrides(t);
}

function _tagSettingChoices() {
  return [...SCRYFALL_PROTECTED_TAGS].sort((a, b) => a.localeCompare(b));
}

function _collectTagSettingCandidates({ onlyOverrides = false } = {}) {
  const src = [
    ...(collection || []),
    ...((decks || []).flatMap(d => d.cards || [])),
    ...((sharedDecks || []).flatMap(d => d.cards || [])),
  ];
  const seen = new Set();
  const out = [];
  src.forEach(c => {
    const name = String(c?.name || '').trim();
    if (!name) return;
    const key = `${name.toLowerCase()}|${String(c?.scryfallId || '')}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (onlyOverrides) {
      const oid = String(c?.oracleId || _scryOracleByPrintId.get(c?.scryfallId || '') || '').toLowerCase();
      if (!oid) return;
      const ov = _tagOverridesByOracleId.get(oid);
      if (!_hasTagOverrideChanges(ov)) return;
    }
    out.push({ name, card: c });
  });
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function _renderTagSettingsTarget() {
  const title = document.getElementById('tagSettingsSelectedCard');
  const wrap = document.getElementById('tagSettingsTagButtons');
  if (!title || !wrap) return;
  if (!_tagSettingsTarget) {
    title.textContent = 'Select a card to edit tag overrides.';
    wrap.innerHTML = '';
    return;
  }
  const t = _tagSettingsTarget;
  title.textContent = `${t.cardName} (${t.oracleId.slice(0, 8)}…)`;
  const choices = _tagSettingChoices();
  wrap.innerHTML = choices.map(tag => {
    const defOn = t.defaultTags.has(tag);
    const forceOn = t.add.has(tag);
    const forceOff = t.remove.has(tag);
    const effectiveOn = forceOn || (defOn && !forceOff);
    let cls = 'btn-outline';
    let hint = defOn ? 'Default ON' : 'Default OFF';
    if (forceOn) { cls = 'btn-primary'; hint = 'Forced ON override'; }
    else if (forceOff) { cls = 'btn-danger'; hint = 'Forced OFF override'; }
    else if (effectiveOn) { cls = 'btn-scryfall'; }
    return `<button class="btn btn-sm ${cls}" onclick="toggleTagSettingsTag('${tag.replace(/'/g, "\\'")}')" title="${hint}">${escapeHtml(tag)}</button>`;
  }).join('');
}

function toggleTagSettingsTag(tag) {
  if (!_tagSettingsTarget) return;
  const t = _tagSettingsTarget;
  const defOn = t.defaultTags.has(tag);
  const forceOn = t.add.has(tag);
  const forceOff = t.remove.has(tag);
  if (defOn) {
    if (!forceOn && !forceOff) t.remove.add(tag);
    else { t.add.delete(tag); t.remove.delete(tag); }
  } else {
    if (!forceOn && !forceOff) t.add.add(tag);
    else { t.add.delete(tag); t.remove.delete(tag); }
  }
  if (t.add.has(tag)) t.remove.delete(tag);
  _renderTagSettingsTarget();
}

async function _selectTagSettingsCandidate(candidate) {
  if (!candidate?.card) return;
  const card = candidate.card;
  const oid = await _resolveOracleIdForCard(card);
  if (!oid) { showNotif('Could not resolve oracle id for this card', true); return; }
  let defaultTags = _scryTagsByOracleId.get(oid);
  if (!Array.isArray(defaultTags)) {
    try {
      const r = await apiPostJson('/scryfall/tags/batch', { oracleIds: [oid], schemaVersion: _SCRY_TAG_SCHEMA_VERSION });
      const byOid = r?.tagsByOracleId || {};
      if (Object.prototype.hasOwnProperty.call(byOid, oid)) {
        defaultTags = Array.isArray(byOid[oid]) ? byOid[oid].filter(Boolean) : [];
        _scryTagsByOracleId.set(oid, defaultTags);
      } else {
        defaultTags = [];
        _scryTagsByOracleId.set(oid, defaultTags);
      }
    } catch (_) {
      defaultTags = [];
      _scryTagsByOracleId.set(oid, defaultTags);
    }
  }
  const ov = _tagOverridesByOracleId.get(oid) || { addTags: [], removeTags: [] };
  _tagSettingsTarget = {
    oracleId: oid,
    cardName: card.name || candidate.name || 'Unknown card',
    defaultTags: new Set(defaultTags || []),
    add: new Set(ov.addTags || []),
    remove: new Set(ov.removeTags || []),
  };
  _renderTagSettingsTarget();
}

function renderTagSettingsSearchResults() {
  const q = String(document.getElementById('tagSettingsCardSearch')?.value || '').trim().toLowerCase();
  const el = document.getElementById('tagSettingsSearchResults');
  if (!el) return;
  const all = _collectTagSettingCandidates({ onlyOverrides: true });
  const rows = (q ? all.filter(x => x.name.toLowerCase().includes(q)) : all).slice(0, 80);
  if (!rows.length) {
    el.innerHTML = '<div style="font-size:0.78rem;color:var(--text3);padding:6px">No modified cards yet. Use Card Inspector → Tag Settings to create one.</div>';
    return;
  }
  el.innerHTML = rows.map((r, i) =>
    `<button class="btn btn-ghost btn-sm" style="width:100%;justify-content:flex-start;margin-bottom:4px" onclick="selectTagSettingsCandidateByIndex(${i}, '${q.replace(/'/g, "\\'")}')">${escapeHtml(r.name)}</button>`
  ).join('');
  window.__tagSettingsRows = rows;
}

function selectTagSettingsCandidateByIndex(idx) {
  const rows = Array.isArray(window.__tagSettingsRows) ? window.__tagSettingsRows : [];
  const row = rows[idx];
  if (!row) return;
  _selectTagSettingsCandidate(row);
}

function renderTagOverridesList() {
  const el = document.getElementById('tagSettingsOverrideList');
  if (!el) return;
  const rows = [..._tagOverridesByOracleId.entries()]
    .filter(([, ov]) => _hasTagOverrideChanges(ov))
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  if (!rows.length) {
    el.innerHTML = '<div style="font-size:0.78rem;color:var(--text3);padding:6px">No overrides saved.</div>';
    return;
  }
  el.innerHTML = rows.map(([oid, ov]) => {
    const nm = ov.cardName || oid;
    const adds = (ov.addTags || []).join(', ') || 'none';
    const rems = (ov.removeTags || []).join(', ') || 'none';
    return `<div style="border:1px solid var(--border2);border-radius:8px;padding:6px;margin-bottom:6px">
      <div style="font-size:0.8rem;color:var(--text)">${escapeHtml(nm)}</div>
      <div style="font-size:0.72rem;color:var(--text3)">+ ${escapeHtml(adds)}</div>
      <div style="font-size:0.72rem;color:var(--text3)">− ${escapeHtml(rems)}</div>
      <div style="display:flex;gap:6px;margin-top:6px">
        <button class="btn btn-outline btn-sm" onclick="loadTagSettingsOverride('${oid}')">Edit</button>
        <button class="btn btn-danger btn-sm" onclick="resetTagSettingsOverrideByOracle('${oid}')">Reset</button>
      </div>
    </div>`;
  }).join('');
}

async function openTagSettingsModal() {
  await loadTagOverrides(true);
  if (_seedUserTagCatalogFromUsage()) save('prefs');
  _tagSettingsTarget = null;
  document.getElementById('tagSettingsCardSearch').value = '';
  renderTagSettingsSearchResults();
  renderTagOverridesList();
  _renderTagSettingsTarget();
  _refreshMyTagsCatalogUIs();
  document.getElementById('tagSettingsModal').classList.add('open');
}

function closeTagSettingsModal() {
  document.getElementById('tagSettingsModal').classList.remove('open');
}

async function saveTagSettingsOverride() {
  if (!_tagSettingsTarget) return;
  const t = _tagSettingsTarget;
  const oid = _normalizeTagOracleId(t.oracleId);
  const addTags = [...t.add].sort((a, b) => a.localeCompare(b));
  const removeTags = [...t.remove].sort((a, b) => a.localeCompare(b));
  const existing = _tagOverridesByOracleId.get(oid) || {};
  const customTags = Array.from(existing.customTags || []);
  try {
    if (!addTags.length && !removeTags.length && !customTags.length) {
      await apiDelete(`/tag-overrides/${oid}`);
    } else {
      await apiPut(`/tag-overrides/${oid}`, { addTags, removeTags, customTags });
    }
    await loadTagOverrides(true);
    renderTagOverridesList();
    const deck = getActiveDeck();
    if (deck && syncDeckAutoRoleTags(deck)) saveActiveDeck(deck);
    if (deck) renderActiveDeck();
    if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
    showNotif((!addTags.length && !removeTags.length) ? 'Tag override reset to default' : 'Tag override saved');
  } catch (e) {
    showNotif(e.message || 'Could not save tag override', true);
  }
}

async function resetTagSettingsOverrideByOracle(oracleId) {
  if (!oracleId) return;
  try {
    await apiDelete(`/tag-overrides/${oracleId}`);
    await loadTagOverrides(true);
    renderTagOverridesList();
    if (_tagSettingsTarget?.oracleId === oracleId) {
      _tagSettingsTarget.add.clear();
      _tagSettingsTarget.remove.clear();
      _renderTagSettingsTarget();
    }
    const deck = getActiveDeck();
    if (deck && syncDeckAutoRoleTags(deck)) saveActiveDeck(deck);
    if (deck) renderActiveDeck();
    if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
    showNotif('Tag override reset to default');
  } catch (e) {
    showNotif(e.message || 'Could not reset override', true);
  }
}

function resetTagSettingsOverride() {
  if (!_tagSettingsTarget) return;
  resetTagSettingsOverrideByOracle(_tagSettingsTarget.oracleId);
}

async function loadTagSettingsOverride(oracleId) {
  if (!oracleId) return;
  const row = _tagOverridesByOracleId.get(String(oracleId).toLowerCase());
  if (!row) return;
  const cards = _collectTagSettingCandidates();
  const match = cards.find(c => String(c.card?.oracleId || '').toLowerCase() === oracleId
    || String(_scryOracleByPrintId.get(c.card?.scryfallId || '') || '').toLowerCase() === oracleId);
  if (match) {
    await _selectTagSettingsCandidate(match);
  } else {
    _tagSettingsTarget = {
      oracleId: String(oracleId).toLowerCase(),
      cardName: row.cardName || oracleId,
      defaultTags: new Set([]),
      add: new Set(row.addTags || []),
      remove: new Set(row.removeTags || []),
    };
    _renderTagSettingsTarget();
  }
}

async function openTagSettingsForCardRef(cardRef) {
  const pools = [
    ...(collection || []),
    ...(wishlist || []),
    ...((decks || []).flatMap(d => d.cards || [])),
    ...((sharedDecks || []).flatMap(d => d.cards || [])),
  ];
  const ref = String(cardRef || '');
  const card = pools.find(c => {
    const key = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c?.uid || c?.scryfallId || '');
    return key === ref || c?.uid === ref || c?.scryfallId === ref;
  });
  await openTagSettingsModal();
  if (!card) {
    showNotif('Could not locate that card for tag settings', true);
    return;
  }
  await _selectTagSettingsCandidate({ name: card.name || 'Unknown card', card });
}

function renderDecks() {
  _applyDeckCardSize();
  // Runs after the active-deck check below too; cheap when nothing changed.
  _syncArchStackedSizeSlider();
  const topNewDeckBtn = document.getElementById('newDeckTopBtn');
  if (activeDeckId) {
    const exists = decks.some(d => d.id === activeDeckId) || sharedDecks.some(d => d.id === activeDeckId);
    if (!exists) {
      activeDeckId = null;
      activeDeckIsShared = false;
      localStorage.removeItem('mtg_active_deck_id');
    }
  }
  _syncDeckAddressBar();
  ensureDefaultDeckRoleTags();
  let roleTagChanged = false;
  // Tags are read by the open deck's list, groupings and badges — never by the
  // grid above, which is commander art. Scheduling a refresh per deck here meant
  // a round trip on every render for an answer nothing on screen used, and the
  // shared timer meant only the last deck's ever actually ran.
  decks.forEach(d => {
    if (syncDeckAutoRoleTags(d)) roleTagChanged = true;
  });
  if (roleTagChanged) save('decks');
  const importWrap = document.getElementById('deckImportDropdownWrap');
  if (!activeDeckId) {
    // Show big grid, hide detail split
    document.getElementById('deckGridArea').style.display = '';
    document.getElementById('deckDetailArea').style.display = 'none';
    if (topNewDeckBtn) topNewDeckBtn.style.display = '';
    if (importWrap) importWrap.style.display = '';
    renderDeckGrid();
  } else {
    // Show detail split, hide grid
    document.getElementById('deckGridArea').style.display = 'none';
    document.getElementById('deckDetailArea').style.display = 'flex';
    if (topNewDeckBtn) topNewDeckBtn.style.display = 'none';
    if (importWrap) importWrap.style.display = 'none';
    applyDeckSidebarState();
    renderDeckSidebar();
    renderActiveDeck();
  }
  _placeDeckActionCluster();
  // After _placeDeckActionCluster, which is what shows or hides the top bar the
  // "Decks" title lives in: called before it, the seating below finds no visible
  // title on the way back from a deck and drops the button into the corner.
  // All Decks shares the menu button's row; an open deck's header does not.
  if (typeof setMobNavOwnRow === 'function') setMobNavOwnRow('decks', !!activeDeckId);
}

// Always read the commander card's current image rather than the stale stored snapshot
function _deckImage(d) {
  const cmdCard = d.cards.find(c => c.isCommander);
  return cmdCard?.imageLarge || cmdCard?.image || d.commanderImage || null;
}

function _deckGridCard(d, isShared) {
  // The colour pips, colour-combo name, validity dot and public/shared badges
  // this used to build all lived in the caption over the art and went with it.
  // Validity is still surfaced in the deck itself, and sharing state in the
  // deck's own menu.
  const img = _deckImage(d);
  // Nothing sits over the art. The caption block — name, format, commander,
  // colour identity and badges — restated what the commander's own art already
  // says, and covered the bottom third of it to do so. The card is the tile.
  //
  // With no visible caption the name still has to be reachable, so it is the
  // tile's accessible name and its hover title; a deck with no commander art
  // keeps the name-only placeholder, which is all that identifies it.
  const label = `${d.name}${d.format ? ' — ' + d.format : ''}${d.commander ? ' · ' + d.commander : ''}`
    + (isShared && d.ownerEmail ? ' · ' + d.ownerEmail : '');
  return `
  <div class="browse-deck-card" role="button" tabindex="0" data-deck-id="${d.id}"
    title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"
    onclick="selectDeck('${d.id}')"
    ${isShared ? '' : `onpointerdown="_deckOrderPointerDown(event,'${d.id}')"`}
    onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectDeck('${d.id}')}">
    <div class="browse-deck-img">
      ${img
        ? `<img src="${escapeHtml(img)}" alt="" draggable="false" style="width:100%;height:100%;object-fit:cover;object-position:center top">`
        : `<div class="deck-grid-placeholder" style="width:100%;height:100%;background:var(--bg4)">${escapeHtml(d.name)}</div>`}
    </div>
  </div>`;
}

function renderDeckGrid() {
  const el = document.getElementById('deckGridArea');
  if (!el) return;
  // A repaint mid-drag would replace the tile under the finger with a new node.
  if (_deckOrderState && _deckOrderState.active) return;

  const ownedHtml = decks.map(d => _deckGridCard(d, false)).join('');
  const sharedHtml = sharedDecks.map(d => _deckGridCard(d, true)).join('');

  if (!ownedHtml && !sharedHtml) {
    el.innerHTML = `<div class="deck-grid"><div class="deck-grid-empty">
      <img src="https://cards.scryfall.io/back.jpg" alt="Magic card back" style="width:60px;border-radius:6px;opacity:0.35;margin-bottom:1rem;box-shadow:0 4px 12px rgba(0,0,0,0.4)">
      <div class="deck-grid-empty-title">No decks yet</div>
      <p>Create your first deck to get started</p>
      <button class="btn btn-primary" onclick="createNewDeck()">+ Create Deck</button>
    </div></div>`;
    return;
  }

  el.innerHTML =
    (ownedHtml
      ? `<div class="deck-grid" id="deckOrderGrid">${ownedHtml}</div>`
      : `<div class="deck-grid"><div class="deck-grid-empty" style="padding:2rem;text-align:center;color:var(--text3)">No decks yet — <button class="btn btn-primary btn-sm" onclick="createNewDeck()">+ Create Deck</button></div></div>`)
    + (sharedHtml ? `
      <div style="margin-top:1.75rem">
        <button type="button" class="deck-section-label" onclick="toggleSharedDecksCollapsed()"
          aria-expanded="${_sharedDecksCollapsed() ? 'false' : 'true'}"
          style="display:flex;align-items:center;gap:7px;background:none;border:none;cursor:pointer;padding:0;width:100%;text-align:left">
          <span aria-hidden="true" style="font-size:0.8em;color:var(--text3)">${_sharedDecksCollapsed() ? '▸' : '▾'}</span>
          Shared With Me
          <span style="color:var(--text3);font-weight:400">(${sharedDecks.length})</span>
        </button>
        ${_sharedDecksCollapsed() ? '' : `<div class="deck-grid">${sharedHtml}</div>`}
      </div>` : '');
}

// ── Reordering the deck grid ────────────────────────────────────────────────
// Press and hold a deck, then drag it where you want it. A hold rather than a
// plain drag because the tile's ordinary job is to open the deck, and on a
// phone a drag from rest is how you scroll the page.
//
// The order rides on the decks themselves (`order`), because the server returns
// them by created_at — sorting on load is the only thing that makes a new
// arrangement outlast the session.
const DECK_ORDER_HOLD_MS = 350;
const DECK_ORDER_SLOP = 8;
let _deckOrderState = null;
let _deckOrderSuppressClick = false;

/** Order decks by their stored position; ones never placed keep the tail. */
function sortDecksByStoredOrder() {
  if (!Array.isArray(decks) || decks.length < 2) return;
  decks.sort((a, b) => {
    const ao = Number.isFinite(a?.order) ? a.order : Infinity;
    const bo = Number.isFinite(b?.order) ? b.order : Infinity;
    return ao - bo;
  });
}

function _deckOrderCleanup() {
  const st = _deckOrderState;
  _deckOrderState = null;
  if (!st) return;
  clearTimeout(st.timer);
  window.removeEventListener('pointermove', _deckOrderMove, true);
  window.removeEventListener('pointerup', _deckOrderEnd, true);
  window.removeEventListener('pointercancel', _deckOrderEnd, true);
  window.removeEventListener('touchmove', _deckOrderTouchMove, _DECK_ORDER_TOUCH_OPTS);
  st.el?.classList.remove('is-reordering');
  document.getElementById('deckOrderGrid')?.classList.remove('is-reordering');
}

const _DECK_ORDER_TOUCH_OPTS = { passive: false, capture: true };

/**
 * The only thing that keeps a touch drag alive.
 *
 * A finger's gesture is committed to scrolling at touchstart, so switching
 * touch-action once the hold lands is too late: the first move cancels the
 * pointer stream and the drag dies after one event. preventDefault on a
 * non-passive touchmove is what actually takes the gesture back — and only once
 * the hold has landed, so a plain swipe over a deck still scrolls the page.
 */
function _deckOrderTouchMove(e) {
  if (_deckOrderState && _deckOrderState.active && e.cancelable) e.preventDefault();
}

function _deckOrderPointerDown(e, id) {
  if (e.button === 2 || !id) return;
  const el = e.currentTarget;
  const grid = document.getElementById('deckOrderGrid');
  if (!el || !grid || !grid.contains(el)) return;
  _deckOrderCleanup();
  _deckOrderState = {
    id, el, grid, active: false, pointerId: e.pointerId,
    startX: e.clientX, startY: e.clientY,
    timer: setTimeout(() => _deckOrderBegin(), DECK_ORDER_HOLD_MS),
  };
  window.addEventListener('pointermove', _deckOrderMove, true);
  window.addEventListener('pointerup', _deckOrderEnd, true);
  window.addEventListener('pointercancel', _deckOrderEnd, true);
  window.addEventListener('touchmove', _deckOrderTouchMove, _DECK_ORDER_TOUCH_OPTS);
}

function _deckOrderBegin() {
  const st = _deckOrderState;
  if (!st) return;
  st.active = true;
  st.el.classList.add('is-reordering');
  st.grid.classList.add('is-reordering');
  // No pointer capture: the dragged tile is moved between siblings as it goes,
  // and relocating a captured element drops the capture mid-drag. The listeners
  // are on window, so there is nothing to capture for.
  if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* unsupported */ } }
}

function _deckOrderMove(e) {
  const st = _deckOrderState;
  if (!st) return;
  if (!st.active) {
    // Moved before the hold landed — that was a scroll or a drag-off, not this.
    if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) > DECK_ORDER_SLOP) _deckOrderCleanup();
    return;
  }
  e.preventDefault();
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.browse-deck-card');
  if (!over || over === st.el || !st.grid.contains(over)) return;
  // Insert on the side the pointer is nearest, so the gap opens where it will land.
  const r = over.getBoundingClientRect();
  const after = e.clientX > r.left + r.width / 2;
  st.grid.insertBefore(st.el, after ? over.nextSibling : over);
}

function _deckOrderEnd() {
  const st = _deckOrderState;
  if (st && st.active) {
    _deckOrderCommit(st.grid);
    // The pointerup after a drag still fires a click on the tile, which would
    // open whatever deck it was dropped on.
    _deckOrderSuppressClick = true;
    setTimeout(() => { _deckOrderSuppressClick = false; }, 0);
  }
  _deckOrderCleanup();
}

function _deckOrderCommit(grid) {
  const ids = [...grid.querySelectorAll('.browse-deck-card[data-deck-id]')].map(el => el.dataset.deckId);
  if (ids.length !== decks.length) return;
  const byId = new Map(decks.map(d => [String(d.id), d]));
  const next = ids.map(id => byId.get(String(id))).filter(Boolean);
  if (next.length !== decks.length) return;
  decks.length = 0;
  decks.push(...next);
  // Renumber everything, not just what moved: decks that had never been placed
  // need a position now or they would all sort to the tail together.
  decks.forEach((d, i) => { d.order = i; });
  save('decks');
  if (typeof renderDeckSidebar === 'function') renderDeckSidebar();
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    if (!_deckOrderSuppressClick) return;
    if (!e.target.closest?.('.browse-deck-card')) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  // A tile is mostly a card image, and an image is natively draggable: holding
  // one and moving handed the gesture to the browser's own drag-and-drop, which
  // peeled off a translucent copy of the art and ended the pointer stream — the
  // tile looked picked up and nothing reordered.
  document.addEventListener('dragstart', e => {
    if (e.target.closest?.('#deckOrderGrid')) e.preventDefault();
  }, true);
}
globalThis._deckOrderPointerDown = _deckOrderPointerDown;
globalThis.sortDecksByStoredOrder = sortDecksByStoredOrder;

function _deckSidebarItem(d) {
  const total  = d.cards.reduce((s,c)=>s+c.qty,0);
  const issues = validateDeck(d);
  const badge  = issues.some(i => i.severity === 'error')
    ? `<span class="deck-card-valid-dot deck-card-valid-dot--error" title="Invalid deck">${_deckValidIconSvg('error')}</span>`
    : issues.length ? `<span class="deck-card-valid-dot deck-card-valid-dot--warn" title="Deck has warnings">${_deckValidIconSvg('warn')}</span>` : '';
  return `
  <div class="deck-sidebar-item ${activeDeckId === d.id ? 'active' : ''}" onclick="selectDeck('${d.id}')">
    ${_deckImage(d)
      ? `<img src="${escapeHtml(_deckImage(d))}" alt="${escapeHtml(d.name)}" style="width:100%;height:100%;object-fit:cover;object-position:center top;display:block">`
      : `<div class="deck-grid-placeholder" style="width:100%;height:100%;background:var(--bg4)">${escapeHtml(d.name)}</div>`}
    <div style="position:absolute;bottom:0;left:0;right:0;padding:18px 8px 7px;background:linear-gradient(transparent,rgba(0,0,0,0.85))">
      <div class="deck-sidebar-name">${escapeHtml(d.name)}</div>
      <div class="deck-sidebar-meta">${escapeHtml(d.format)} · ${total} cards</div>
    </div>
    ${badge ? `<div style="position:absolute;bottom:7px;right:7px">${badge}</div>` : ''}
  </div>`;
}

function renderDeckSidebar() {
  const sb = document.getElementById('deckSidebar');
  if (!sb) return;
  const ownedItems = decks.map(d => _deckSidebarItem(d)).join('');
  const sharedItems = sharedDecks.map(d => _deckSidebarItem(d)).join('');
  sb.innerHTML = ownedItems
    + (sharedItems ? `
      <button type="button" class="deck-sidebar-section-label" onclick="toggleSharedDecksCollapsed()"
        aria-expanded="${_sharedDecksCollapsed() ? 'false' : 'true'}"
        style="display:flex;align-items:center;gap:6px;background:none;border:none;cursor:pointer;width:100%;text-align:left">
        <span aria-hidden="true" style="font-size:0.8em;color:var(--text3)">${_sharedDecksCollapsed() ? '▸' : '▾'}</span>
        Shared <span style="color:var(--text3);font-weight:400">(${sharedDecks.length})</span>
      </button>${_sharedDecksCollapsed() ? '' : sharedItems}` : '');
}

function closeDeckDetail() {
  activeDeckId = null;
  activeDeckIsShared = false;
  localStorage.removeItem('mtg_active_deck_id');
  _deckHistoryVisible = false; // next deck's render re-enters via _applyDeckBuilderTab
  renderDecks();
}

function toggleDeckPublic() {
  if (activeDeckIsShared) return;
  const deck = decks.find(d => d.id === activeDeckId);
  if (!deck) return;
  deck.isPublic = !deck.isPublic;
  save('decks');
  const btn = document.getElementById('deckPublicToggleBtn');
  if (btn) _applyPublicToggleBtn(btn, deck.isPublic);
  showNotif(deck.isPublic ? 'Deck set to Public — visible in Browse Decks' : 'Deck set to Private');
}

function _applyPublicToggleBtn(btn, isPublic) {
  // A switch row: "Private" on its own read as either the state or the action.
  btn.innerHTML = `${isPublic ? SVG_GLOBE : SVG_LOCK}${toggleRowHtml('Public deck')}`;
  btn.style.color = '';
  btn.classList.toggle('active', !!isPublic);
  btn.title = isPublic ? 'Listed in Browse Decks for everyone — click to make private' : 'Only you (and people you share it with) can see this — click to list it in Browse Decks';
}

// ── Share link ("anyone with the link can view") ─────────────────────────────
function _deckShareUrl(token) { return location.origin + '/d/' + token; }

// While a deck is open, the address bar holds its share link (/d/<token>), so the
// URL can be pasted straight into other apps (the tabletop imports a deck from it).
// Opening one of your own decks makes its link the first time; a link the owner
// disabled is never re-made here (the server refuses `auto` then, too). Leaving
// the deck, or the Decks tab, puts the address back to '/'.
const _deckLinkAutoTried = new Set();

function _syncDeckAddressBar() {
  try {
    if (document.body.classList.contains('public-view-mode')) return;
    const path = location.pathname;
    if (path !== '/' && !/^\/d\/[^/]+$/.test(path)) return;
    const onDecks = typeof _currentShowTabId === 'function' ? _currentShowTabId() === 'decks' : true;
    const deck = onDecks && activeDeckId ? getActiveDeck() : null;
    let want = '/';
    if (deck && deck.shareToken) {
      want = '/d/' + encodeURIComponent(deck.shareToken);
    } else if (deck && !activeDeckIsShared && !_deckLinkAutoTried.has(deck.id)) {
      _deckLinkAutoTried.add(deck.id);
      void _autoCreateDeckLink(deck);
    }
    if (path !== want) history.replaceState(history.state, '', want + location.search + location.hash);
  } catch (_) {}
}

async function _autoCreateDeckLink(deck) {
  try {
    const r = await apiPostJson('/decks/' + deck.id + '/share-link', { auto: true });
    if (r && r.token) {
      deck.shareToken = r.token;
      if (activeDeckId === deck.id) _syncDeckAddressBar();
    }
  } catch (_) {
    // Not on the server yet (a deck made a moment ago) or offline: try again on a later open.
    setTimeout(() => _deckLinkAutoTried.delete(deck.id), 30000);
  }
}

function _syncDeckShareLinkBtn(deck) {
  const btn = document.getElementById('deckShareLinkBtn');
  if (!btn) return;
  // Plain button, not a toggle — it opens the Share modal either way. The
  // active state used to mean "a link exists", which the modal itself now says.
  btn.style.color = '';
  btn.classList.remove('active');
  btn.title = 'Share this deck — link or collaborators';
}

function openDeckShareLinkModal() {
  if (activeDeckIsShared) return;
  const m = document.getElementById('deckShareLinkModal');
  if (!m) return;
  m.classList.add('open');
  _renderDeckShareLinkBody();
  // Collaborators moved in from the retired Share tab; nothing else renders
  // them now, so the modal has to populate the list when it opens.
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck && typeof renderCollaboratorsPanel === 'function') {
    Promise.resolve(renderCollaboratorsPanel(deck)).catch(() => {});
  }
}

function closeDeckShareLinkModal() {
  document.getElementById('deckShareLinkModal')?.classList.remove('open');
}

function _renderDeckShareLinkBody() {
  const body = document.getElementById('deckShareLinkBody');
  const deck = getActiveDeck();
  if (!body || !deck) return;
  const token = deck.shareToken;
  if (!token) {
    body.innerHTML = `
      <p class="dsl-desc">Anyone with the link can view this deck (read-only) — no account needed. It won't appear in Browse Decks unless you also mark the deck Public.</p>
      <button class="btn btn-primary" onclick="enableDeckShareLink()">Create share link</button>`;
    return;
  }
  const url = _deckShareUrl(token);
  body.innerHTML = `
    <p class="dsl-desc">Anyone with this link can view the deck (read-only). They'll need an account to do anything else.</p>
    <div class="dsl-row">
      <input id="dslUrlInput" class="input" type="text" readonly value="${escapeHtml(url)}" onclick="this.select()">
      <button class="btn btn-primary btn-sm" onclick="copyDeckShareLink()">Copy</button>
    </div>
    <div class="dsl-actions">
      <button class="btn btn-ghost btn-sm" onclick="regenerateDeckShareLink()" title="Invalidate the current link and create a new one">Regenerate</button>
      <button class="btn btn-danger btn-sm" onclick="revokeDeckShareLink()">Disable link</button>
    </div>`;
}

async function enableDeckShareLink(regenerate = false) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  try {
    const r = await apiPostJson('/decks/' + deck.id + '/share-link', regenerate ? { regenerate: true } : {});
    deck.shareToken = r.token;
    _renderDeckShareLinkBody();
    _syncDeckShareLinkBtn(deck);
    _syncDeckAddressBar();
    if (regenerate) showNotif('New share link created — the old one no longer works');
  } catch (e) {
    showNotif('Could not create link: ' + e.message, true);
  }
}

function regenerateDeckShareLink() { enableDeckShareLink(true); }

async function revokeDeckShareLink() {
  const deck = getActiveDeck();
  if (!deck) return;
  try {
    await apiDelete('/decks/' + deck.id + '/share-link');
    deck.shareToken = null;
    _deckLinkAutoTried.add(deck.id);
    _renderDeckShareLinkBody();
    _syncDeckShareLinkBtn(deck);
    _syncDeckAddressBar();
    showNotif('Share link disabled');
  } catch (e) {
    showNotif('Could not disable link: ' + e.message, true);
  }
}

function copyDeckShareLink() {
  const deck = getActiveDeck();
  if (!deck?.shareToken) return;
  const url = _deckShareUrl(deck.shareToken);
  const done = () => showNotif('Link copied to clipboard');
  const fallback = () => { const i = document.getElementById('dslUrlInput'); if (i) { i.select(); try { document.execCommand('copy'); done(); } catch (_) {} } };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done).catch(fallback);
  else fallback();
}

// ── Commander search ──────────────────────────────────────────────────────────

const COLOR_HEX     = { W:'#f8f6d8', U:'#0e68ab', B:'#150b00', R:'#d3202a', G:'#00733e' };

function commanderQuery(format) {
  if (format === 'Brawl')       return 'is:commander f:brawl';
  if (format === 'Oathbreaker') return 't:planeswalker is:legendary';
  return 'is:commander';        // Commander, anything else
}

let _cmdSearchTimer = null;
function searchCommanderInput(q, resultsId, format) {
  const el = document.getElementById(resultsId);
  if (!el) return;
  if (!q || q.length < 2) { el.style.display = 'none'; el.innerHTML = ''; return; }
  clearTimeout(_cmdSearchTimer);
  _cmdSearchTimer = setTimeout(async () => {
    el.style.display = 'block';
    el.innerHTML = '<div style="padding:16px;font-size:0.82rem;color:var(--text3)">Searching…</div>';
    try {
      const query = `${commanderQuery(format)} name:${encodeURIComponent(q)}`;
      const res = await fetch(`https://api.scryfall.com/cards/search?q=${query}&order=released&unique=prints`);
      const data = await res.json();
      if (!data.data?.length) {
        el.innerHTML = '<div style="padding:16px;font-size:0.82rem;color:var(--text3)">No legendary commanders found</div>';
        return;
      }
      const cards = data.data.slice(0, 48);
      const names = [...new Set(cards.map(c => c.name))];
      const byName = names.map(n => ({ name: n, prints: cards.filter(c => c.name === n) }));

      el.innerHTML = byName.map(group => {
        const ci = group.prints[0]?.color_identity || [];
        const pips = colorPips(ci);
        const nameLower = group.name.toLowerCase();
        const ownedTotal = (_ownershipCollection() || []).reduce((acc, c) =>
          (c.name || '').toLowerCase() === nameLower ? acc + (c.qty || 1) : acc, 0);
        const ownedBadge = ownedTotal > 0
          ? `<span style="font-size:0.68rem;background:rgba(0,200,150,0.15);color:var(--teal);border:1px solid rgba(0,200,150,0.3);border-radius:10px;padding:1px 8px;white-space:nowrap">${ownedTotal}× owned</span>`
          : '';

        const printCards = group.prints.map(c => {
          const img     = c.image_uris?.small || c.card_faces?.[0]?.image_uris?.small || '';
          const imgFull = c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal || img;
          const ciArr   = c.color_identity || [];
          const safeImgFull = imgFull.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
          const safeName    = c.name.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
          const safeCI      = JSON.stringify(ciArr).replace(/"/g,'&quot;');
          const isOwnedPrint = (_ownershipCollection() || []).some(col => col.scryfallId === c.id);
          const borderColor = isOwnedPrint ? 'var(--teal)' : 'transparent';
          return `
            <div onclick="selectCommanderResult('${resultsId}','${safeName}','${safeCI}','${safeImgFull}','${c.id}')"
              title="${escapeHtml(c.name)} · ${escapeHtml(c.set_name)}"
              style="cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px">
              <div style="border-radius:6px;overflow:hidden;border:2px solid ${borderColor};transition:border-color 0.15s;width:120px"
                onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='${borderColor}'">
                ${img
                  ? `<img src="${escapeHtml(img)}" style="width:120px;display:block" alt="${escapeHtml(c.name)}" loading="lazy">`
                  : `<div style="width:120px;height:167px;background:var(--bg4);display:flex;align-items:center;justify-content:center;font-size:0.65rem;color:var(--text3);text-align:center;padding:6px">${escapeHtml(c.name)}</div>`}
              </div>
              <span style="font-size:0.64rem;color:var(--text3);text-transform:uppercase;letter-spacing:0.04em">${escapeHtml(c.set)}</span>
              ${isOwnedPrint ? `<span style="font-size:0.6rem;color:var(--teal);letter-spacing:0.02em">owned</span>` : ''}
            </div>`;
        }).join('');

        return `
          <div style="padding:14px 16px 12px;border-bottom:1px solid var(--border2)">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap">
              <span style="font-size:0.9rem;font-family:'Cinzel',serif;color:var(--text)">${escapeHtml(group.name)}</span>
              <span style="display:flex;gap:5px;align-items:center">${pips}</span>
              <span style="font-size:0.7rem;color:var(--text3)">${group.prints.length} version${group.prints.length !== 1 ? 's' : ''}</span>
              ${ownedBadge}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:10px">${printCards}</div>
          </div>`;
      }).join('');
    } catch(e) {
      el.innerHTML = '<div style="padding:16px;font-size:0.82rem;color:var(--red)">Search failed — check connection</div>';
    }
  }, 280);
}

function selectCommanderResult(resultsId, name, colorsJson, imgUrl, scryfallId) {
  const colors = JSON.parse(colorsJson.replace(/&quot;/g, '"'));
  closeCommanderDropdown(resultsId);
  if (resultsId === 'newDeckCommanderResults') {
    document.getElementById('newDeckCommanderName').value   = name;
    document.getElementById('newDeckCommanderColors').value = JSON.stringify(colors);
    document.getElementById('newDeckCommanderSearch').value  = '';
    document.getElementById('newDeckCommanderLabel').textContent = name;
    document.getElementById('newDeckCommanderImg').src = imgUrl;
    document.getElementById('newDeckCommanderPips').innerHTML = colorPips(colors);
    let imgField = document.getElementById('newDeckCommanderImage');
    if (!imgField) {
      imgField = document.createElement('input');
      imgField.type = 'hidden'; imgField.id = 'newDeckCommanderImage';
      document.getElementById('newDeckCommanderChosen').appendChild(imgField);
    }
    imgField.value = imgUrl;
    // Store scryfallId so submitNewDeck can add the card
    let idField = document.getElementById('newDeckCommanderScryfallId');
    if (!idField) {
      idField = document.createElement('input');
      idField.type = 'hidden'; idField.id = 'newDeckCommanderScryfallId';
      document.getElementById('newDeckCommanderChosen').appendChild(idField);
    }
    idField.value = scryfallId || '';
    document.getElementById('newDeckCommanderChosen').style.display = 'flex';
    const foilChk = document.getElementById('newDeckCommanderFoil');
    if (foilChk) foilChk.checked = false;
    const optsEl = document.getElementById('newDeckCommanderOptions');
    if (optsEl) optsEl.style.display = 'flex';
    _updateNewDeckCommanderAddCollVisibility();
  } else {
    // Active-deck commander picker: stage the choice so the user can pick a finish and
    // decide whether to add the copy to their collection before it's applied.
    _stageActiveDeckCommander(name, colors, imgUrl, scryfallId);
  }
}

/** Show/hide the new-deck "add to collection" option depending on whether that exact
 *  printing + finish is already owned (no point adding a copy you already have). */
function _updateNewDeckCommanderAddCollVisibility() {
  const sid = document.getElementById('newDeckCommanderScryfallId')?.value || '';
  const foil = !!document.getElementById('newDeckCommanderFoil')?.checked;
  const label = document.getElementById('newDeckCommanderAddCollLabel');
  const chk = document.getElementById('newDeckCommanderAddColl');
  if (!label || !chk) return;
  const owned = !!sid && (collection || []).some(c => c.scryfallId === sid && !!c.foil === foil);
  if (owned) { label.style.display = 'none'; chk.checked = false; }
  else { label.style.display = 'flex'; }
}

function onNewDeckCommanderFoilChange() {
  _updateNewDeckCommanderAddCollVisibility();
}

let _pendingActiveDeckCommander = null;

function _stageActiveDeckCommander(name, colors, imgUrl, scryfallId) {
  _pendingActiveDeckCommander = { name, colors, imgUrl, scryfallId };
  const chosen = document.getElementById('commanderPickerChosen');
  if (!chosen) { // markup missing → apply directly (non-foil, no collection add)
    _applyActiveDeckCommander(name, colors, imgUrl, scryfallId, false, false);
    return;
  }
  const imgEl = document.getElementById('commanderPickerChosenImg');
  if (imgEl) imgEl.src = imgUrl || '';
  const nameEl = document.getElementById('commanderPickerChosenName');
  if (nameEl) nameEl.textContent = name;
  const foilChk = document.getElementById('commanderPickerFoil');
  if (foilChk) foilChk.checked = false;
  chosen.style.display = 'flex';
  _updateActiveDeckCommanderAddCollVisibility();
}

function _updateActiveDeckCommanderAddCollVisibility() {
  const sid = _pendingActiveDeckCommander?.scryfallId || '';
  const foil = !!document.getElementById('commanderPickerFoil')?.checked;
  const label = document.getElementById('commanderPickerAddCollLabel');
  const chk = document.getElementById('commanderPickerAddColl');
  if (!label || !chk) return;
  const owned = !!sid && (collection || []).some(c => c.scryfallId === sid && !!c.foil === foil);
  if (owned) { label.style.display = 'none'; chk.checked = false; }
  else { label.style.display = 'flex'; }
}

function onActiveDeckCommanderFoilChange() {
  _updateActiveDeckCommanderAddCollVisibility();
}

function confirmActiveDeckCommander() {
  const p = _pendingActiveDeckCommander;
  if (!p) return;
  const foil = !!document.getElementById('commanderPickerFoil')?.checked;
  const addColl = !!document.getElementById('commanderPickerAddColl')?.checked;
  _applyActiveDeckCommander(p.name, p.colors, p.imgUrl, p.scryfallId, foil, addColl);
}

async function _applyActiveDeckCommander(name, colors, imgUrl, scryfallId, foil, addColl) {
  const deck = getActiveDeck();
  if (!deck) return;
  deck.commander = name;
  deck.commanderColorIdentity = colors;
  deck.commanderImage = imgUrl;
  if (scryfallId) await addCommanderCardToDeck(deck, scryfallId, { foil, addToCollection: addColl, image: imgUrl });
  saveActiveDeck(deck);
  _pendingActiveDeckCommander = null;
  closeCommanderEdit();
  renderDecks();
  showNotif(`Commander set to ${name}`);
}

function sortColorsWUBRG(colors) {
  const order = ['W', 'U', 'B', 'R', 'G'];
  const set = new Set((colors || []).map(c => String(c || '').toUpperCase()));
  return order.filter(c => set.has(c));
}

function colorPips(colors) {
  return sortColorsWUBRG(colors).map(col =>
    `<img src="https://svgs.scryfall.io/card-symbols/${col}.svg" class="mana-pip" alt="${col}" title="${col}">`
  ).join('');
}

function colorComboName(colors) {
  const sorted = sortColorsWUBRG(colors);
  if (!sorted.length) return null;
  const key = sorted.join('');
  return {
    W: 'Mono-White',   U: 'Mono-Blue',   B: 'Mono-Black',  R: 'Mono-Red',    G: 'Mono-Green',
    WU: 'Azorius',  WB: 'Orzhov',   WR: 'Boros',    WG: 'Selesnya',
    UB: 'Dimir',    UR: 'Izzet',    UG: 'Simic',
    BR: 'Rakdos',   BG: 'Golgari',  RG: 'Gruul',
    WUB: 'Esper',   WUR: 'Jeskai',  WUG: 'Bant',
    WBR: 'Mardu',   WBG: 'Abzan',   WRG: 'Naya',
    UBR: 'Grixis',  UBG: 'Sultai',  URG: 'Temur',   BRG: 'Jund',
    WUBR: 'Non-Green', WUBG: 'Non-Red', WURG: 'Non-Black', WBRG: 'Non-Blue', UBRG: 'Non-White',
    WUBRG: 'Five-Color',
  }[key] || null;
}

function closeCommanderDropdown(resultsId) {
  const el = document.getElementById(resultsId);
  if (el) el.style.display = 'none';
}

// Close dropdowns on outside click
document.addEventListener('click', e => {
  ['newDeckCommanderResults','activeDeckCommanderResults'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.contains(e.target) && e.target.id !== 'newDeckCommanderSearch' && e.target.id !== 'activeDeckCommanderSearchInput')
      el.style.display = 'none';
  });
});

function clearCommanderChoice(prefix) {
  document.getElementById(prefix + 'DeckCommanderName').value   = '';
  document.getElementById(prefix + 'DeckCommanderColors').value = '';
  document.getElementById(prefix + 'DeckCommanderChosen').style.display = 'none';
  if (prefix === 'newDeck') {
    const opts = document.getElementById('newDeckCommanderOptions');
    if (opts) opts.style.display = 'none';
    const foil = document.getElementById('newDeckCommanderFoil');
    if (foil) foil.checked = false;
    const addColl = document.getElementById('newDeckCommanderAddColl');
    if (addColl) addColl.checked = false;
    const idField = document.getElementById('newDeckCommanderScryfallId');
    if (idField) idField.value = '';
  }
}

function openCommanderEdit() {
  const modal = document.getElementById('commanderPickerModal');
  if (!modal) return;
  const input = document.getElementById('activeDeckCommanderSearchInput');
  if (input) input.value = '';
  const results = document.getElementById('activeDeckCommanderResults');
  if (results) results.innerHTML = '';
  const chosen = document.getElementById('commanderPickerChosen');
  if (chosen) chosen.style.display = 'none';
  _pendingActiveDeckCommander = null;
  modal.classList.add('open');
  setTimeout(() => input?.focus(), 80);
}

function closeCommanderEdit() {
  document.getElementById('commanderPickerModal')?.classList.remove('open');
  const input = document.getElementById('activeDeckCommanderSearchInput');
  if (input) input.value = '';
  const results = document.getElementById('activeDeckCommanderResults');
  if (results) results.innerHTML = '';
  const chosen = document.getElementById('commanderPickerChosen');
  if (chosen) chosen.style.display = 'none';
  _pendingActiveDeckCommander = null;
}

// ── Commander card helper ─────────────────────────────────────────────────────

/**
 * Scryfall serves each printing's art under that printing's own id, so the id inside an
 * image URL says which printing the picture belongs to. That is how we tell art that really
 * is this printing's from art a card lookup answered with for a *different* one.
 */
function _imageIsForPrinting(url, scryfallId) {
  const u = String(url || '').toLowerCase();
  const sid = String(scryfallId || '').toLowerCase();
  return !!u && !!sid && u.includes(sid);
}

/**
 * What the user themselves put on a deck slot, as opposed to what the printing decides.
 * Re-printing a commander through the picker rebuilds the slot, and without this the tags,
 * tiers and per-card overrides on it were thrown away with the old printing.
 */
const _DECK_SLOT_USER_FIELDS = ['customTags', 'customTagTiers', 'deckTags', 'roleTags',
  'starred', 'customCmc', 'customPips'];

function _carryDeckSlotUserFields(from, to) {
  if (!from || !to) return;
  for (const k of _DECK_SLOT_USER_FIELDS) {
    if (from[k] != null) to[k] = from[k];
  }
}

/** Same card, a different printing of it — as opposed to swapping in another commander. */
function _isSamePrintedCard(a, b) {
  if (!a || !b) return false;
  const oa = String(a.oracleId || a.oracle_id || '').toLowerCase();
  const ob = String(b.oracleId || b.oracle_id || '').toLowerCase();
  if (oa && ob) return oa === ob;
  return String(a.name || '').trim().toLowerCase() === String(b.name || '').trim().toLowerCase();
}

async function addCommanderCardToDeck(deck, scryfallId, opts = {}) {
  // Keep the outgoing commander: when this is the same card in a new printing, its slot is
  // being re-printed, not replaced, and the collection copy behind it should follow too.
  const prev = (deck.cards || []).find(c => c.isCommander) || null;
  deck.cards = deck.cards.filter(c => !c.isCommander);

  // Prefer an owned copy of this printing (matching finish first) as a rich template,
  // otherwise fetch from Scryfall.
  let base = _ownershipCollection().find(c => c.scryfallId === scryfallId && !!c.foil === !!opts.foil)
          || _ownershipCollection().find(c => c.scryfallId === scryfallId);
  let card;
  let sc = null;
  if (base) {
    card = { ...base };
  } else {
    try {
      sc = await fetchCardById(scryfallId);
      if (!sc) return;
      card = cardToEntry(sc, 1);
    } catch(e) { return; }
  }
  // A printing is only sold in the finishes it was printed in: picking a foil-only or etched
  // version while the finish box is clear used to mint a plain copy that was never made, and
  // the price log has no number for it, so the commander showed no price and the deck total
  // dropped by its value.
  const foil = _finishOfferedByPrinting(sc || card, opts.foil);
  card.scryfallId = scryfallId;
  card.foil = foil;
  card.uid = scryfallId + (foil ? '_f' : '_n');
  // The picker hands us the art of the printing the user actually clicked. A card lookup can
  // answer with a *representative* printing's art instead (the oracle catalog stores one per
  // card), which silently put the wrong picture on the commander slot — the deck tile and the
  // inspector both read the slot, so the chosen printing never showed up.
  if (opts.image && !_imageIsForPrinting(card.imageLarge || card.image, scryfallId)) {
    card.image = opts.image;
    card.imageLarge = opts.image;
  }

  const newCmd = { ...card, qty: 1, isCommander: true };
  const reprint = _isSamePrintedCard(prev, newCmd);
  if (reprint) _carryDeckSlotUserFields(prev, newCmd);
  _applyGlobalCustomTagsToCard(newCmd);
  deck.cards.unshift(newCmd);

  if (opts.addToCollection) {
    _addCommanderCopyToCollection(newCmd, scryfallId, foil);
  } else if (reprint && prev.scryfallId && prev.scryfallId !== scryfallId) {
    // Re-printing through this picker moves the collection copy behind the commander the same
    // way the version picker does; otherwise the deck showed one printing and the collection
    // went on showing the other.
    const moved = _transferCollectionCopyForDeckReprint(
      prev.scryfallId, !!prev.foil,
      { id: scryfallId, finishes: (sc || card).finishes },
      prev.qty || 1,
      { ...card, isCommander: false, qty: 1 });
    if (moved) {
      save('collection');
      if (typeof renderCollection === 'function') renderCollection();
      if (typeof updateStats === 'function') updateStats();
    }
  }
}

/** Add a single copy of the chosen commander printing+finish to the user's collection,
 *  stacking onto an existing row if that exact printing+finish is already there. */
function _addCommanderCopyToCollection(cardLike, scryfallId, foil) {
  if (typeof collection === 'undefined') return;
  const uid = scryfallId + (foil ? '_f' : '_n');
  const existing = collection.find(c => c.uid === uid
    || (c.scryfallId === scryfallId && !!c.foil === !!foil));
  if (typeof applyCollectionQtyAdd === 'function') {
    if (existing) applyCollectionQtyAdd(existing, existing, 1, {});
    else {
      const { isCommander, qty, deckTags, ...rest } = cardLike;
      applyCollectionQtyAdd(null, { ...rest, uid, scryfallId, foil: !!foil, qty: 1 }, 1, {});
    }
  } else if (existing) {
    existing.qty = (existing.qty || 0) + 1;
    existing.addedAt = Date.now();
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', existing, 1);
  } else {
    const { isCommander, qty, deckTags, ...rest } = cardLike;
    const now = Date.now();
    const newCard = { ...rest, uid, scryfallId, foil: !!foil, qty: 1, addedAt: now, firstAddedAt: now };
    collection.push(newCard);
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', newCard, 1);
  }
  save('collection');
  if (typeof renderCollection === 'function') renderCollection();
  if (typeof updateStats === 'function') updateStats();
}

// ── Deck CRUD ─────────────────────────────────────────────────────────────────

function createNewDeck() {
  document.getElementById('newDeckName').value = '';
  document.getElementById('newDeckFormat').value = 'Commander';
  document.getElementById('newDeckCommanderSearch').value = '';
  document.getElementById('newDeckCommanderName').value = '';
  document.getElementById('newDeckCommanderColors').value = '';
  const idField = document.getElementById('newDeckCommanderScryfallId');
  if (idField) idField.value = '';
  document.getElementById('newDeckCommanderChosen').style.display = 'none';
  const cmdOpts = document.getElementById('newDeckCommanderOptions');
  if (cmdOpts) cmdOpts.style.display = 'none';
  const cmdFoil = document.getElementById('newDeckCommanderFoil');
  if (cmdFoil) cmdFoil.checked = false;
  const cmdAddColl = document.getElementById('newDeckCommanderAddColl');
  if (cmdAddColl) cmdAddColl.checked = false;
  document.getElementById('newDeckNotes').value = '';
  toggleNewDeckCommanderField();
  document.getElementById('newDeckModal').classList.add('open');
  setTimeout(() => document.getElementById('newDeckName').focus(), 80);
}

function toggleNewDeckCommanderField() {
  const fmt = document.getElementById('newDeckFormat').value;
  const show = ['Commander','Brawl','Oathbreaker'].includes(fmt);
  document.getElementById('newDeckCommanderWrap').style.display = show ? 'block' : 'none';
}

async function submitNewDeck() {
  const name = document.getElementById('newDeckName').value.trim();
  if (!name) { document.getElementById('newDeckName').focus(); return; }
  const format   = document.getElementById('newDeckFormat').value;
  const commander = document.getElementById('newDeckCommanderName').value.trim() || null;
  const commanderColorIdentity = commander
    ? JSON.parse(document.getElementById('newDeckCommanderColors').value || '[]')
    : [];
  const commanderImage   = document.getElementById('newDeckCommanderImage')?.value || null;
  const commanderScryId  = document.getElementById('newDeckCommanderScryfallId')?.value || null;
  const commanderFoil    = !!document.getElementById('newDeckCommanderFoil')?.checked;
  const commanderAddColl = !!document.getElementById('newDeckCommanderAddColl')?.checked;
  const notes = document.getElementById('newDeckNotes').value.trim() || null;
  const deck = { id: Date.now().toString(), name, format, commander, commanderColorIdentity, commanderImage, notes, cards: [], maybeboard: [], sideboard: [], sideboardEnabled: false, adds: [], cuts: [], zoneLayout: 2, colors: [] };
  decks.push(deck); activeDeckId = deck.id;
  localStorage.setItem('mtg_active_deck_id', deck.id);
  document.getElementById('newDeckModal').classList.remove('open');
  if (commanderScryId) await addCommanderCardToDeck(deck, commanderScryId, { foil: commanderFoil, addToCollection: commanderAddColl, image: commanderImage });
  save('decks'); renderDecks();
}

function closeNewDeckModal() {
  document.getElementById('newDeckModal').classList.remove('open');
}

/** "Deck name (copy)", "(copy 2)" … — never silently two decks with one name. */
function _uniqueDeckName(base) {
  const taken = new Set((decks || []).map(d => String(d.name || '').toLowerCase()));
  let name = `${base} (copy)`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (copy ${n})`;
  return name;
}

/**
 * Take a copy of the deck on screen into this account.
 *
 * The copy is an ordinary deck of yours from the moment it lands — editable,
 * counted against your collection like any other, and with none of the
 * original's sharing: not public, no share link, no owner but you. The planning
 * zones start empty; adds and cuts are the owner's working notes, not part of
 * the list itself.
 */
async function copyDeckToMyDecks() {
  const src = getActiveDeck();
  if (!src) return;
  const id = Date.now().toString();
  const cloneCards = list => (Array.isArray(list) ? list : []).map(c => {
    const card = JSON.parse(JSON.stringify(c));
    delete card.customTags;
    return card;
  });
  const copy = {
    id,
    name: _uniqueDeckName(src.name || 'Untitled'),
    format: src.format || '',
    commander: src.commander || null,
    commanderColorIdentity: src.commanderColorIdentity || [],
    commanderImage: src.commanderImage || null,
    notes: src.notes || null,
    cards: cloneCards(src.cards),
    maybeboard: cloneCards(_deckMaybeBoard(src)),
    sideboard: cloneCards(src.sideboard),
    sideboardEnabled: !!src.sideboardEnabled,
    adds: [], cuts: [],
    zoneLayout: src.zoneLayout || 2,
    colors: src.colors || [],
    isPublic: false,
  };
  decks.push(copy);
  save('decks');
  showNotif(`Copied to your decks as "${copy.name}"`);
  selectDeck(id);
}
globalThis.copyDeckToMyDecks = copyDeckToMyDecks;

/**
 * A deck opened from Browse or a share link: the owner's own view of it, with
 * every way of changing it gone.
 *
 * It rides the shared-deck path — `userPermission: 'view'` is the flag the
 * builder already reads — but is marked `isPublicView` so the parts that assume
 * the deck is genuinely shared *with* this account (the collaborator refresh,
 * the realtime room) sit it out. Those endpoints answer 403 for a deck nobody
 * shared with you, which is correct and not worth asking.
 */
function openDeckReadOnly(deck, meta = {}) {
  if (!deck || !deck.id) { showNotif('Could not open that deck', true); return; }
  deck.userPermission = 'view';
  deck.isPublicView = true;
  if (meta.ownerId != null) deck.ownerId = meta.ownerId;
  if (meta.ownerEmail) deck.ownerEmail = meta.ownerEmail;
  sharedDecks = [...(Array.isArray(sharedDecks) ? sharedDecks : []).filter(d => d.id !== deck.id), deck];
  if (typeof showTab === 'function') showTab('decks');
  selectDeck(deck.id);
}
globalThis.openDeckReadOnly = openDeckReadOnly;

/** True while the open deck is somebody else's, opened read-only. */
function activeDeckIsPublicView() {
  return !!(activeDeckIsShared && getActiveDeck()?.isPublicView);
}
globalThis.activeDeckIsPublicView = activeDeckIsPublicView;

function selectDeck(id) {
  if (typeof leaveDeckRoom === 'function') leaveDeckRoom();
  activeDeckId = id;
  activeDeckIsShared = !decks.some(d => d.id === id);
  if (typeof clearDeckOwnerCollectionLookup === 'function') clearDeckOwnerCollectionLookup();
  localStorage.setItem('mtg_active_deck_id', id);
  _deckHistoryVisible = false; // the render's _applyDeckBuilderTab refetches for this deck
  if (typeof joinDeckRoom === 'function' && !activeDeckIsPublicView()) joinDeckRoom(id);
  void _selectDeckRefreshAndRender(id);
}

async function _selectDeckRefreshAndRender(id) {
  if (activeDeckIsShared && !activeDeckIsPublicView() && typeof refreshSharedDeckFromServer === 'function') {
    await refreshSharedDeckFromServer(id, { silent: true }).catch(() => {});
  }
  if (activeDeckId !== id) return;
  renderDecks();
  _enrichMissingDeckImages();
}

async function _enrichMissingDeckImages() {
  const deck = getActiveDeck();
  if (!deck) return;
  const missing = deck.cards.filter(c => c.scryfallId && (!c.image || !c.imageLarge));
  if (!missing.length) return;
  try {
    const res = await fetch('https://api.scryfall.com/cards/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiers: missing.map(c => ({ id: c.scryfallId })) }),
    });
    const data = await res.json();
    let changed = false;
    for (const sc of (data.data || [])) {
      const card = missing.find(c => c.scryfallId === sc.id);
      if (!card) continue;
      const imgS = sc.image_uris?.small  || sc.card_faces?.[0]?.image_uris?.small  || null;
      const imgN = sc.image_uris?.normal || sc.card_faces?.[0]?.image_uris?.normal || null;
      if (imgS || imgN) {
        card.image      = imgS || card.image;
        card.imageLarge = imgN || card.imageLarge;
        changed = true;
      }
    }
    if (changed) {
      saveActiveDeck(deck);
      renderDeckList(deck);
    }
  } catch (_) {}
}

function _backfillDeckCardTypeLines(deck) {
  if (!deck) return;
  let changed = false;
  _deckAllZoneCards(deck).forEach(c => {
    const before = JSON.stringify({
      type: c?.type, cmc: c?.cmc, mana: c?.mana, oracleId: c?.oracleId,
    });
    if (typeof ensureCardMetadata === 'function') ensureCardMetadata(c);
    else if (typeof ensureCardTypeLine === 'function') ensureCardTypeLine(c);
    const after = JSON.stringify({
      type: c?.type, cmc: c?.cmc, mana: c?.mana, oracleId: c?.oracleId,
    });
    if (before !== after) changed = true;
  });
  if (changed && !activeDeckIsShared) saveActiveDeck(deck);
}

// ── Deck analysis charts ──────────────────────────────────────────────────────
// One coalesced chart pass per frame instead of nine synchronous chart rebuilds
// (several destroy() + new Chart()) on every renderActiveDeck call — which runs on
// every single card add/remove. Skipped entirely while the Decks tab is hidden:
// every path that shows the tab re-enters renderActiveDeck (showTab → renderDecks),
// so charts catch up on activation.
let _deckChartsRaf = null;
function _renderDeckCharts(deck) {
  const run = (fn, label) => {
    try {
      fn(deck);
    } catch (err) {
      console.error(`Deck chart failed (${label}):`, err);
    }
  };
  run(renderManaCurve, 'mana curve');
  run(renderCommanderGameplan, 'commander gameplan');
  run(renderTypeBreakdown, 'type breakdown');
  run(renderManaCostProfile, 'mana cost');
  run(renderManaGenerationProfile, 'mana generation');
  run(renderOpeningHandChart, 'opening hand');
  run(renderLandCoverageChart, 'land coverage');
  run(renderCardDrawAccelChart, 'card draw');
  run(renderProbabilityChart, 'probability');
}

function _scheduleDeckChartsRender() {
  if (_deckChartsRaf != null) return;
  const raf = (typeof requestAnimationFrame === 'function')
    ? requestAnimationFrame
    : (cb) => setTimeout(cb, 16);
  _deckChartsRaf = raf(() => {
    _deckChartsRaf = null;
    const tab = document.getElementById('tab-decks');
    if (tab && !tab.classList.contains('active')) return;
    // Deck grid view (no open deck) has no chart panes to fill.
    if (document.getElementById('deckDetailArea')?.style.display === 'none') return;
    const deck = getActiveDeck();
    if (!deck) return;
    // Chart.js loads on demand (no longer a blocking boot script). First deck
    // open waits for it; if the CDN is unreachable, render anyway — the
    // Chart-based panes fail per-chart (caught) and the HTML-based ones still draw.
    if (typeof Chart === 'undefined' && typeof ensureChartJs === 'function') {
      ensureChartJs().then(
        () => _scheduleDeckChartsRender(),
        () => _renderDeckCharts(deck)
      );
      return;
    }
    _renderDeckCharts(deck);
  });
}

function renderActiveDeck() {
  const deck = getActiveDeck();
  if (!deck) return;
  if (activeDeckIsShared && deck.id && typeof ensureSharedDeckFresh === 'function') {
    ensureSharedDeckFresh(deck.id);
  }
  // Prune cut markers only when this user can persist the cleanup — a view-only
  // collaborator's auto-save used to 403 forever and block the deck's refreshes.
  if (typeof canEditActiveDeck !== 'function' || canEditActiveDeck()) {
    if (typeof _pruneStalePlannedCuts === 'function' && _pruneStalePlannedCuts(deck)) {
      if (typeof saveDeckPlanningNow === 'function') {
        saveDeckPlanningNow(deck).catch(() => {});
      } else {
        saveActiveDeck(deck, { planningOnly: true, planningImmediate: true });
      }
    }
  }
  _backfillDeckCardTypeLines(deck);
  _ensureDeckDisabledTags(deck);
  const gbSel = document.getElementById('deckGroupBySelect');
  if (gbSel) {
    if (gbSel.value === 'custom_tag') gbSel.value = 'tag_all';
    if (gbSel.value !== deckGroupBy) gbSel.value = deckGroupBy;
  }
  _syncDeckStackSortControls();
  _syncDeckListViewChrome();
  _syncDeckSideboardToggle();
  _applyDeckTagBadgesSetting();
  document.querySelectorAll('#deckStackOrientH, #deckStackOrientV').forEach(b => b.classList.remove('active'));
  const activeBtn = document.getElementById(deckStackOrient === 'horizontal' ? 'deckStackOrientH' : 'deckStackOrientV');
  if (activeBtn) activeBtn.classList.add('active');
  ensureDefaultDeckRoleTags();
  if (!activeDeckIsShared && syncDeckAutoRoleTags(deck)) saveActiveDeck(deck);
  _scheduleDeckMetadataHydrate(deck);
  _scheduleDeckScryfallTagRefresh(deck);
  document.getElementById('activeDeckName').textContent = deck.name;
  document.getElementById('activeDeckFormat').textContent = deck.format;
  const total = deck.cards.reduce((s,c) => s + c.qty, 0);
  const totalValue = _deckPrimaryValue(deck.cards);
  const topValueEl = document.getElementById('activeDeckValue');
  if (topValueEl) {
    topValueEl.textContent = `$${totalValue.toFixed(2)}`;
    // The markup's static title said TCG; the badge follows the displayed-price setting.
    topValueEl.title = `Total ${_primaryVendorLabel()} value of main deck cards`;
  }
  const target = FORMAT_RULES[deck.format]?.min || 60;
  const max    = FORMAT_RULES[deck.format]?.max;
  const countOk = total >= target && (!max || total <= max);
  const countEl = document.getElementById('deckListCount');
  countEl.textContent = total + ' / ' + (max || target);
  // Valid count wears the liquid-glass accent (same blend as the active tab); short/over stays red.
  countEl.style.color = countOk ? 'color-mix(in oklab, rgb(var(--lgx1)) 55%, rgb(var(--lgx2)))' : 'var(--red)';
  if (_deckSwapsEnabled(deck)) {
    const addQty = _deckPlannedAdds(deck).reduce((s, c) => s + (c.qty || 1), 0);
    const cutQty = _effectivePlannedCuts(deck).reduce((s, c) => s + (c.qty || 1), 0);
    if (addQty || cutQty) {
      const projected = total + addQty - cutQty;
      countEl.innerHTML = `${total} / ${max || target}${_deckSwapsProjectedHtml(projected)}`;
    }
  }
  const isCommanderFmt = ['Commander','Brawl','Oathbreaker'].includes(deck.format);
  const cmdEl = document.getElementById('activeDeckCommander');
  const cmdLabelEl = document.getElementById('activeDeckCommanderLabel');
  if (cmdLabelEl) cmdLabelEl.style.display = deck.commander ? '' : 'none';
  if (cmdEl) {
    cmdEl.textContent = deck.commander || '';
    cmdEl.style.display = deck.commander ? '' : 'none';
    const canEditCmd = isCommanderFmt && !activeDeckIsShared;
    cmdEl.onclick = canEditCmd ? openCommanderEdit : null;
    cmdEl.style.cursor = canEditCmd ? 'pointer' : '';
    cmdEl.title = canEditCmd ? 'Change commander' : '';
  }
  const cmdEditBtn = document.getElementById('activeDeckCommanderEditBtn');
  if (cmdEditBtn) cmdEditBtn.style.display = isCommanderFmt && !activeDeckIsShared ? '' : 'none';
  closeCommanderEdit();
  const notesEl = document.getElementById('activeDeckNotes');
  if (notesEl) { notesEl.textContent = deck.notes || ''; notesEl.style.display = deck.notes ? '' : 'none'; }

  // Owner-only controls
  const isOwner = !activeDeckIsShared;
  const pubBtn = document.getElementById('deckPublicToggleBtn');
  if (pubBtn) { pubBtn.style.display = isOwner ? '' : 'none'; if (isOwner) _applyPublicToggleBtn(pubBtn, !!deck.isPublic); }
  const shareBtn = document.getElementById('deckShareLinkBtn');
  if (shareBtn) { shareBtn.style.display = isOwner ? '' : 'none'; if (isOwner) _syncDeckShareLinkBtn(deck); }
  const delBtn = document.getElementById('deckDeleteBtn');
  if (delBtn) delBtn.style.display = isOwner ? '' : 'none';
  const renameBtn = document.getElementById('deckRenameBtn');
  if (renameBtn) renameBtn.style.display = isOwner ? '' : 'none';
  const deckVoiceBtn = document.getElementById('deckBuilderVoiceBtn');
  if (deckVoiceBtn) deckVoiceBtn.style.display = canEditActiveDeck() ? '' : 'none';
  // Everything that writes tags is off on a deck this account cannot change:
  // the reusable-tag manager beside the header and Refresh Tags in the ⋯ menu.
  const canEditHeader = canEditActiveDeck();
  // One flag on the tab for the panes: Analytics and Suggestions are full of
  // "+ Add" affordances that the write gate would refuse anyway — better not to
  // offer them. The gate stays underneath; this only stops the asking.
  document.getElementById('tab-decks')?.classList.toggle('deck-read-only', !canEditHeader);
  const copyBtn = document.getElementById('deckCopyToMineBtn');
  if (copyBtn) copyBtn.style.display = (typeof activeDeckIsPublicView === 'function' && activeDeckIsPublicView()) ? '' : 'none';
  const manageTagsBtn = document.getElementById('deckManageTagsBtn');
  if (manageTagsBtn) manageTagsBtn.style.display = canEditHeader ? '' : 'none';
  const refreshTagsBtn = document.getElementById('deckRefreshTagsBtn');
  if (refreshTagsBtn) refreshTagsBtn.style.display = canEditHeader ? '' : 'none';

  if (activeDeckIsShared && typeof loadDeckOwnerCollectionLookup === 'function') {
    loadDeckOwnerCollectionLookup(deck).then(() => {
      if (getActiveDeck()?.id !== deck.id) return;
      if (isDeckOwnershipEnabled()) _rebuildOwnershipMaps();
      renderDeckList(deck);
      renderCommanderGameplan(deck);
      _glassSelectEnsure();
      if (typeof _renderDeckSearchGrid === 'function') _renderDeckSearchGrid();
      scheduleEDHRECRefresh(0);
    });
  }


  renderDeckList(deck);
  _scheduleDeckChartsRender();
  renderDeckValidation(deck);
  scheduleDeckGameChangerRefresh(deck);
  renderCollaboratorsPanel(deck);
  _simAutoLoad();
  scheduleEDHRECRefresh(0);
  _applyDeckInfoCollapsed();
  _applyDeckBuilderTab();
  _glassSelectEnsure(); // pick up any selects the renderers above recreated
}

// ── Collaborators panel ───────────────────────────────────────────────────────

async function renderCollaboratorsPanel(deck) {
  const panel = document.getElementById('deckCollaboratorsPanel');
  if (!panel) return;
  if (activeDeckIsShared || !deck) { panel.style.display = 'none'; return; }
  panel.style.display = '';

  const listEl = document.getElementById('collabList');
  const errorEl = document.getElementById('collabError');
  if (!listEl) return;
  if (errorEl) errorEl.textContent = '';
  listEl.innerHTML = '<div class="collab-list-msg">Loading…</div>';

  try {
    const collabs = await apiFetch(`/decks/${deck.id}/collaborators`);
    if (!collabs.length) {
      listEl.innerHTML = '<div class="collab-list-msg">No collaborators yet</div>';
    } else {
      listEl.innerHTML = collabs.map(c => {
        const perm = c.permission || 'edit';
        const nextPerm = perm === 'edit' ? 'view' : 'edit';
        const safeEmail = c.email.replace(/'/g, "\\'");
        return `
        <div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)">
          <span class="collab-list-email">${escapeHtml(c.email)}</span>
          <button class="btn btn-sm collab-perm-badge collab-perm-badge--${perm}" title="Click to switch to ${nextPerm}"
            onclick="setCollaboratorPermission('${deck.id}',${c.id},'${nextPerm}')">${perm === 'edit' ? 'Edit' : 'View'}</button>
          <button class="btn btn-ghost btn-sm btn-icon" style="color:var(--text3);padding:2px 6px;margin-left:auto"
            onclick="removeDeckCollaborator('${deck.id}',${c.id},'${safeEmail}')">✕</button>
        </div>`;
      }).join('');
    }
  } catch (e) {
    listEl.innerHTML = `<div class="collab-list-msg collab-list-msg--error">${e.message}</div>`;
  }
}

async function addDeckCollaborator() {
  const input = document.getElementById('collabEmailInput');
  const permSelect = document.getElementById('collabPermSelect');
  const errorEl = document.getElementById('collabError');
  const email = (input?.value || '').trim();
  if (!email) return;
  const deck = getActiveDeck();
  if (!deck) return;
  if (errorEl) errorEl.textContent = '';
  const permission = permSelect?.value === 'view' ? 'view' : 'edit';
  try {
    const result = await apiPostJson(`/decks/${deck.id}/collaborators`, { email, permission });
    if (input) input.value = '';
    showNotif(`Added ${result.collaborator.email} (${result.collaborator.permission})`);
    renderCollaboratorsPanel(deck);
  } catch (e) {
    if (errorEl) errorEl.textContent = e.message || 'Could not add collaborator';
  }
}

async function setCollaboratorPermission(deckId, userId, permission) {
  try {
    await apiPatchJson(`/decks/${deckId}/collaborators/${userId}`, { permission });
    const deck = getActiveDeck();
    if (deck) renderCollaboratorsPanel(deck);
  } catch (e) {
    showNotif(e.message || 'Could not update permission', true);
  }
}

async function removeDeckCollaborator(deckId, userId, email) {
  try {
    await apiDelete(`/decks/${deckId}/collaborators/${userId}`);
    showNotif(`Removed ${email}`);
    const deck = getActiveDeck();
    if (deck) renderCollaboratorsPanel(deck);
  } catch (e) {
    showNotif(e.message || 'Could not remove collaborator', true);
  }
}

let _deckListCollapsed = false;

function toggleDeckListCollapse() {
  _deckListCollapsed = !_deckListCollapsed;
  const wrap = document.getElementById('deckListPanel');
  const btn  = document.getElementById('deckListCollapseBtn');
  const gbWrap = document.getElementById('deckGroupByWrap');
  if (wrap) wrap.style.display = _deckListCollapsed ? 'none' : '';
  if (btn)  btn.classList.toggle('is-rotated', _deckListCollapsed);
  if (gbWrap) gbWrap.style.visibility = _deckListCollapsed ? 'hidden' : '';
}

function setDeckListView(view, btn) {
  if (view !== 'list' && view !== 'grid' && view !== 'architecture') view = 'grid';
  deckListView = view;
  try { localStorage.setItem('mtg_deck_list_view', view); } catch (_) {}
  _syncDeckListViewChrome();
  if (btn) btn.classList.add('active');
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function _syncDeckListViewChrome() {
  _archForceMobileDefaults();
  document.querySelectorAll('#deckListViewList, #deckListViewGrid, #deckListViewArchitecture').forEach(b => b.classList.remove('active'));
  const id = deckListView === 'list' ? 'deckListViewList'
    : (deckListView === 'architecture' ? 'deckListViewArchitecture' : 'deckListViewGrid');
  const active = document.getElementById(id);
  if (active) active.classList.add('active');
  const isArch = deckListView === 'architecture';
  const orientToggle = document.getElementById('deckStackOrientToggle');
  if (orientToggle) orientToggle.style.display = deckListView === 'grid' ? '' : 'none';
  const archLayoutToggle = document.getElementById('deckArchLayoutToggle');
  if (archLayoutToggle) archLayoutToggle.style.display = isArch ? '' : 'none';
  const archCardToggle = document.getElementById('deckArchCardToggle');
  if (archCardToggle) archCardToggle.style.display = isArch ? '' : 'none';
  const sizeWrap = document.getElementById('deckCardSizeWrap');
  if (sizeWrap) sizeWrap.style.display = (deckListView === 'grid' || (isArch && archCardMode === 'visual')) ? 'flex' : 'none';
  const resetBtn = document.getElementById('deckStackLayoutResetBtn');
  if (resetBtn) resetBtn.style.display = 'none';
  const panel = document.getElementById('deckListPanel') || document.querySelector('#tab-decks .panel');
  if (panel) {
    panel.classList.toggle('is-arch-view', isArch);
    panel.classList.toggle('is-arch-visual', isArch && archCardMode === 'visual');
    panel.classList.toggle('is-arch-layout-vertical', isArch && archPanelLayout === 'vertical');
  }
  document.querySelectorAll('#deckArchLayoutH, #deckArchLayoutV').forEach(b => b.classList.remove('active'));
  const archLayoutBtn = document.getElementById(archPanelLayout === 'vertical' ? 'deckArchLayoutV' : 'deckArchLayoutH');
  if (archLayoutBtn) archLayoutBtn.classList.add('active');
  document.querySelectorAll('#deckArchCardText, #deckArchCardVisual').forEach(b => b.classList.remove('active'));
  const archCardBtn = document.getElementById(archCardMode === 'visual' ? 'deckArchCardVisual' : 'deckArchCardText');
  if (archCardBtn) archCardBtn.classList.add('active');
  _syncArchStackedSizeSlider();
}

function _architectureFindCard(deck, key) {
  return (deck?.cards || []).find(c => architectureCardKey(c) === key) || null;
}

function _architectureWritePrimaryRole(deck, card, category, subsection) {
  const role = typeof mappedRoleForPlacement === 'function'
    ? mappedRoleForPlacement(category, subsection, card, deck)
    : null;
  if (!role) return;
  const tags = card.customTags ? card.customTags.slice() : [];
  if (!_customTagsHas(tags, role)) {
    card.customTags = _dedupeCustomTags(tags.concat([role]));
  }
  _setCardCustomTagTier(card, role, 'primary');
}

function _commitArchitectureOverrides(deck, next) {
  deck.architectureOverrides = next;
  if (!activeDeckIsShared) saveActiveDeck(deck);
  renderDeckList(deck);
}

function _archManabaseNeedsLand(subsection) {
  return subsection === 'basics' || subsection === 'nonbasics';
}

function architectureSetPrimary(key, category, subsection) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const card = _architectureFindCard(deck, key);
  if (!card) return;
  if (category === 'manabase' && _archManabaseNeedsLand(subsection) && !_isLandDeckCard(card)) {
    if (typeof showNotif === 'function') showNotif('Basics and Nonbasics are lands only.');
    return;
  }
  const prevPrimary = typeof _badgeTagForCard === 'function' ? _badgeTagForCard(card) : null;
  const next = setArchitecturePrimary(deck.architectureOverrides, key, category, subsection);
  const rec = next.byKey[key];
  if (rec) {
    rec.writtenRole = typeof mappedRoleForPlacement === 'function'
      ? mappedRoleForPlacement(category, subsection, card, deck)
      : null;
    rec.prevPrimaryTag = prevPrimary;
  }
  _architectureWritePrimaryRole(deck, card, category, subsection);
  _commitArchitectureOverrides(deck, next);
}

/**
 * Drag a card from one Architecture pile to another: leave the source pile only,
 * set the destination as primary. Other memberships stay. Drop on Unassigned
 * uses architectureUnassignCard instead.
 */
function architectureMoveCard(key, fromCat, fromSub, toCat, toSub) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!key || !toCat) return;
  if (fromCat && fromSub != null && fromCat === toCat && String(fromSub) === String(toSub || '')) return;
  const card = _architectureFindCard(deck, key);
  if (!card) return;
  if (toCat === 'manabase' && _archManabaseNeedsLand(toSub) && !_isLandDeckCard(card)) {
    if (typeof showNotif === 'function') showNotif('Basics and Nonbasics are lands only.');
    return;
  }
  if (typeof moveArchitectureMembership !== 'function') return;
  const prevPrimary = typeof _badgeTagForCard === 'function' ? _badgeTagForCard(card) : null;
  const next = moveArchitectureMembership(
    deck.architectureOverrides,
    key,
    fromCat || null,
    fromSub != null ? fromSub : null,
    toCat,
    toSub || '',
  );
  const rec = next.byKey[key];
  if (rec) {
    rec.writtenRole = typeof mappedRoleForPlacement === 'function'
      ? mappedRoleForPlacement(toCat, toSub, card, deck)
      : null;
    rec.prevPrimaryTag = prevPrimary;
  }
  _architectureWritePrimaryRole(deck, card, toCat, toSub);
  _commitArchitectureOverrides(deck, next);
}

function architectureAddExtra(key, category, subsection) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const card = _architectureFindCard(deck, key);
  if (category === 'manabase' && _archManabaseNeedsLand(subsection) && card && !_isLandDeckCard(card)) {
    if (typeof showNotif === 'function') showNotif('Basics and Nonbasics are lands only.');
    return;
  }
  _commitArchitectureOverrides(deck, addArchitectureExtra(deck.architectureOverrides, key, category, subsection));
}

function architectureRemoveMembership(key, category, subsection) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  _commitArchitectureOverrides(deck, removeArchitectureMembership(deck.architectureOverrides, key, category, subsection));
}

function architectureResetCard(key) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const card = _architectureFindCard(deck, key);
  const prev = normalizeArchitectureOverrides(deck.architectureOverrides).byKey[key];
  if (card && prev) {
    if (prev.writtenRole) _removeCardCustomTagTier(card, prev.writtenRole);
    if (prev.prevPrimaryTag) _setCardCustomTagTier(card, prev.prevPrimaryTag, 'primary');
  }
  _commitArchitectureOverrides(deck, resetArchitectureCard(deck.architectureOverrides, key));
}

function architectureUnassignCard(key) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  _commitArchitectureOverrides(deck, unassignArchitectureCard(deck.architectureOverrides, key));
}

/**
 * Hide an Architecture subsection from the view. Persists on architectureOverrides.hiddenSubs.
 * When Plan is enabled, optionally disables a matching planSubTags entry.
 */
function architectureRemoveSubsection(category, subsectionId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!category || !subsectionId) return;
  if (typeof hideArchitectureSubsection !== 'function') return;

  const next = hideArchitectureSubsection(deck.architectureOverrides, category, subsectionId);

  const id = String(subsectionId);
  if (id.startsWith('subtag:') && deck.plan
      && typeof isPlanFeatureEnabled === 'function' && isPlanFeatureEnabled()) {
    const subtagId = id.slice('subtag:'.length);
    if (subtagId) {
      deck.plan = typeof normalizeDeckPlan === 'function'
        ? normalizeDeckPlan(deck.plan)
        : (deck.plan || {});
      deck.plan.planSubTags = deck.plan.planSubTags && typeof deck.plan.planSubTags === 'object'
        ? deck.plan.planSubTags
        : {};
      const prev = deck.plan.planSubTags[subtagId] || { enabled: true, target: 1 };
      deck.plan.planSubTags[subtagId] = { ...prev, enabled: false };
    }
  }

  _commitArchitectureOverrides(deck, next);
  if (typeof showNotif === 'function') showNotif('Subsection removed');
}

/**
 * Show / pin an Architecture subsection. Restores hidden piles.
 * When Plan is enabled, re-enables matching planSubTags.
 */
function architectureAddSubsection(category, subsectionId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!category || !subsectionId) return;
  if (typeof showArchitectureSubsection !== 'function') return;

  const next = showArchitectureSubsection(deck.architectureOverrides, category, subsectionId);
  const id = String(subsectionId);
  if (id.startsWith('subtag:') && deck.plan
      && typeof isPlanFeatureEnabled === 'function' && isPlanFeatureEnabled()) {
    const subtagId = id.slice('subtag:'.length);
    if (subtagId) {
      deck.plan = typeof normalizeDeckPlan === 'function'
        ? normalizeDeckPlan(deck.plan)
        : (deck.plan || {});
      deck.plan.planSubTags = deck.plan.planSubTags && typeof deck.plan.planSubTags === 'object'
        ? deck.plan.planSubTags
        : {};
      const prev = deck.plan.planSubTags[subtagId] || { enabled: true, target: 1 };
      const target = Number.isFinite(Number(prev.target)) ? Math.max(1, Number(prev.target)) : 1;
      deck.plan.planSubTags[subtagId] = { ...prev, enabled: true, target };
    }
  }

  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') showNotif('Subsection added');
}

function _archIdentityLabel(id) {
  if (!id) return '';
  if (typeof strategyLabel === 'function' && String(id).startsWith('strategy.')) {
    return strategyLabel(id);
  }
  if (String(id).startsWith('tribal:')) {
    const type = String(id).slice('tribal:'.length);
    if (type) return type.charAt(0).toUpperCase() + type.slice(1) + ' typal';
  }
  return String(id);
}

function _patchArchitectureIdentity(deck, patch) {
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : Object.assign({ byKey: {}, hiddenSubs: [], pinnedSubs: [] }, deck.architectureOverrides || {});
  if ('primaryStrategyId' in patch) ov.primaryStrategyId = patch.primaryStrategyId || null;
  if ('secondaryStrategyId' in patch) ov.secondaryStrategyId = patch.secondaryStrategyId || null;
  if ('winConditionId' in patch) ov.winConditionId = patch.winConditionId || null;
  if (ov.secondaryStrategyId && ov.secondaryStrategyId === ov.primaryStrategyId) {
    ov.secondaryStrategyId = null;
  }
  return ov;
}

/** Write Architecture primary strategy onto architectureOverrides. */
function architectureSetStrategy(strategyId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!strategyId) return;
  const next = _patchArchitectureIdentity(deck, { primaryStrategyId: strategyId });
  if (next.secondaryStrategyId === strategyId) next.secondaryStrategyId = null;
  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    showNotif('Primary strategy set to ' + _archIdentityLabel(strategyId));
  }
}

/** Write Architecture secondary strategy. Pass null/'' to clear. */
function architectureSetSecondaryStrategy(strategyId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : (deck.architectureOverrides || {});
  const nextId = strategyId ? String(strategyId) : null;
  if (nextId && nextId === ov.primaryStrategyId) {
    if (typeof showNotif === 'function') showNotif('Secondary cannot match primary strategy.');
    return;
  }
  const next = _patchArchitectureIdentity(deck, { secondaryStrategyId: nextId });
  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    if (!nextId) showNotif('Secondary strategy cleared');
    else showNotif('Secondary strategy set to ' + _archIdentityLabel(nextId));
  }
}

/**
 * Promote a detected (off-identity) theme into the Strategy header row.
 * Fills primary, then secondary, if either slot is empty; once both are
 * taken it's additive — the theme gets its own strategy band alongside
 * them rather than displacing whatever is already there.
 */
function architecturePromoteDetectedTheme(strategyId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!strategyId) return;
  const model = typeof _archModelOrNull === 'function' ? _archModelOrNull(deck, deck.cards) : null;
  const identity = model && model.architectureIdentity;
  if (identity && (identity.primaryStrategyId === strategyId || identity.secondaryStrategyId === strategyId)) {
    return;
  }
  if (!identity || !identity.primaryStrategyId) {
    architectureSetStrategy(strategyId);
    return;
  }
  if (!identity.secondaryStrategyId) {
    architectureSetSecondaryStrategy(strategyId);
    return;
  }
  architectureAddPromotedStrategy(strategyId);
}

/** Add a detected theme as its own additional Strategy band, without touching primary/secondary. */
function architectureAddPromotedStrategy(strategyId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!strategyId) return;
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : (deck.architectureOverrides || {});
  const id = String(strategyId);
  if (id === ov.primaryStrategyId || id === ov.secondaryStrategyId) return;
  const list = Array.isArray(ov.promotedStrategyIds) ? ov.promotedStrategyIds.slice() : [];
  if (list.includes(id)) {
    if (typeof showNotif === 'function') showNotif(_archIdentityLabel(id) + ' is already promoted.');
    return;
  }
  list.push(id);
  ov.promotedStrategyIds = list;
  _commitArchitectureOverrides(deck, ov);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    showNotif('Promoted ' + _archIdentityLabel(id) + ' to a strategy');
  }
}

/** Demote a promoted Strategy band back into detected themes. */
function architectureRemovePromotedStrategy(strategyId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : (deck.architectureOverrides || {});
  const id = strategyId ? String(strategyId) : '';
  const list = Array.isArray(ov.promotedStrategyIds) ? ov.promotedStrategyIds.slice() : [];
  const idx = list.indexOf(id);
  if (idx === -1) {
    if (typeof showNotif === 'function') showNotif('No such promoted strategy');
    return;
  }
  list.splice(idx, 1);
  ov.promotedStrategyIds = list;
  _commitArchitectureOverrides(deck, ov);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    showNotif('Removed strategy ' + _archIdentityLabel(id));
  }
}

/** Clear Architecture primary strategy override (falls back to inferred goals). */
function architectureRemovePrimaryStrategy() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : (deck.architectureOverrides || {});
  if (!ov.primaryStrategyId) {
    if (typeof showNotif === 'function') showNotif('No primary strategy override set');
    return;
  }
  const prev = ov.primaryStrategyId;
  const next = _patchArchitectureIdentity(deck, { primaryStrategyId: null });
  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    showNotif('Removed strategy ' + _archIdentityLabel(prev));
  }
}

/** Clear Architecture secondary strategy override. */
function architectureRemoveSecondaryStrategy() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const ov = typeof normalizeArchitectureOverrides === 'function'
    ? normalizeArchitectureOverrides(deck.architectureOverrides)
    : (deck.architectureOverrides || {});
  if (!ov.secondaryStrategyId) {
    if (typeof showNotif === 'function') showNotif('No secondary strategy override set');
    return;
  }
  const prev = ov.secondaryStrategyId;
  const next = _patchArchitectureIdentity(deck, { secondaryStrategyId: null });
  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    showNotif('Removed secondary strategy ' + _archIdentityLabel(prev));
  }
}

/** Write Architecture win condition onto architectureOverrides. */
function architectureSetPayoffs(winConditionId) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  if (!winConditionId) return;
  const next = _patchArchitectureIdentity(deck, { winConditionId });
  _commitArchitectureOverrides(deck, next);
  if (typeof saveDeckPlanningNow === 'function') {
    saveDeckPlanningNow(deck).catch(() => {});
  }
  if (typeof showNotif === 'function') {
    const label = typeof winconLabel === 'function' ? winconLabel(winConditionId) : winConditionId;
    showNotif('Payoffs set to ' + label);
  }
}

const ARCH_CARD_SEL = '.arch-card-row[data-uid], .arch-card-tile[data-uid]';

/** Hide the tap-revealed ⋯ on every architecture card except `exceptCard`. */
function _closeArchCardActions(exceptCard) {
  document.querySelectorAll('.arch-card--actions-open').forEach(card => {
    if (card !== exceptCard) card.classList.remove('arch-card--actions-open');
  });
}

/**
 * Architecture card tap/click. The ⋯ button is hover-only chrome, so a mouse click
 * on the card goes straight to the inspector. Touch has no hover: the first tap
 * reveals ⋯ and the next tap on the same card opens the inspector.
 */
function _archCardGesture(kind, { onMenuBtn, hasMenu, actionsOpen } = {}) {
  if (onMenuBtn) return 'menu';
  if (kind === 'touch' && hasMenu && !actionsOpen) return 'reveal-actions';
  return 'detail';
}

function _closeArchitectureMenu() {
  const el = document.getElementById('archPlacementMenu');
  if (el) el.remove();
  document.querySelectorAll('.arch-card--menu-open').forEach(card => card.classList.remove('arch-card--menu-open'));
  document.querySelectorAll('.arch-sub--menu-open').forEach(sub => sub.classList.remove('arch-sub--menu-open'));
  document.querySelectorAll('.arch-panel--menu-open').forEach(p => p.classList.remove('arch-panel--menu-open'));
  _closeArchCardActions();
  document.removeEventListener('click', _closeArchitectureMenuOnOutside, true);
}

function _closeArchitectureMenuOnOutside(e) {
  const el = document.getElementById('archPlacementMenu');
  if (!el) return;
  if (el.contains(e.target) || e.target.closest('[data-arch-menu], [data-arch-sub-menu], [data-arch-panel-menu]')) return;
  _closeArchitectureMenu();
}

function _archMenuPosition(menu, anchor) {
  const rect = anchor.getBoundingClientRect();
  const top = Math.min(rect.bottom + 6, window.innerHeight - 24);
  let left = rect.right - Math.min(300, window.innerWidth - 16);
  if (left < 8) left = 8;
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
}

function _openArchitectureSubsectionMenu(category, subsectionId, anchor) {
  _closeArchitectureMenu();
  if (!category || !subsectionId || !anchor) return;
  anchor.closest?.('.arch-sub, .arch-strategy-band--flat')?.classList.add('arch-sub--menu-open');
  const menu = document.createElement('div');
  menu.id = 'archPlacementMenu';
  menu.className = 'arch-menu';
  menu.innerHTML = `<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove-sub">Remove subsection</button>`;
  menu.addEventListener('click', ev => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    ev.stopPropagation();
    if (btn.dataset.act === 'remove-sub') architectureRemoveSubsection(category, subsectionId);
    _closeArchitectureMenu();
  });
  document.body.appendChild(menu);
  _archMenuPosition(menu, anchor);
  setTimeout(() => document.addEventListener('click', _closeArchitectureMenuOnOutside, true), 0);
}

// Inline SVG icons for the architecture menus (ui-ruleset §9.6: no glyph icons).
const _ARCH_ICON_BACK = '<svg class="arch-menu-item-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4L6 8l4 4"/></svg>';
const _ARCH_ICON_CHEVRON_R = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';

function _archVisibleSubsForPanel(category, model) {
  if (category === 'foundation') {
    const hidden = new Set(((model && model.hiddenSubs) || []).filter(m => m.category === 'foundation').map(m => m.subsection));
    return (FOUNDATION_FNS || [])
      .filter(fn => !hidden.has(fn.id))
      .map(fn => ({ id: fn.id, label: fn.label }));
  }
  if (category === 'manabase') {
    const hidden = new Set(((model && model.hiddenSubs) || []).filter(m => m.category === 'manabase').map(m => m.subsection));
    return (MANABASE_SUBS || [])
      .filter(sub => !hidden.has(sub.id))
      .map(sub => ({ id: sub.id, label: sub.label }));
  }
  if (category === 'strategy') {
    return (model.strategySubs || []).map(s => ({ id: s.id, label: s.label }));
  }
  if (category === 'payoffs') {
    return (model.payoffSubs || []).map(s => ({ id: s.id, label: s.label }));
  }
  return [];
}

function _archSectionMenuEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _openArchitectureSectionMenu(category, anchor, model) {
  _closeArchitectureMenu();
  if (!category || !anchor) return;
  anchor.closest?.('.arch-panel')?.classList.add('arch-panel--menu-open');
  const menu = document.createElement('div');
  menu.id = 'archPlacementMenu';
  menu.className = 'arch-menu arch-menu--section';
  menu.dataset.archSectionCat = category;

  const render = (view, filterText) => {
    const q = String(filterText || '').trim().toLowerCase();
    const match = (label, extra) => {
      if (!q) return true;
      const blob = (label + ' ' + (extra || '')).toLowerCase();
      return blob.includes(q);
    };

    if (view === 'root') {
      const items = [];
      if (category === 'strategy') {
        items.push(`<button type="button" class="arch-menu-item" data-nav="set-strategy">Set primary strategy</button>`);
        items.push(`<button type="button" class="arch-menu-item" data-nav="set-secondary">Set secondary strategy</button>`);
        items.push(`<button type="button" class="arch-menu-item" data-nav="set-sub">Add subsection</button>`);
        items.push(`<button type="button" class="arch-menu-item arch-menu-item--danger" data-nav="remove-strategy">Remove strategy</button>`);
      } else {
        if (category === 'payoffs') {
          items.push(`<button type="button" class="arch-menu-item" data-nav="set-payoffs">Set payoffs</button>`);
        }
        items.push(`<button type="button" class="arch-menu-item" data-nav="set-sub">Set subsection</button>`);
        items.push(`<button type="button" class="arch-menu-item arch-menu-item--danger" data-nav="remove-sub">Remove subsection</button>`);
      }
      menu.innerHTML = items.join('');
      return;
    }

    if (view === 'set-strategy') {
      const cur = (model && model.architectureIdentity && model.architectureIdentity.primaryStrategyId)
        || (model && model.architectureOverrides && model.architectureOverrides.primaryStrategyId)
        || null;
      const shortSet = typeof PLAN_STRATEGY_SHORTLIST_SET !== 'undefined'
        ? PLAN_STRATEGY_SHORTLIST_SET
        : (typeof PLAN_STRATEGY_SHORTLIST_IDS !== 'undefined'
          ? new Set(PLAN_STRATEGY_SHORTLIST_IDS)
          : null);
      const all = (typeof PLAN_STRATEGIES !== 'undefined' ? PLAN_STRATEGIES : []);
      const rows = all
        .filter(s => match(s.label, s.id))
        .filter(s => q || !shortSet || shortSet.has(s.id) || s.id === cur)
        .sort((a, b) => {
          if (!shortSet || q) return a.label.localeCompare(b.label);
          const as = shortSet.has(a.id) ? 0 : 1;
          const bs = shortSet.has(b.id) ? 0 : 1;
          return as - bs || a.label.localeCompare(b.label);
        })
        .map(s => {
          const on = s.id === cur ? ' arch-menu-item--active' : '';
          return `<button type="button" class="arch-menu-item${on}" data-act="set-strategy" data-id="${_archSectionMenuEsc(s.id)}">${_archSectionMenuEsc(s.label)}</button>`;
        }).join('');
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">Set primary strategy</div>
        <div class="arch-menu-scroll">${rows || '<div class="arch-menu-item arch-menu-item--quiet">No strategies</div>'}</div>`;
      return;
    }

    if (view === 'set-secondary') {
      const cur = (model && model.architectureOverrides && model.architectureOverrides.secondaryStrategyId)
        || (model && model.architectureIdentity && model.architectureIdentity.secondaryStrategyId)
        || null;
      const primary = (model && model.architectureOverrides && model.architectureOverrides.primaryStrategyId)
        || (model && model.architectureIdentity && model.architectureIdentity.primaryStrategyId)
        || null;
      const noneOn = !cur ? ' arch-menu-item--active' : '';
      const noneBtn = `<button type="button" class="arch-menu-item${noneOn}" data-act="set-secondary" data-id="">None</button>`;
      const shortSet = typeof PLAN_STRATEGY_SHORTLIST_SET !== 'undefined'
        ? PLAN_STRATEGY_SHORTLIST_SET
        : (typeof PLAN_STRATEGY_SHORTLIST_IDS !== 'undefined'
          ? new Set(PLAN_STRATEGY_SHORTLIST_IDS)
          : null);
      const all = (typeof PLAN_STRATEGIES !== 'undefined' ? PLAN_STRATEGIES : []);
      const rows = all
        .filter(s => s.id !== primary && match(s.label, s.id))
        .filter(s => q || !shortSet || shortSet.has(s.id) || s.id === cur)
        .sort((a, b) => {
          if (!shortSet || q) return a.label.localeCompare(b.label);
          const as = shortSet.has(a.id) ? 0 : 1;
          const bs = shortSet.has(b.id) ? 0 : 1;
          return as - bs || a.label.localeCompare(b.label);
        })
        .map(s => {
          const on = s.id === cur ? ' arch-menu-item--active' : '';
          return `<button type="button" class="arch-menu-item${on}" data-act="set-secondary" data-id="${_archSectionMenuEsc(s.id)}">${_archSectionMenuEsc(s.label)}</button>`;
        }).join('');
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">Set secondary strategy</div>
        <div class="arch-menu-scroll">${noneBtn}${rows || '<div class="arch-menu-item arch-menu-item--quiet">No strategies</div>'}</div>`;
      return;
    }

    if (view === 'remove-strategy') {
      const primary = model && model.architectureOverrides && model.architectureOverrides.primaryStrategyId;
      const secondary = model && model.architectureOverrides && model.architectureOverrides.secondaryStrategyId;
      const promoted = (model && model.architectureOverrides && model.architectureOverrides.promotedStrategyIds) || [];
      const rows = [];
      if (primary) {
        const label = _archIdentityLabel(primary);
        rows.push(`<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove-primary-strategy">Primary · ${_archSectionMenuEsc(label)}</button>`);
      }
      if (secondary) {
        const label = _archIdentityLabel(secondary);
        rows.push(`<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove-secondary-strategy">Secondary · ${_archSectionMenuEsc(label)}</button>`);
      }
      for (const id of promoted) {
        const label = _archIdentityLabel(id);
        rows.push(`<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove-promoted-strategy" data-id="${_archSectionMenuEsc(id)}">Promoted · ${_archSectionMenuEsc(label)}</button>`);
      }
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">Remove strategy</div>
        <div class="arch-menu-scroll">${rows.join('') || '<div class="arch-menu-item arch-menu-item--quiet">No strategies set</div>'}</div>`;
      return;
    }

    if (view === 'set-payoffs') {
      const cur = (model && model.architectureOverrides && model.architectureOverrides.winConditionId)
        || (model && model.architectureIdentity && model.architectureIdentity.winConditionId)
        || (model && model.plan && model.plan.winConditionId)
        || null;
      const rows = (typeof PLAN_WINCONS !== 'undefined' ? PLAN_WINCONS : [])
        .filter(w => match(w.label, w.id))
        .map(w => {
          const on = w.id === cur ? ' arch-menu-item--active' : '';
          return `<button type="button" class="arch-menu-item${on}" data-act="set-payoffs" data-id="${_archSectionMenuEsc(w.id)}">${_archSectionMenuEsc(w.label)}</button>`;
        }).join('');
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">Set payoffs</div>
        <div class="arch-menu-scroll">${rows || '<div class="arch-menu-item arch-menu-item--quiet">No options</div>'}</div>`;
      return;
    }

    if (view === 'remove-sub') {
      const visible = _archVisibleSubsForPanel(category, model).filter(s => match(s.label, s.id));
      const rows = visible.map(s =>
        `<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove-sub" data-id="${_archSectionMenuEsc(s.id)}">${_archSectionMenuEsc(s.label)}</button>`
      ).join('');
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">Remove subsection</div>
        <div class="arch-menu-scroll">${rows || '<div class="arch-menu-item arch-menu-item--quiet">No subsections</div>'}</div>`;
      return;
    }

    if (view === 'set-sub') {
      const catalog = typeof architectureSubsectionCatalog === 'function'
        ? architectureSubsectionCatalog(category, model && model.plan)
        : [];
      const inferred = typeof architectureInferredSubsectionOptions === 'function'
        ? architectureInferredSubsectionOptions(category, model, model && model.hiddenSubs
          ? { hiddenSubs: model.hiddenSubs, pinnedSubs: model.pinnedSubs || [] }
          : (getActiveDeck() && getActiveDeck().architectureOverrides))
        : [];
      const present = new Set(_archVisibleSubsForPanel(category, model).map(s => s.id));
      const inferredIds = new Set(inferred.map(i => i.id));
      const inferredRows = inferred
        .filter(i => !present.has(i.id) && match(i.label, (i.group || '') + ' ' + i.id))
        .map(i => {
          const hint = i.reason === 'hidden' ? 'Restore' : 'Suggested';
          const group = i.group ? ` · ${_archSectionMenuEsc(i.group)}` : '';
          return `<button type="button" class="arch-menu-item" data-act="add-sub" data-id="${_archSectionMenuEsc(i.id)}"><span class="arch-menu-item-label">${_archSectionMenuEsc(i.label)}${group}</span><span class="arch-menu-item-hint">${hint}</span></button>`;
        }).join('');
      const rest = catalog
        .filter(c => !present.has(c.id) && !inferredIds.has(c.id) && match(c.label, (c.group || '') + ' ' + c.id))
        .map(c => {
          const group = c.group ? ` · ${_archSectionMenuEsc(c.group)}` : '';
          return `<button type="button" class="arch-menu-item" data-act="add-sub" data-id="${_archSectionMenuEsc(c.id)}"><span class="arch-menu-item-label">${_archSectionMenuEsc(c.label)}${group}</span></button>`;
        }).join('');
      const subTitle = category === 'strategy' ? 'Add subsection' : 'Set subsection';
      menu.innerHTML = `
        <button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="root">${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>
        <div class="arch-menu-title">${subTitle}</div>
        <input type="search" class="arch-menu-search" placeholder="Search subsections…" value="${_archSectionMenuEsc(filterText || '')}" autocomplete="off">
        <div class="arch-menu-scroll">
          ${inferredRows ? `<div class="arch-menu-subtitle">Suggested</div>${inferredRows}` : ''}
          ${rest ? `<div class="arch-menu-subtitle">All options</div>${rest}` : ''}
          ${!inferredRows && !rest ? '<div class="arch-menu-item arch-menu-item--quiet">Nothing to add</div>' : ''}
        </div>`;
      const search = menu.querySelector('.arch-menu-search');
      if (search) {
        search.focus();
        search.setSelectionRange((filterText || '').length, (filterText || '').length);
        search.addEventListener('input', () => render('set-sub', search.value));
        search.addEventListener('click', ev => ev.stopPropagation());
        search.addEventListener('keydown', ev => ev.stopPropagation());
      }
    }
  };

  menu.addEventListener('click', ev => {
    const nav = ev.target.closest('[data-nav]');
    if (nav) {
      ev.stopPropagation();
      render(nav.dataset.nav, '');
      return;
    }
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    ev.stopPropagation();
    const act = btn.dataset.act;
    const id = btn.dataset.id;
    if (act === 'set-strategy') architectureSetStrategy(id);
    else if (act === 'set-secondary') architectureSetSecondaryStrategy(id || null);
    else if (act === 'remove-primary-strategy') architectureRemovePrimaryStrategy();
    else if (act === 'remove-secondary-strategy') architectureRemoveSecondaryStrategy();
    else if (act === 'remove-promoted-strategy') architectureRemovePromotedStrategy(id);
    else if (act === 'set-payoffs') architectureSetPayoffs(id);
    else if (act === 'add-sub') architectureAddSubsection(category, id);
    else if (act === 'remove-sub') architectureRemoveSubsection(category, id);
    _closeArchitectureMenu();
  });

  document.body.appendChild(menu);
  render('root');
  _archMenuPosition(menu, anchor);
  setTimeout(() => document.addEventListener('click', _closeArchitectureMenuOnOutside, true), 0);
}

function _archCategoryLabel(cat) {
  const meta = (typeof CATEGORY_META !== 'undefined' && CATEGORY_META[cat]) || null;
  return (meta && meta.label) || cat;
}

function _archSubLabel(cat, id, model) {
  if (cat === 'foundation') {
    const fn = (FOUNDATION_FNS || []).find(f => f.id === id);
    return fn ? fn.label : id;
  }
  if (cat === 'manabase') {
    const sub = (MANABASE_SUBS || []).find(s => s.id === id);
    return sub ? sub.label : id;
  }
  if (cat === 'strategy') {
    const sub = ((model && model.strategySubs) || []).find(s => s.id === id);
    return sub ? sub.label : id;
  }
  if (cat === 'payoffs') {
    const sub = ((model && model.payoffSubs) || []).find(s => s.id === id);
    return sub ? sub.label : id;
  }
  return id;
}

function _archCardCurrentMemberships(row, model) {
  const current = [];
  (row.foundationFns || []).forEach(id => {
    current.push({ cat: 'foundation', sub: id, label: _archCategoryLabel('foundation') + ' · ' + _archSubLabel('foundation', id, model) });
  });
  (row.strategySubs || []).forEach(id => {
    current.push({ cat: 'strategy', sub: id, label: _archCategoryLabel('strategy') + ' · ' + _archSubLabel('strategy', id, model) });
  });
  (row.payoffSubs || []).forEach(id => {
    current.push({ cat: 'payoffs', sub: id, label: _archCategoryLabel('payoffs') + ' · ' + _archSubLabel('payoffs', id, model) });
  });
  (row.manabaseSubs || []).forEach(id => {
    current.push({ cat: 'manabase', sub: id, label: _archCategoryLabel('manabase') + ' · ' + _archSubLabel('manabase', id, model) });
  });
  return current;
}

/**
 * Card ⋯ menu: file-explorer-style Move to / Also place in drill-down
 * (section → strategy band when needed → subsection).
 */
function _openArchitectureMenu(key, anchor, model) {
  _closeArchitectureMenu();
  const row = (model?.rows || []).find(r => r.key === key);
  if (!row) return;
  anchor?.closest?.('.arch-card-row, .arch-card-tile')?.classList.add('arch-card--menu-open');

  const cats = (typeof ARCH_CATEGORIES !== 'undefined' && ARCH_CATEGORIES.length)
    ? ARCH_CATEGORIES
    : ['foundation', 'strategy', 'payoffs', 'manabase'];
  const current = _archCardCurrentMemberships(row, model);
  const isPrimary = (cat, sub) => !!(row.primary && row.primary.category === cat && row.primary.subsection === sub);
  const hasMembership = (cat, sub) => current.some(c => c.cat === cat && c.sub === sub);
  const strategyBands = () => (typeof architectureStrategyBands === 'function'
    ? architectureStrategyBands(model)
    : null);

  const menu = document.createElement('div');
  menu.id = 'archPlacementMenu';
  menu.className = 'arch-menu arch-menu--section';

  const chevron = '<span class="arch-menu-item-hint" aria-hidden="true">' + _ARCH_ICON_CHEVRON_R + '</span>';
  const quiet = (msg) => `<div class="arch-menu-item arch-menu-item--quiet">${_archSectionMenuEsc(msg)}</div>`;
  const back = (nav, attrs) =>
    `<button type="button" class="arch-menu-item arch-menu-item--quiet" data-nav="${_archSectionMenuEsc(nav)}"${attrs || ''}>${_ARCH_ICON_BACK}<span class="arch-menu-item-label">Back</span></button>`;

  const leafButtons = (mode, cat, subs) => {
    const act = mode === 'move' ? 'primary' : 'extra';
    return (subs || []).map(s => {
      const on = (mode === 'move' ? isPrimary(cat, s.id) : hasMembership(cat, s.id))
        ? ' arch-menu-item--active'
        : '';
      return `<button type="button" class="arch-menu-item${on}" data-act="${act}" data-cat="${_archSectionMenuEsc(cat)}" data-sub="${_archSectionMenuEsc(s.id)}">${_archSectionMenuEsc(s.label)}</button>`;
    }).join('');
  };

  const render = (view, ctx) => {
    const mode = (ctx && ctx.mode) === 'extra' ? 'extra' : 'move';
    const modeTitle = mode === 'move' ? 'Move to' : 'Also place in';
    const modeAttr = ` data-mode="${mode}"`;

    if (view === 'root') {
      const rem = current.length
        ? `<button type="button" class="arch-menu-item" data-nav="remove"><span class="arch-menu-item-label">Remove from…</span>${chevron}</button>`
        : '';
      menu.innerHTML = `<div class="arch-menu-title">${escapeHtml(row.name)}</div>
        <button type="button" class="arch-menu-item" data-nav="cats" data-mode="move"><span class="arch-menu-item-label">Move to</span>${chevron}</button>
        <button type="button" class="arch-menu-item" data-nav="cats" data-mode="extra"><span class="arch-menu-item-label">Also place in</span>${chevron}</button>
        ${rem}
        <button type="button" class="arch-menu-item" data-act="reset">Reset to inferred</button>
        <button type="button" class="arch-menu-item arch-menu-item--danger" data-act="unassign">Send to Unassigned</button>`;
      return;
    }

    if (view === 'cats') {
      const rows = cats.map(cat => {
        const next = cat === 'strategy' ? 'strat' : 'subs';
        return `<button type="button" class="arch-menu-item" data-nav="${next}" data-mode="${mode}" data-cat="${_archSectionMenuEsc(cat)}"><span class="arch-menu-item-label">${_archSectionMenuEsc(_archCategoryLabel(cat))}</span>${chevron}</button>`;
      }).join('');
      menu.innerHTML = `${back('root')}
        <div class="arch-menu-title">${_archSectionMenuEsc(modeTitle)}</div>
        <div class="arch-menu-scroll">${rows}</div>`;
      return;
    }

    if (view === 'strat') {
      const bands = strategyBands();
      if (!bands || !bands.length) {
        render('subs', { mode, cat: 'strategy' });
        return;
      }
      const rows = bands.map((b, i) =>
        `<button type="button" class="arch-menu-item" data-nav="strat-subs" data-mode="${mode}" data-band="${i}"><span class="arch-menu-item-label">${_archSectionMenuEsc(b.label)}</span>${chevron}</button>`
      ).join('');
      menu.innerHTML = `${back('cats', modeAttr)}
        <div class="arch-menu-title">${_archSectionMenuEsc(_archCategoryLabel('strategy'))}</div>
        <div class="arch-menu-scroll">${rows}</div>`;
      return;
    }

    if (view === 'strat-subs') {
      const bands = strategyBands() || [];
      const bandIdx = Number(ctx && ctx.band);
      const band = bands[bandIdx] || { label: _archCategoryLabel('strategy'), subs: [] };
      const rows = leafButtons(mode, 'strategy', band.subs);
      menu.innerHTML = `${back('strat', modeAttr)}
        <div class="arch-menu-title">${_archSectionMenuEsc(band.label)}</div>
        <div class="arch-menu-scroll">${rows || quiet('None yet')}</div>`;
      return;
    }

    if (view === 'subs') {
      const cat = (ctx && ctx.cat) || 'foundation';
      const rows = leafButtons(mode, cat, _archVisibleSubsForPanel(cat, model));
      menu.innerHTML = `${back('cats', modeAttr)}
        <div class="arch-menu-title">${_archSectionMenuEsc(_archCategoryLabel(cat))}</div>
        <div class="arch-menu-scroll">${rows || quiet('No subsections')}</div>`;
      return;
    }

    if (view === 'remove') {
      const rows = current.map(o =>
        `<button type="button" class="arch-menu-item arch-menu-item--danger" data-act="remove" data-cat="${_archSectionMenuEsc(o.cat)}" data-sub="${_archSectionMenuEsc(o.sub)}">${escapeHtml(o.label)}</button>`
      ).join('');
      menu.innerHTML = `${back('root')}
        <div class="arch-menu-title">Remove from</div>
        <div class="arch-menu-scroll">${rows || quiet('No memberships')}</div>`;
    }
  };

  menu.addEventListener('click', ev => {
    const nav = ev.target.closest('[data-nav]');
    if (nav && menu.contains(nav)) {
      ev.stopPropagation();
      const view = nav.dataset.nav;
      render(view, {
        mode: nav.dataset.mode,
        cat: nav.dataset.cat,
        band: nav.dataset.band,
      });
      return;
    }
    const btn = ev.target.closest('[data-act]');
    if (!btn || !menu.contains(btn)) return;
    ev.stopPropagation();
    const act = btn.dataset.act;
    if (act === 'primary') architectureSetPrimary(key, btn.dataset.cat, btn.dataset.sub);
    else if (act === 'extra') architectureAddExtra(key, btn.dataset.cat, btn.dataset.sub);
    else if (act === 'remove') architectureRemoveMembership(key, btn.dataset.cat, btn.dataset.sub);
    else if (act === 'reset') architectureResetCard(key);
    else if (act === 'unassign') architectureUnassignCard(key);
    _closeArchitectureMenu();
  });

  document.body.appendChild(menu);
  render('root');
  _archMenuPosition(menu, anchor);
  setTimeout(() => document.addEventListener('click', _closeArchitectureMenuOnOutside, true), 0);
}

// ── Architecture card drag (move between piles) ───────────────────────────────

let _archPointerDrag = null;
let _archSuppressClick = false;
let _archHoverLocked = false;
let _archHoverUnlockCleanup = null;
const _ARCH_PTR_OPTS = { capture: true, passive: false };
const _ARCH_DRAG_THRESHOLD = 8;

function _archRemoveDragGhost() {
  const g = document.getElementById('archDragGhost');
  if (g) g.remove();
}

/** True while a pile-drag is in flight, or until the pointer leaves cards after drop. */
function _archHoverChromeLocked() {
  return _archHoverLocked || !!(_archPointerDrag && _archPointerDrag.moved);
}

function _archClearHoverChrome(root) {
  if (typeof _hideCardHoverPreview === 'function') _hideCardHoverPreview();
  _clearDeckTagLinkedHighlight(root);
  _clearDeckStackPeek(root);
  const focused = typeof document !== 'undefined' ? document.activeElement : null;
  if (focused && typeof focused.blur === 'function' && root && root.contains(focused)) {
    focused.blur();
  }
}

function _archCancelHoverUnlock() {
  if (typeof _archHoverUnlockCleanup === 'function') {
    _archHoverUnlockCleanup();
    _archHoverUnlockCleanup = null;
  }
}

/**
 * Pointer capture + a re-render under the cursor re-applies :hover and the
 * same-card gold wash. Keep chrome locked until the pointer is no longer over
 * an architecture card (or leaves the list), instead of unlocking on rAF.
 */
function _archResetStuckHover(root) {
  _archCancelHoverUnlock();
  if (!root) {
    _archHoverLocked = false;
    return;
  }
  _archHoverLocked = true;
  root.classList.add('is-arch-hover-locked');
  _archClearHoverChrome(root);

  const prev = root.style.pointerEvents;
  let listening = false;

  const overArchCard = (clientX, clientY) => {
    const under = document.elementFromPoint(clientX, clientY);
    if (!under) return false;
    const card = under.closest(ARCH_CARD_SEL);
    return !!(card && root.contains(card));
  };

  const unlock = () => {
    _archCancelHoverUnlock();
    root.style.pointerEvents = prev;
    root.classList.remove('is-arch-hover-locked');
    _archHoverLocked = false;
    _archClearHoverChrome(root);
  };

  const onProbe = (e) => {
    if (!listening) return;
    if (e.type === 'pointermove' && e.buttons) return;
    if (overArchCard(e.clientX, e.clientY)) {
      _archClearHoverChrome(root);
      return;
    }
    unlock();
  };

  // Force the browser to drop sticky :hover from the drag gesture, then start
  // listening — probing while pointer-events is none would always "miss" the card.
  root.style.pointerEvents = 'none';
  void root.offsetWidth;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!root.isConnected) {
        unlock();
        return;
      }
      root.style.pointerEvents = prev;
      _archClearHoverChrome(root);
      listening = true;
      window.addEventListener('pointermove', onProbe, true);
      window.addEventListener('pointerdown', onProbe, true);
      _archHoverUnlockCleanup = () => {
        listening = false;
        window.removeEventListener('pointermove', onProbe, true);
        window.removeEventListener('pointerdown', onProbe, true);
      };
    });
  });
}

/** Leaf pile: nested .arch-sub, or a flattened strategy band that carries data-arch-sub without the arch-sub class. */
function _archPileEl(fromEl) {
  if (!fromEl || !fromEl.closest) return null;
  return fromEl.closest('.arch-sub[data-arch-sub], .arch-strategy-band--flat[data-arch-sub]');
}

function _archCardSourcePlacement(cardEl) {
  if (!cardEl) return { fromCat: null, fromSub: null, fromUnassigned: false };
  if (cardEl.closest('.arch-unassigned')) {
    return { fromCat: null, fromSub: null, fromUnassigned: true };
  }
  const sub = _archPileEl(cardEl);
  const panel = cardEl.closest('.arch-panel[data-arch-cat]');
  return {
    fromCat: panel?.dataset?.archCat || null,
    fromSub: sub?.dataset?.archSub || null,
    fromUnassigned: false,
  };
}

/** Resolve a drop under the pointer: leaf subsection or Unassigned (not strategy band wrappers). */
function _archDropTargetFromPoint(clientX, clientY) {
  const under = document.elementFromPoint(clientX, clientY);
  if (!under) return null;
  const un = under.closest('.arch-unassigned');
  if (un) return { kind: 'unassigned', highlight: un, cat: null, sub: null };
  const sub = _archPileEl(under);
  if (!sub) return null;
  const panel = sub.closest('.arch-panel[data-arch-cat]');
  const cat = panel?.dataset?.archCat;
  const subId = sub.dataset.archSub;
  if (!cat || !subId) return null;
  return { kind: 'sub', highlight: sub, cat, sub: subId };
}

function _archSetDropHighlight(st, el) {
  if (!st) return;
  if (st.highlightEl === el) return;
  if (st.highlightEl) st.highlightEl.classList.remove('drag-over');
  st.highlightEl = el || null;
  if (el) el.classList.add('drag-over');
}

function _archPointerDragBind() {
  window.addEventListener('pointermove', _archPointerMove, _ARCH_PTR_OPTS);
  window.addEventListener('pointerup', _archPointerEnd, _ARCH_PTR_OPTS);
  window.addEventListener('pointercancel', _archPointerEnd, _ARCH_PTR_OPTS);
}

function _archPointerDragUnbind() {
  window.removeEventListener('pointermove', _archPointerMove, _ARCH_PTR_OPTS);
  window.removeEventListener('pointerup', _archPointerEnd, _ARCH_PTR_OPTS);
  window.removeEventListener('pointercancel', _archPointerEnd, _ARCH_PTR_OPTS);
}

function _archBeginDragVisual(st, e) {
  st.moved = true;
  _archCancelHoverUnlock();
  _archClearHoverChrome(st.root);
  st.root.classList.add('is-arch-dragging');
  st.card.classList.add('dragging');
  // Capture on the list, not the card — capturing the card glues :hover to it
  // for the rest of the gesture (and after drop, once the node is replaced).
  if (st.root.setPointerCapture) {
    try { st.root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  const img = st.card.querySelector('.stack-main, img');
  const ghost = document.createElement('div');
  ghost.id = 'archDragGhost';
  ghost.style.cssText = 'position:fixed;pointer-events:none;z-index:9900;opacity:0.92;';
  if (img && img.tagName === 'IMG') {
    const clone = img.cloneNode(true);
    clone.removeAttribute('loading');
    clone.style.maxWidth = '120px';
    clone.style.width = '120px';
    clone.style.height = 'auto';
    clone.style.display = 'block';
    ghost.appendChild(clone);
  } else {
    ghost.className = 'arch-drag-ghost-label';
    ghost.textContent = st.card.querySelector('.deck-card-name, .stack-name')?.textContent?.trim()
      || st.key;
  }
  document.body.appendChild(ghost);
  st.ghost = ghost;
  const r = st.card.getBoundingClientRect();
  st.ghostOx = e.clientX - r.left;
  st.ghostOy = e.clientY - r.top;
}

function _archCardPointerDown(e, root) {
  if (_deckIsPhone()) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) return;
  if (e.button !== 0) return;
  if (e.target?.closest?.('button, a, input, textarea, summary')) return;
  const card = e.target?.closest?.(ARCH_CARD_SEL);
  if (!card || !root?.contains(card)) return;
  const key = card.getAttribute('data-arch-key') || '';
  if (!key) return;
  const src = _archCardSourcePlacement(card);
  _archPointerDrag = {
    card,
    key,
    root,
    fromCat: src.fromCat,
    fromSub: src.fromSub,
    fromUnassigned: src.fromUnassigned,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    pointerId: e.pointerId,
    highlightEl: null,
    ghost: null,
    ghostOx: 0,
    ghostOy: 0,
  };
  _archPointerDragBind();
}

function _archPointerMove(e) {
  const st = _archPointerDrag;
  if (!st || e.pointerId !== st.pointerId) return;
  if (!st.moved) {
    if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < _ARCH_DRAG_THRESHOLD) return;
    e.preventDefault();
    _archBeginDragVisual(st, e);
  }
  if (st.ghost) {
    st.ghost.style.left = `${e.clientX - st.ghostOx}px`;
    st.ghost.style.top = `${e.clientY - st.ghostOy}px`;
  }
  // Hide the source card under the cursor so elementFromPoint sees the drop target.
  const prevVis = st.card.style.visibility;
  st.card.style.visibility = 'hidden';
  if (st.ghost) st.ghost.style.visibility = 'hidden';
  const drop = _archDropTargetFromPoint(e.clientX, e.clientY);
  st.card.style.visibility = prevVis;
  if (st.ghost) st.ghost.style.visibility = '';
  _archSetDropHighlight(st, drop?.highlight || null);
  e.preventDefault();
}

function _archPointerEnd(e) {
  const st = _archPointerDrag;
  _archPointerDrag = null;
  _archPointerDragUnbind();
  if (!st || e.pointerId !== st.pointerId) return;

  if (st.root.releasePointerCapture) {
    try { st.root.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  _archRemoveDragGhost();
  st.root.classList.remove('is-arch-dragging');
  st.card.classList.remove('dragging');
  _archSetDropHighlight(st, null);

  if (!st.moved) return;

  _archSuppressClick = true;
  setTimeout(() => { _archSuppressClick = false; }, 400);

  st.card.style.visibility = 'hidden';
  const drop = _archDropTargetFromPoint(e.clientX, e.clientY);
  st.card.style.visibility = '';
  if (drop) {
    if (drop.kind === 'unassigned') {
      if (!st.fromUnassigned) architectureUnassignCard(st.key);
    } else {
      architectureMoveCard(st.key, st.fromCat, st.fromSub, drop.cat, drop.sub);
    }
  }
  // Always reset hover chrome after a moved drag — even if the drop missed —
  // so the source card cannot stay gold-washed under a sticky :hover.
  _archResetStuckHover(st.root);
}

function _bindArchCardDrag(root, enabled) {
  if (!root) return;
  if (root._archDragPointerDown) {
    root.removeEventListener('pointerdown', root._archDragPointerDown);
    root._archDragPointerDown = null;
  }
  if (!enabled) return;
  const onDown = e => _archCardPointerDown(e, root);
  root._archDragPointerDown = onDown;
  root.addEventListener('pointerdown', onDown);
}

function setDeckStackOrient(orient) {
  deckStackOrient = orient;
  localStorage.setItem('mtg_deck_stack_orient', deckStackOrient);
  document.querySelectorAll('#deckStackOrientH, #deckStackOrientV').forEach(b => b.classList.remove('active'));
  const activeBtn = document.getElementById(orient === 'horizontal' ? 'deckStackOrientH' : 'deckStackOrientV');
  if (activeBtn) activeBtn.classList.add('active');
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function setArchPanelLayout(layout) {
  // The toggle is hidden on phones; ignore the call rather than let a stale
  // handler or a stray tap put the view into a mode with no way back.
  if (_deckIsPhone()) return;
  archPanelLayout = layout === 'vertical' ? 'vertical' : 'horizontal';
  try { localStorage.setItem('mtg_arch_panel_layout', archPanelLayout); } catch (_) {}
  _syncDeckListViewChrome();
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

function setArchCardMode(mode) {
  if (_deckIsPhone()) return;
  archCardMode = mode === 'visual' ? 'visual' : 'text';
  try { localStorage.setItem('mtg_arch_card_mode', archCardMode); } catch (_) {}
  _syncDeckListViewChrome();
  const deck = getActiveDeck();
  if (deck) renderDeckList(deck);
}

/** Scryfall symbol files drop the slash: {W/U} -> WU.svg, {2/W} -> 2W.svg, {W/P} -> WP.svg. */
function _manaSymbolImgHtml(token) {
  const sym = token.slice(1, -1).toUpperCase().replace(/\//g, '');
  if (!sym) return '';
  const alt = escapeHtml(token);
  return `<img src="https://svgs.scryfall.io/card-symbols/${encodeURIComponent(sym)}.svg" class="mana-pip" alt="${alt}" title="${alt}">`;
}

function _archManaCostHtml(card) {
  const cost = typeof resolveCardManaCost === 'function'
    ? resolveCardManaCost(card)
    : String(card?.mana || card?.mana_cost || '');
  const faces = String(cost || '').split(/\s*\/\/\s*/)
    .map(face => (face.match(/\{[^}]+\}/g) || []).map(_manaSymbolImgHtml).join(''))
    .filter(Boolean);
  if (!faces.length) return '';
  return `<span class="arch-pips">${faces.join('<span class="arch-mana-sep">//</span>')}</span>`;
}

// Architecture Group By — one classification per render, shared with the
// Architecture view. Cards the model does not cover land in Unassigned.
let _archGroupModel = null;

// One analyze per deck for the Architecture view; repaints only when the goal
// actually changes, so this cannot loop with renderDeckList.
let _archGoalPending = '';
function _ensureArchGoals(deck) {
  if (!deck || typeof _e2Analyze !== 'function') return;
  const have = _e2CachedAnalysis(deck);
  if (have && have.goals) return;
  const key = String(deck.id || '');
  if (_archGoalPending === key) return;
  _archGoalPending = key;
  Promise.resolve(_e2Analyze(deck))
    .then(res => {
      if (!res || !res.goals || !res.goals.length) return;
      if (getActiveDeck()?.id !== deck.id) return;
      renderDeckList(deck);
    })
    .catch(() => {})
    .finally(() => { _archGoalPending = ''; });
}

function _archModelOrNull(deck, cards) {
  try {
    // Reuse whatever /api/decks/analyze already returned for this deck; the view
    // falls back to detected themes until the goal lands, then re-renders.
    const cached = _e2CachedAnalysis(deck);
    return classifyDeckArchitecture(deck, typeof getDeckPlan === 'function' ? getDeckPlan(deck) : deck.plan, {
      cards,
      overrides: deck.architectureOverrides,
      goals: cached && cached.goals ? cached.goals : null,
      removalTargets: cached && cached.removalTargets ? cached.removalTargets : null,
      irProjectTags: cached && cached.irProjectTags ? cached.irProjectTags : null,
      irWincon: cached && cached.irWincon ? cached.irWincon : null,
    });
  } catch (err) {
    console.error('Architecture view failed:', err);
    return null;
  }
}

function _setArchGroupModel(model) {
  _archGroupModel = model;
}

/** Architecture rows in the order the toolbar Sort control asks for. */
function _archSortRows(rows) {
  return _deckStackSortCards(rows || [], r => r.card || {});
}

/**
 * Split architecture rows into the toolbar's Group By buckets so each subsection
 * can nest those buckets as drilldowns. Returns null when a split adds nothing
 * (one bucket, or too few cards), and when Group By is already Architecture —
 * the outer panels/subsections are that grouping.
 */
function _archGroupRows(rows) {
  if (!rows || rows.length < 2) return null;
  if (deckGroupBy === 'architecture') return null;
  const rowOfCard = new Map();
  for (const r of rows) if (r.card) rowOfCard.set(r.card, r);
  const groups = _buildDeckGroups([...rowOfCard.keys()], deckGroupBy || 'type');
  const out = [];
  // Tag / multi-bucket Group By can list the same card in several drills; under
  // one Architecture subsection that reads as the same card twice in one folder.
  const seenKeys = new Set();
  for (const [label, cards] of Object.entries(groups)) {
    const groupRows = [];
    for (const c of cards) {
      const r = rowOfCard.get(c);
      if (!r) continue;
      const k = r.key || architectureCardKey(c);
      if (k && seenKeys.has(k)) continue;
      if (k) seenKeys.add(k);
      groupRows.push(r);
    }
    if (groupRows.length) out.push({ label, rows: groupRows });
  }
  return out.length > 1 ? out : null;
}

function _archVisualTile(row, opts) {
  const c = row.card || {};
  const key = String(row.key || '').replace(/"/g, '&quot;');
  const nameKey = String(c.name || '').trim().toLowerCase().replace(/"/g, '&quot;');
  const uid = String(c.uid || c.scryfallId || '').replace(/"/g, '&quot;');
  const qty = row.qty || 1;
  const o = opts || {};
  const primaryHere = !!(row.primary && o.placeCat
    && row.primary.category === o.placeCat
    && String(row.primary.subsection || '') === String(o.placeSub || ''));
  const primaryMark = primaryHere ? ' is-arch-primary' : '';
  const archTileW = _archStackedLayoutActive() && typeof _archFitCardSize === 'number' && _archFitCardSize
    ? _archFitCardSize
    : (typeof deckCardSize === 'number' ? deckCardSize : 0);
  const img = _stackTileImgSrc(c, archTileW);
  let badge = '';
  if (opts && typeof opts.badgeHtml === 'function') badge = opts.badgeHtml(c, { variant: 'corner' }) || '';
  const menu = (opts && opts.canEdit)
    ? `<button type="button" class="btn btn-ghost btn-sm arch-card-menu" data-arch-menu="${key}" title="Architecture placement">⋯</button>`
    : '';
  const imgHtml = img
    ? `<img src="${escapeHtml(img)}" draggable="false" class="stack-main${c.isCommander ? ' is-commander' : ''}${imgFadeLoadedCls(img) ? ' loaded' : ''}" alt="${escapeHtml(c.name)}" loading="${imgFadeLoadingAttr(img)}" decoding="async" onload="this.classList.add('loaded');imgFadeSeenMark(this)" onerror="this.classList.add('loaded')">`
    : `<div class="stack-main stack-face-fallback${c.isCommander ? ' is-commander' : ''}">${escapeHtml(c.name)}</div>`;
  return `<div class="arch-card-tile deck-stack-card${primaryMark}" data-arch-key="${key}" data-card-name-key="${nameKey}" data-uid="${uid}">
    <div class="stack-wrap">
      ${imgHtml}
      <div class="stack-qty">×${qty}</div>
      ${badge}
      ${menu}
    </div>
    <div class="stack-name">${escapeHtml(row.name)}</div>
  </div>`;
}

function _archCardImageSrc(c) {
  if (!c) return '';
  const cap = typeof cardImgCapNormal === 'function' ? cardImgCapNormal : (u => u);
  return cap(c.imageLarge || c.image
    || (c.scryfallId ? `https://cards.scryfall.io/normal/front/${c.scryfallId[0]}/${c.scryfallId[1]}/${c.scryfallId}.jpg` : ''));
}

function _archCardPriceLabel(c) {
  if (!c) return '';
  let usd = typeof getUnitMarketMaxUsd === 'function' ? Number(getUnitMarketMaxUsd(c)) : 0;
  if (!(usd > 0) && typeof getTCGPriceForCard === 'function') usd = Number(getTCGPriceForCard(c));
  return usd > 0 ? `$${usd.toFixed(2)}` : '';
}

/** Text-mode architecture rows have no artwork, so hovering one floats the card image + price. */
function _bindArchListHoverPreview(el, deck, enabled) {
  if (!el) return;
  const prev = el._archHoverPreviewHandlers;
  if (prev) {
    el.removeEventListener('mouseover', prev.over);
    el.removeEventListener('mouseout', prev.out);
    el.removeEventListener('scroll', prev.scroll, true);
    el._archHoverPreviewHandlers = null;
  }
  _hideCardHoverPreview();
  if (!enabled || (typeof _isTouchPrimaryUi === 'function' && _isTouchPrimaryUi())) return;

  const pickRow = target => target?.closest?.('.arch-card-row[data-uid]');
  let shownFor = null;
  const over = e => {
    if (_archHoverChromeLocked()) return;
    const row = pickRow(e.target);
    if (!row || !el.contains(row) || row === shownFor) return;
    const card = getDeckCardByUid(deck, row.dataset.uid);
    const img = _archCardImageSrc(card);
    if (!img) { shownFor = null; _hideCardHoverPreview(); return; }
    shownFor = row;
    _showCardHoverPreview(img, row, null, _archCardPriceLabel(card));
  };
  const out = e => {
    if (!pickRow(e.target)) return;
    // Moving onto another row just retargets the preview — only hide when leaving rows entirely.
    if (pickRow(e.relatedTarget)) return;
    shownFor = null;
    _hideCardHoverPreview();
  };
  const scroll = () => { shownFor = null; _hideCardHoverPreview(); };
  el.addEventListener('mouseover', over);
  el.addEventListener('mouseout', out);
  el.addEventListener('scroll', scroll, true);
  el._archHoverPreviewHandlers = { over, out, scroll };
}

function getDeckCardByUid(deck, uid) {
  const key = String(uid || '');
  const inMain = (deck?.cards || []).find(c => c.uid === key || c.scryfallId === key);
  if (inMain) return inMain;
  return _deckAllZoneCards(deck).find(c => c.uid === key || c.scryfallId === key) || null;
}

function _cardMatchesRef(card, ref) {
  if (!card || ref == null || ref === '') return false;
  const key = String(ref);
  if (card.uid === key || card.scryfallId === key) return true;
  if (typeof getCardInventoryKey === 'function' && getCardInventoryKey(card) === key) return true;
  const sid = String(card.scryfallId || '').toLowerCase();
  const k = key.toLowerCase();
  if (sid && (k === sid || k === `${sid}_f` || k === `${sid}_n`)) return true;
  return false;
}

function _findCardForTagPicker(cardUid) {
  const key = String(cardUid || '');
  if (!key) return null;
  const coll = (collection || []).find(c => _cardMatchesRef(c, key));
  if (coll) return coll;
  for (const d of [...(decks || []), ...(sharedDecks || [])]) {
    const pools = _deckAllZoneCards(d);
    const slot = pools.find(c => _cardMatchesRef(c, key));
    if (slot) return slot;
  }
  // A card you only want: tags are yours and per-oracle, so a wishlist row is a
  // perfectly good subject. Last, so an owned copy or a deck slot still wins.
  const want = (typeof wishlist !== 'undefined' ? wishlist : []).find(c => _cardMatchesRef(c, key));
  if (want) return want;
  return null;
}

/**
 * Resolve the card the tag picker is acting on. uids are deterministic per printing
 * (`<scryfallId>_n/_f`), so in shared scope we must target the OWNER's deck slot rather
 * than a same-printing copy in the current user's collection.
 */
function _cardForTagPickerTarget() {
  const t = _deckCardTagPickerTarget;
  if (!t) return null;
  if (t.ownerScope?.kind === 'shared') {
    const deck = (sharedDecks || []).find(d => d.id === t.ownerScope.deckId);
    if (deck) {
      return getDeckCardByUid(deck, t.cardUid)
        || _deckAllZoneCards(deck).find(c => _cardMatchesRef(c, t.cardUid))
        || null;
    }
  }
  return _findCardForTagPicker(t.cardUid);
}

function _oracleIdForMyTags(card) {
  if (!card) return '';
  return _normalizeTagOracleId(card.oracleId || _scryOracleByPrintId.get(card.scryfallId || '') || '');
}

function _isUserCatalogTag(tag) {
  return _userDeckTagsUnion().includes(String(tag || ''));
}

/** True when tag is a user My Tag (catalog name or non-Scryfall custom label on card). */
function _isUserMyTag(tag) {
  const t = String(tag || '');
  if (!t || t === 'Commander') return false;
  if (_isUserCatalogTag(t)) return true;
  return !_isProtectedDeckTag(t);
}

function _userTagsOnCardLocal(card) {
  if (!Array.isArray(card?.customTags)) return [];
  return card.customTags.filter(t => _isUserMyTag(t));
}

/** Scryfall role + override tags for the DEFAULT TAGS inspector row only. */
function _defaultTagsForCardInspector(card) {
  if (!card) return [];
  return _roleTagsForCard(card);
}

function _collectUsedUserTags() {
  const out = new Set();
  const add = t => {
    const s = String(t || '').trim();
    if (_pickerTagAllowed(s)) out.add(s);
  };
  _userDeckTagsUnion().forEach(add);
  (deckCustomTags || []).forEach(add);
  for (const ov of _tagOverridesByOracleId.values()) {
    (ov.customTags || []).forEach(add);
  }
  // Only the current user's own cards — NOT sharedDecks, whose tags belong to other owners.
  [...(collection || []), ...decks.flatMap(d => _deckAllZoneCards(d))].forEach(c => {
    (c.customTags || []).forEach(add);
  });
  return [...out].sort((a, b) => a.localeCompare(b));
}

function _defaultTagsForPicker() {
  return [...SCRYFALL_PROTECTED_TAGS].filter(t => t !== 'Commander').sort((a, b) => a.localeCompare(b));
}

/** Build picker rows: Scryfall default tags + My Tags (primary/secondary). */
function _entriesForCardTagPicker(filter, card) {
  const scope = _deckCardTagPickerTarget?.ownerScope || { kind: 'self' };
  const isShared = scope.kind === 'shared';
  const catalog = _ownerTagCatalogForScope(scope);
  const catalogSet = new Set(catalog);
  const f = filter || deckTagCatalogFilter || 'all';
  const protectedEntries = [];
  const userEntries = [];
  const seen = new Set();

  const pushProtected = tag => {
    const t = String(tag || '').trim();
    if (!t || t === 'Commander' || seen.has(t)) return;
    seen.add(t);
    protectedEntries.push({ tag: t, kind: 'protected' });
  };
  const pushUser = tag => {
    const t = String(tag || '').trim();
    if (!t || t === 'Commander') return;
    if (_isProtectedDeckTag(t) && !catalogSet.has(t)) return;
    if (seen.has(t)) return;
    seen.add(t);
    userEntries.push({ tag: t, kind: 'user' });
  };

  if (f === 'default') {
    _defaultTagsForPicker().forEach(pushProtected);
    return protectedEntries;
  }
  if (f === 'primary' || f === 'secondary') {
    catalog.forEach(pushUser);
    if (!isShared) _collectUsedUserTags().forEach(pushUser);
    userEntries.sort((a, b) => a.tag.localeCompare(b.tag));
    // Default tags can also be marked primary/secondary in place (they stay default
    // tags, just gain a tier), so offer them as options here too.
    const defaultEntries = _defaultTagsForPicker()
      .filter(t => !seen.has(t))
      .sort((a, b) => a.localeCompare(b))
      .map(t => ({ tag: t, kind: 'defaultTier' }));
    return [...userEntries, ...defaultEntries];
  }

  _defaultTagsForPicker().forEach(pushProtected);
  catalog.forEach(pushUser);
  if (card) {
    (card.customTags || []).forEach(t => {
      if (_isProtectedDeckTag(t)) pushProtected(t);
      else pushUser(t);
    });
    // Self's global per-card overrides only apply in self scope.
    if (!isShared && typeof _getGlobalCustomTagsForCard === 'function') {
      _getGlobalCustomTagsForCard(card).forEach(t => {
        if (_isProtectedDeckTag(t)) pushProtected(t);
        else pushUser(t);
      });
    }
  }
  if (!isShared) {
    for (const ov of _tagOverridesByOracleId.values()) {
      (ov.customTags || []).forEach(pushUser);
    }
    _collectUsedUserTags().forEach(pushUser);
  }

  userEntries.sort((a, b) => {
    const ra = _userTagTierSortRank(a.tag, card);
    const rb = _userTagTierSortRank(b.tag, card);
    if (ra !== rb) return ra - rb;
    return a.tag.localeCompare(b.tag);
  });
  return [...protectedEntries, ...userEntries];
}

function _bindDeckCardTagPickerClicks() {
  const list = document.getElementById('deckCardTagList');
  if (!list || list.dataset.tagPickerBound === '1') return;
  list.dataset.tagPickerBound = '1';
  list.addEventListener('click', e => {
    const btn = e.target.closest('[data-tag-pick-idx]');
    if (!btn || !list.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = Number(btn.dataset.tagPickIdx);
    const entry = _deckCardTagPickerTarget?.entries?.[idx];
    if (!entry) return;
    if (entry.kind === 'protected') void toggleDeckCardProtectedTagOverride(entry.tag);
    else if (entry.kind === 'defaultTier') void toggleDeckCardDefaultTagTier(entry.tag);
    else void toggleDeckCardCustomTag(entry.tag);
  });
  list.addEventListener('contextmenu', e => {
    const btn = e.target.closest('[data-tag-pick-idx]');
    if (!btn || !list.contains(btn)) return;
    const idx = Number(btn.dataset.tagPickIdx);
    const entry = _deckCardTagPickerTarget?.entries?.[idx];
    if (!entry) return;
    if (entry.kind === 'defaultTier') {
      const card = _cardForTagPickerTarget();
      const ovOracle = _deckCardTagPickerTarget?.ownerScope?.kind === 'shared' ? null : _deckCardTagPickerTarget?.oracleId;
      if (!card || !_getCardCustomTagTierRaw(card, entry.tag, ovOracle)) return;
      e.preventDefault();
      e.stopPropagation();
      void toggleDeckCardDefaultTagTier(entry.tag, { cycleTier: true });
      return;
    }
    if (entry.kind !== 'user') return;
    const card = _cardForTagPickerTarget();
    const ovOracle = _deckCardTagPickerTarget?.ownerScope?.kind === 'shared' ? null : _deckCardTagPickerTarget?.oracleId;
    if (!card || !_isUserTagActiveOnCard(card, entry.tag, ovOracle)) return;
    e.preventDefault();
    e.stopPropagation();
    void toggleDeckCardCustomTag(entry.tag, { cycleTier: true });
  });
}

async function openDeckCardTagPicker(_deckId, cardUid) {
  // The tag picker writes; a read-only deck does not get one.
  if (typeof canEditActiveDeck === 'function' && typeof getActiveDeck === 'function'
      && getActiveDeck() && !canEditActiveDeck()) {
    showNotif('This deck is read-only', true);
    return;
  }
  let card = _findCardForTagPicker(cardUid);
  if (!card) return;
  _bindDeckCardTagPickerClicks();
  // Restore last-used filter/mode (global UI pref) — not per-card.
  deckTagCatalogFilter = _loadDeckTagCatalogFilter();
  const ownerScope = _resolveTagPickerOwnerScope(card, cardUid);
  // In shared scope, act on the owner's deck slot, not a same-printing collection copy.
  if (ownerScope.kind === 'shared') {
    const deck = (sharedDecks || []).find(d => d.id === ownerScope.deckId);
    const deckCard = deck && (getDeckCardByUid(deck, cardUid) || _deckAllZoneCards(deck).find(c => _cardMatchesRef(c, cardUid)));
    if (deckCard) card = deckCard;
  }
  _deckCardTagPickerTarget = {
    deckId: null,
    cardUid: card.uid || card.scryfallId || cardUid,
    oracleId: null,
    ownerScope,
    defaultTags: new Set(),
    overrideAdd: new Set(),
    overrideRemove: new Set(),
    entries: [],
  };
  if (!Array.isArray(card.customTags)) card.customTags = [];
  document.getElementById('deckCardTagTitle').textContent = `${card.name} — Tags`;
  const listEl = document.getElementById('deckCardTagList');
  if (listEl) listEl.innerHTML = '<div style="padding:0.75rem;color:var(--text3);font-size:0.82rem">Loading tags…</div>';
  document.getElementById('deckCardTagModal').classList.add('open');
  await _hydrateDeckCardTagPickerDefaults(card);
  // Only seed YOUR catalog from YOUR usage — never while editing someone else's deck.
  if (ownerScope.kind === 'self' && _seedUserTagCatalogFromUsage()) save('prefs');
  renderDeckCardTagPicker();
  setTimeout(() => document.getElementById('deckCardTagNewInput')?.focus(), 60);
}

function closeDeckCardTagPicker() {
  document.getElementById('deckCardTagModal').classList.remove('open');
  _deckCardTagPickerTarget = null;
}

function renderDeckCardTagPicker() {
  const el = document.getElementById('deckCardTagList');
  if (!el || !_deckCardTagPickerTarget) return;
  _renderDeckTagFilterBar('deckCardTagFilterBar');
  const card = _cardForTagPickerTarget();
  if (!card) return;
  if (!Array.isArray(card.customTags)) card.customTags = [];
  const entries = _entriesForCardTagPicker(deckTagCatalogFilter, card);
  if (!entries.length) {
    _deckCardTagPickerTarget.entries = [];
    el.innerHTML = '<div style="padding:0.75rem;color:var(--text3);font-size:0.82rem">No tags in this filter. Create a My Tag below or switch to Default tags / All tags.</div>';
    return;
  }
  // In shared scope the card's tags are the owner's (stored on the card), so ignore
  // self's per-oracle overrides when resolving active state / tier.
  const oracleId = _deckCardTagPickerTarget.ownerScope?.kind === 'shared' ? null : _deckCardTagPickerTarget.oracleId;
  const pickerTarget = _deckCardTagPickerTarget;
  _deckCardTagPickerTarget.entries = entries;
  el.innerHTML = entries.map((entry, i) => {
    const { tag, kind } = entry;
    const safe = escapeHtml(tag);
    if (kind === 'protected') {
      const defOn = pickerTarget.defaultTags.has(tag);
      const forceOn = pickerTarget.overrideAdd.has(tag);
      const forceOff = pickerTarget.overrideRemove.has(tag);
      const effectiveOn = forceOn || (defOn && !forceOff);
      let cls = effectiveOn ? 'btn-scryfall' : 'btn-outline btn-outline-scryfall';
      let hint = defOn ? 'Default ON' : 'Default OFF';
      if (forceOn) { cls = 'btn-primary'; hint = 'Forced ON override'; }
      else if (forceOff) { cls = 'btn-danger'; hint = 'Forced OFF override'; }
      return `<button type="button" class="btn btn-sm ${cls}" data-tag-pick-idx="${i}" title="${hint}">${safe}</button>`;
    }
    if (kind === 'defaultTier') {
      // A Scryfall default tag offered as a primary/secondary option. It stays a
      // default tag; a tier just adds teal/gold emphasis (and turns it on if absent).
      const rawTier = _getCardCustomTagTierRaw(card, tag, oracleId);
      const assignTier = _tierForTagPickerAssign();
      const present = pickerTarget.overrideAdd.has(tag)
        || (pickerTarget.defaultTags.has(tag) && !pickerTarget.overrideRemove.has(tag));
      const shown = rawTier || assignTier;
      const cls = rawTier
        ? (rawTier === 'secondary' ? 'btn-secondary-tag' : 'btn-primary-tag')
        : (shown === 'secondary' ? 'btn-outline btn-outline-secondary-tag' : 'btn-outline btn-outline-primary-tag');
      const title = rawTier
        ? `Default tag · ${rawTier} · click to clear tier · right-click to switch`
        : `Default tag${present ? ' (on)' : ''} · click to mark as ${assignTier}`;
      return `<button type="button" class="btn btn-sm ${cls}" data-tag-pick-idx="${i}" data-default-tier="1" title="${title}">${safe}</button>`;
    }
    const active = _isUserTagActiveOnCard(card, tag, oracleId);
    const tier = active
      ? _getCardCustomTagTier(card, tag, oracleId)
      : _tierForTagPickerAssign();
    const cls = active
      ? (tier === 'secondary' ? 'btn-secondary-tag' : 'btn-primary-tag')
      : (tier === 'secondary' ? 'btn-outline btn-outline-secondary-tag' : 'btn-outline btn-outline-primary-tag');
    const title = active ? 'Click to remove · right-click to switch primary/secondary' : `Add as ${tier}`;
    return `<button type="button" class="btn btn-sm ${cls}" data-tag-pick-idx="${i}" title="${title}">${safe}</button>`;
  }).join('');
}

function _isUserTagActiveOnCard(card, tag, oracleId) {
  if (!card || !tag || !_isUserMyTag(tag)) return false;
  if (_customTagsHas(card.customTags, tag)) return true;
  if (oracleId) {
    const ov = _tagOverridesByOracleId.get(_normalizeTagOracleId(oracleId));
    if (_customTagsHas(ov?.customTags, tag)) return true;
  }
  return false;
}

function _getGlobalCustomTagsForCard(card) {
  if (!card) return [];
  const merged = new Set(_userTagsOnCardLocal(card));
  const oid = _oracleIdForMyTags(card);
  if (oid && _tagOverridesByOracleId.has(oid)) {
    (_tagOverridesByOracleId.get(oid).customTags || []).forEach(t => merged.add(t));
  }
  const nameLower = (card.name || '').toLowerCase();
  if (nameLower) {
    for (const [mapOid, ov] of _tagOverridesByOracleId.entries()) {
      if (mapOid === oid) continue;
      if ((ov.cardName || '').toLowerCase() === nameLower && ov.customTags?.length) {
        ov.customTags.forEach(t => merged.add(t));
      }
    }
  }
  return _sortUserTagsForDisplay([...merged].filter(Boolean), card);
}

/**
 * Default/role tags on a card that have a primary/secondary tier — either manually
 * set, or via the auto fallback (1st/2nd default). These show in the MY TAGS row too
 * (in addition to DEFAULT TAGS) and count for primary/secondary deck grouping.
 */
function _tieredDefaultTagsForCard(card) {
  if (!card) return [];
  const oid = _oracleIdForMyTags(card);
  let roleTags = [];
  try { roleTags = (typeof _roleTagsForCard === 'function' ? _roleTagsForCard(card) : []) || []; } catch (_) {}
  const out = [];
  for (const t of roleTags) {
    if (!_isProtectedDeckTag(t) || t === 'Commander') continue;
    if (_getCardCustomTagTierRaw(card, t, oid) || _autoDisplayTierForDefaultTag(card, t, oid)) out.push(t);
  }
  return out;
}

/**
 * Have this card's default tags actually been looked up yet? The Scryfall tag list arrives
 * per oracle id and is cached; until it lands, "no default tags" and "not asked yet" look
 * identical. The inspector needs to tell them apart so it only shows a loading placeholder
 * for the second one.
 */
function _defaultTagsResolvedForCard(card) {
  if (!card) return true;
  const oid = _oracleIdForMyTags(card);
  if (!oid) return !card.scryfallId; // nothing to look up by — whatever we have is final
  return _scryTagsByOracleId.has(oid);
}

function _applyGlobalCustomTagsToCard(card) {
  const globalTags = _getGlobalCustomTagsForCard(card);
  if (!globalTags.length) return false;
  const merged = _dedupeCustomTags([...(card.customTags || []), ...globalTags]);
  const changed = merged.length !== (card.customTags || []).length
    || merged.some((t, i) => t !== (card.customTags || [])[i]);
  if (changed) card.customTags = merged;
  return changed;
}

async function _saveGlobalCustomTags(oracleId) {
  const oid = _normalizeTagOracleId(oracleId);
  if (!oid) return;
  const ov = _tagOverridesByOracleId.get(oid) || {};
  const addTags = Array.from(ov.addTags || []);
  const removeTags = Array.from(ov.removeTags || []);
  const customTags = Array.from(ov.customTags || []);
  const customTagTiers = _normalizeCustomTagTiers(ov.customTagTiers);
  const hasTiers = Object.keys(customTagTiers).length > 0;
  const color = ov.color || null;
  if (!addTags.length && !removeTags.length && !customTags.length && !hasTiers && !color) {
    await apiDelete(`/tag-overrides/${oid}`);
    _tagOverridesByOracleId.delete(oid);
  } else {
    await apiPut(`/tag-overrides/${oid}`, { addTags, removeTags, customTags, customTagTiers, color });
  }
}

// ── Card colouring ───────────────────────────────────────────────────────────
/**
 * A colour the user puts on a card, one per card, stored on the same per-oracle
 * row as their tags. It is their own marking — nothing about the card derives
 * it — so it groups and sorts alongside tags rather than with colour identity.
 */
const CARD_COLOR_PRESETS = [
  { hex: '#5aa9f0', name: 'Blue' },
  { hex: '#a98cf0', name: 'Violet' },
  { hex: '#3dbfa4', name: 'Teal' },
  { hex: '#6fc35a', name: 'Green' },
  { hex: '#e0c14a', name: 'Gold' },
  { hex: '#e0994a', name: 'Amber' },
  { hex: '#e8705f', name: 'Rose' },
  { hex: '#e06fb4', name: 'Pink' },
];
const _CARD_COLOR_RECENT_KEY = 'mtg_card_color_recent';
const CARD_COLOR_RECENT_MAX = 10;

/** The user's saved colours, most recent first. */
function cardColorRecents() {
  try {
    const raw = JSON.parse(localStorage.getItem(_CARD_COLOR_RECENT_KEY) || '[]');
    return (Array.isArray(raw) ? raw : [])
      .map(v => String(v || '').toLowerCase())
      .filter(v => /^#[0-9a-f]{6}$/.test(v))
      .slice(0, CARD_COLOR_RECENT_MAX);
  } catch (_) { return []; }
}

function _rememberCardColor(hex) {
  const v = String(hex || '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(v)) return;
  const next = [v, ...cardColorRecents().filter(c => c !== v)].slice(0, CARD_COLOR_RECENT_MAX);
  try { localStorage.setItem(_CARD_COLOR_RECENT_KEY, JSON.stringify(next)); } catch (_) { /* private mode */ }
}

/** The colour on a card, or null. */
function cardColorHex(card) {
  const oid = _oracleIdForMyTags(card);
  if (!oid) return null;
  const ov = _tagOverridesByOracleId.get(oid);
  const hex = ov && ov.color;
  return /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? String(hex).toLowerCase() : null;
}

/** Paint (or clear, with null) a card's colour. Optimistic; the save follows. */
function setCardColorHex(card, hex) {
  // Colouring is the viewer's own marking, but not while they are looking at
  // somebody else's deck — that deck is read-only end to end.
  if (typeof canEditActiveDeck === 'function' && typeof getActiveDeck === 'function'
      && getActiveDeck() && !canEditActiveDeck()) {
    showNotif('This deck is read-only', true);
    return false;
  }
  const oid = _oracleIdForMyTags(card);
  if (!oid) { showNotif('This card has no oracle id to colour', true); return false; }
  const v = hex == null ? null : String(hex).toLowerCase();
  if (v && !/^#[0-9a-f]{6}$/.test(v)) return false;
  const ov = _ensureTagOverrideRow(oid, card?.name);
  if (!ov) return false;
  ov.color = v;
  ov.updatedAt = Date.now();
  if (v) _rememberCardColor(v);
  _queueGlobalCustomTagsSave(oid);
  return true;
}
globalThis.cardColorHex = cardColorHex;
globalThis.setCardColorHex = setCardColorHex;
globalThis.cardColorRecents = cardColorRecents;

function _ensureTagOverrideRow(oracleId, cardName) {
  const oid = _normalizeTagOracleId(oracleId);
  if (!oid) return null;
  if (!_tagOverridesByOracleId.has(oid)) {
    _tagOverridesByOracleId.set(oid, {
      addTags: [],
      removeTags: [],
      customTags: [],
      customTagTiers: {},
      updatedAt: Date.now(),
      cardName: cardName || null,
    });
  }
  const ov = _tagOverridesByOracleId.get(oid);
  if (!Array.isArray(ov.addTags)) ov.addTags = [];
  if (!Array.isArray(ov.removeTags)) ov.removeTags = [];
  if (!Array.isArray(ov.customTags)) ov.customTags = [];
  if (!ov.customTagTiers || typeof ov.customTagTiers !== 'object') ov.customTagTiers = {};
  if (!ov.cardName && cardName) ov.cardName = cardName;
  return ov;
}

/** Algorithm/default tags for a card before account overrides are applied. */
function _baseRoleTagsWithoutOverrides(card, oracleId) {
  const tags = [];
  if (typeof _isLandDeckCard === 'function' ? _isLandDeckCard(card) : false) tags.push('Land');
  if (card?.isCommander) tags.push('Commander');
  const oid = _normalizeTagOracleId(oracleId || _oracleIdForMyTags(card));
  if (oid && _scryTagsByOracleId.has(oid)) tags.push(...(_scryTagsByOracleId.get(oid) || []));
  return [...new Set(tags.filter(Boolean))];
}

function _forEachMatchingOracleCard(card, oracleId, fn) {
  if (!fn) return;
  const oid = _normalizeTagOracleId(oracleId);
  const nameLower = (card?.name || '').toLowerCase();
  const touch = c => {
    if (!c) return;
    const cOid = _normalizeTagOracleId(c.oracleId || _scryOracleByPrintId.get(c.scryfallId || '') || '');
    if ((oid && cOid === oid) || (nameLower && (c.name || '').toLowerCase() === nameLower) || c === card) fn(c);
  };
  touch(card);
  (collection || []).forEach(touch);
  [...(decks || []), ...(sharedDecks || [])].forEach(d => {
    _deckAllZoneCards(d).forEach(touch);
  });
}

/**
 * Card-inspector tag chip actions. Persists via existing /tag-overrides.
 * @param {'cycle'|'primary'|'secondary'|'default'|'removeEntirely'} action
 * @param {{ kind?: 'default'|'my' }} opts
 */
async function applyInspectorCardTagAction(card, tag, action, opts = {}) {
  tag = String(tag || '').trim();
  if (!card || !tag || tag === 'Commander') return;
  const kind = opts.kind === 'my' ? 'my' : 'default';

  await loadTagOverrides();
  let oracleId = _normalizeTagOracleId(card.oracleId || '');
  if (!oracleId) {
    oracleId = _normalizeTagOracleId(await _resolveOracleIdForCard(card));
  }
  if (!oracleId) {
    showNotif('Could not resolve this card for tags — try again in a moment', true);
    return;
  }
  card.oracleId = oracleId;
  const sid = String(card.scryfallId || '').trim().toLowerCase();
  if (sid) _scryOracleByPrintId.set(sid, oracleId);

  const ov = _ensureTagOverrideRow(oracleId, card.name);
  if (!ov) return;

  let nextAction = action;
  if (nextAction === 'cycle') {
    const raw = _getCardCustomTagTierRaw(card, tag, oracleId);
    if (!raw) nextAction = 'primary';
    else if (raw === 'primary') nextAction = 'secondary';
    else nextAction = 'default';
  }

  if (nextAction === 'primary' || nextAction === 'secondary') {
    _setOverrideCustomTagTier(ov, tag, nextAction);
    // Ensure the tag is present: my tags live in customTags; default tags stay
    // algorithm-backed (or force-on via addTags when not in the base set).
    if (kind === 'my') {
      if (!_customTagsHas(ov.customTags, tag)) {
        ov.customTags = _dedupeCustomTags([...ov.customTags, tag]);
      }
      ov.removeTags = ov.removeTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
      ov.addTags = ov.addTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    } else {
      ov.removeTags = ov.removeTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
      const base = _baseRoleTagsWithoutOverrides(card, oracleId);
      const onBase = base.some(t => normalizeDeckTagName(t).toLowerCase() === tag.toLowerCase());
      if (!onBase && !_customTagsHas(ov.addTags, tag)) {
        ov.addTags = [...ov.addTags, tag].sort((a, b) => a.localeCompare(b));
      }
    }
  } else if (nextAction === 'add') {
    // Assign the tag without touching its tier (drag-to-tag in Default / All tags grouping).
    ov.removeTags = ov.removeTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    if (kind === 'my') {
      if (!_customTagsHas(ov.customTags, tag)) ov.customTags = _dedupeCustomTags([...ov.customTags, tag]);
    } else {
      const base = _baseRoleTagsWithoutOverrides(card, oracleId);
      const onBase = base.some(t => normalizeDeckTagName(t).toLowerCase() === tag.toLowerCase());
      if (!onBase && !_customTagsHas(ov.addTags, tag)) {
        ov.addTags = [...ov.addTags, tag].sort((a, b) => a.localeCompare(b));
      }
    }
  } else if (nextAction === 'default') {
    _removeOverrideCustomTagTier(ov, tag);
    if (kind === 'my') {
      // My Tags stay assigned; Default only clears the primary/secondary override
      // (untiered My Tags still render as primary — existing visual treatment).
    } else {
      const base = _baseRoleTagsWithoutOverrides(card, oracleId);
      const onBase = base.some(t => normalizeDeckTagName(t).toLowerCase() === tag.toLowerCase());
      if (!onBase) {
        ov.addTags = ov.addTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
      }
      // Clearing a prior "remove entirely" is not needed for visible chips, but
      // Default means fall back to the algorithm — drop suppressions for this tag.
      ov.removeTags = ov.removeTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    }
  } else if (nextAction === 'removeEntirely') {
    _removeOverrideCustomTagTier(ov, tag);
    if (kind === 'my') {
      ov.customTags = ov.customTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
      ov.addTags = ov.addTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    } else {
      ov.addTags = ov.addTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
      if (!_customTagsHas(ov.removeTags, tag)) {
        ov.removeTags = [...ov.removeTags, tag].sort((a, b) => a.localeCompare(b));
      }
      // If this protected name was also stored as a My Tag, drop that too.
      ov.customTags = ov.customTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    }
  } else {
    return;
  }

  ov.customTags = _dedupeCustomTags(ov.customTags);
  ov.customTagTiers = _normalizeCustomTagTiers(ov.customTagTiers);
  ov.updatedAt = Date.now();
  void _queueGlobalCustomTagsSave(oracleId);

  const tierNow = ov.customTagTiers[_tagTierKey(tag)] || null;
  const myStillOn = _customTagsHas(ov.customTags, tag);
  _forEachMatchingOracleCard(card, oracleId, c => {
    if (kind === 'my' || nextAction === 'removeEntirely') {
      if (myStillOn) {
        if (!_customTagsHas(c.customTags, tag)) _setCardCustomTags(c, [...(c.customTags || []), tag]);
      } else if (_customTagsHas(c.customTags, tag)) {
        _setCardCustomTags(c, (c.customTags || []).filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase()));
      }
    }
    if (tierNow) _setCardCustomTagTier(c, tag, tierNow);
    else _removeCardCustomTagTier(c, tag);
    if (typeof syncDeckCardAutoRoleTags === 'function') syncDeckCardAutoRoleTags(c);
  });

  if ((collection || []).some(c => _normalizeTagOracleId(c.oracleId || _scryOracleByPrintId.get(c.scryfallId || '') || '') === oracleId)) {
    save('collection');
  }
  save('decks');

  if (typeof _loadCardDetailMyTags === 'function') void _loadCardDetailMyTags(card);
  else if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
  if (typeof _loadCardDetailDefaultTags === 'function') void _loadCardDetailDefaultTags(card);
  if (_deckCardTagPickerTarget) renderDeckCardTagPicker();
  const active = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (active) {
    try { renderDeckList(active); }
    catch (e) { console.error('renderDeckList failed after inspector tag change', e); }
  }
}

/**
 * Toggle a My Tag on a card of a collaborator's (shared) deck. The tag is the deck
 * OWNER's: it lives on the card and persists to the owner via the deck save — it does
 * NOT touch the current user's tag catalog or per-card overrides.
 */
async function _toggleSharedDeckCardTag(tag, opts = {}, scope) {
  if (!canEditActiveDeck()) {
    showNotif('You have view-only access to this deck', true);
    return;
  }
  const deck = (sharedDecks || []).find(d => d.id === scope.deckId);
  if (!deck) return;
  const cardUid = _deckCardTagPickerTarget.cardUid;
  const card = getDeckCardByUid(deck, cardUid)
    || _deckAllZoneCards(deck).find(c => _cardMatchesRef(c, cardUid));
  if (!card) return;

  const isActive = _customTagsHas(card.customTags, tag);
  const wantTier = _tierForTagPickerAssign();

  if (isActive && opts.cycleTier) {
    const next = _getCardCustomTagTier(card, tag) === 'secondary' ? 'primary' : 'secondary';
    _setCardCustomTagTier(card, tag, next);
    saveActiveDeck(deck);
    renderDeckCardTagPicker();
    renderDeckList(deck);
    showNotif(`"${tag}" set as ${next} on this card`);
    return;
  }

  const f = deckTagCatalogFilter || 'all';
  if (isActive && (f === 'primary' || f === 'secondary') && _getCardCustomTagTier(card, tag) !== wantTier) {
    return _toggleSharedDeckCardTag(tag, { cycleTier: true }, scope);
  }

  if (isActive) {
    _setCardCustomTags(card, (card.customTags || []).filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase()));
    _removeCardCustomTagTier(card, tag);
  } else {
    _setCardCustomTags(card, [...(card.customTags || []), tag]);
    _setCardCustomTagTier(card, tag, wantTier);
  }
  syncDeckCardAutoRoleTags(card);
  saveActiveDeck(deck);
  renderDeckCardTagPicker();
  renderDeckList(deck);
  if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
}

async function toggleDeckCardCustomTag(tag, opts = {}) {
  tag = normalizeDeckTagName(tag);
  if (!_deckCardTagPickerTarget || !tag || !_isUserMyTag(tag)) return;
  if (_deckCardTagPickerTarget.ownerScope?.kind === 'shared') {
    return _toggleSharedDeckCardTag(tag, opts, _deckCardTagPickerTarget.ownerScope);
  }
  const card = _findCardForTagPicker(_deckCardTagPickerTarget.cardUid);
  if (!card) return;

  let oracleId = _normalizeTagOracleId(_deckCardTagPickerTarget.oracleId);
  if (!oracleId) {
    oracleId = _normalizeTagOracleId(await _resolveOracleIdForCard(card));
    if (oracleId) {
      _deckCardTagPickerTarget.oracleId = oracleId;
      card.oracleId = oracleId;
      const sid = String(card.scryfallId || '').trim().toLowerCase();
      if (sid) _scryOracleByPrintId.set(sid, oracleId);
    }
  }
  if (!oracleId) {
    showNotif('Could not resolve this card for My Tags — try again in a moment', true);
    return;
  }

  const isActive = _isUserTagActiveOnCard(card, tag, oracleId);
  const wantTier = _tierForTagPickerAssign();

  if (isActive && opts.cycleTier) {
    const next = _getCardCustomTagTier(card, tag, oracleId) === 'secondary' ? 'primary' : 'secondary';
    if (!_tagOverridesByOracleId.has(oracleId)) {
      _tagOverridesByOracleId.set(oracleId, { addTags: [], removeTags: [], customTags: [], customTagTiers: {}, updatedAt: Date.now(), cardName: card.name });
    }
    const cycOv = _tagOverridesByOracleId.get(oracleId);
    _setOverrideCustomTagTier(cycOv, tag, next);
    cycOv.updatedAt = Date.now();
    void _queueGlobalCustomTagsSave(oracleId);
    const applyTier = c => { if (c) _setCardCustomTagTier(c, tag, next); };
    applyTier(card);
    const collCard = (collection || []).find(c => _cardMatchesRef(c, _deckCardTagPickerTarget.cardUid));
    applyTier(collCard);
    const cardNameLower = (card.name || '').toLowerCase();
    [...decks, ...sharedDecks].forEach(d => {
      _deckAllZoneCards(d).forEach(c => {
        const cOid = String(c.oracleId || _scryOracleByPrintId.get(c.scryfallId || '') || '').toLowerCase();
        if ((oracleId && cOid === oracleId) || (c.name || '').toLowerCase() === cardNameLower) applyTier(c);
      });
    });
    renderDeckCardTagPicker();
    if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
    showNotif(`"${tag}" set as ${next} on this card`);
    return;
  }

  if (isActive) {
    const currentTier = _getCardCustomTagTier(card, tag, oracleId);
    const f = deckTagCatalogFilter || 'all';
    if ((f === 'primary' || f === 'secondary') && currentTier !== wantTier) {
      return toggleDeckCardCustomTag(tag, { cycleTier: true });
    }
  }

  const isAdding = !isActive;

  if (!_tagOverridesByOracleId.has(oracleId)) {
    _tagOverridesByOracleId.set(oracleId, { addTags: [], removeTags: [], customTags: [], customTagTiers: {}, updatedAt: Date.now(), cardName: card.name });
  }
  const ov = _tagOverridesByOracleId.get(oracleId);
  if (!Array.isArray(ov.customTags)) ov.customTags = [];
  if (Array.isArray(ov.addTags) && ov.addTags.includes(tag)) {
    ov.addTags = ov.addTags.filter(t => t !== tag);
  }
  if (Array.isArray(ov.removeTags) && ov.removeTags.includes(tag)) {
    ov.removeTags = ov.removeTags.filter(t => t !== tag);
  }
  if (isAdding) {
    ov.customTags = _dedupeCustomTags([...ov.customTags, tag]);
    _setOverrideCustomTagTier(ov, tag, wantTier);
  } else {
    ov.customTags = ov.customTags.filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase());
    _removeOverrideCustomTagTier(ov, tag);
  }
  ov.customTags = _dedupeCustomTags(ov.customTags);
  ov.updatedAt = Date.now();
  void _queueGlobalCustomTagsSave(oracleId);

  const collCard = (collection || []).find(c => _cardMatchesRef(c, _deckCardTagPickerTarget.cardUid));
  const touch = (c) => {
    if (!c) return;
    if (isAdding) {
      _setCardCustomTags(c, [...(c.customTags || []), tag]);
      _setCardCustomTagTier(c, tag, wantTier);
    } else {
      _setCardCustomTags(c, (c.customTags || []).filter(t => normalizeDeckTagName(t).toLowerCase() !== tag.toLowerCase()));
      _removeCardCustomTagTier(c, tag);
    }
    syncDeckCardAutoRoleTags(c);
  };
  touch(card);
  touch(collCard);

  const cardNameLower = (card.name || '').toLowerCase();
  [...decks, ...sharedDecks].forEach(d => {
    _deckAllZoneCards(d).forEach(c => {
      const cOid = String(c.oracleId || _scryOracleByPrintId.get(c.scryfallId || '') || '').toLowerCase();
      const matches = (oracleId && cOid === oracleId) || (c.name || '').toLowerCase() === cardNameLower;
      if (!matches) return;
      touch(c);
    });
  });

  const active = getActiveDeck();
  const activeSlot = active && getDeckCardByUid(active, _deckCardTagPickerTarget.cardUid);
  if (activeSlot) recordDeckEvent(isAdding ? 'tag_add' : 'tag_remove', activeSlot, tag);
  if (collCard) save('collection');
  save('decks');
  // Refresh the picker + card inspector FIRST so the change is always reflected, even
  // if the heavier deck-list re-render below throws — otherwise an error there would
  // silently swallow the whole update (tag saved, but no chip ever appears).
  renderDeckCardTagPicker();
  if (typeof _loadCardDetailMyTags === 'function') void _loadCardDetailMyTags(card);
  else if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
  if (typeof _loadCardDetailDefaultTags === 'function') void _loadCardDetailDefaultTags(card);
  if (active) {
    try { renderDeckList(active); }
    catch (e) { console.error('renderDeckList failed after tag change', e); }
  }
}

function setCardAsCommander() {
  if (!_deckCardTagPickerTarget) return;
  const deck = getActiveDeck();
  const card = getDeckCardByUid(deck, _deckCardTagPickerTarget.cardUid)
    || _findCardForTagPicker(_deckCardTagPickerTarget.cardUid);
  if (!deck || !card) return;

  if (card.isCommander) {
    showNotif(`${card.name} is already the deck commander`);
    return;
  }

  if (!_isCommanderFormatName(deck.format || '')) {
    showNotif('Set the deck format to Commander, Brawl, or Oathbreaker first', true);
    return;
  }

  if (!_deckCardEligibleCommander(card, deck.format)) {
    const tl = _typeLineOfDeckCard(card);
    const isLegendary = /legendary/i.test(tl);
    if (!isLegendary) {
      showNotif(`${card.name} is not legendary — commanders must be legendary`, true);
    } else if (deck.format === 'Oathbreaker') {
      showNotif(`${card.name} must be a legendary planeswalker for Oathbreaker`, true);
    } else {
      showNotif(`${card.name} must be a legendary creature or planeswalker`, true);
    }
    return;
  }

  if (!_setDeckCommanderByInventoryKey(deck, getCardInventoryKey(card))) {
    showNotif('Could not set commander', true);
    return;
  }
  saveActiveDeck(deck);
  renderActiveDeck();
  closeDeckCardTagPicker();
  showNotif(`${card.name} set as commander`);
}

async function _hydrateDeckCardTagPickerDefaults(card) {
  if (!_deckCardTagPickerTarget || !card) return;
  await loadTagOverrides();
  const oid = await _resolveOracleIdForCard(card);
  if (!oid) {
    _deckCardTagPickerTarget.defaultTags = new Set();
    _deckCardTagPickerTarget.overrideAdd = new Set();
    _deckCardTagPickerTarget.overrideRemove = new Set();
    return;
  }
  const normOid = _normalizeTagOracleId(oid);
  _deckCardTagPickerTarget.oracleId = normOid;
  card.oracleId = normOid;
  const sid = String(card.scryfallId || '').trim().toLowerCase();
  if (sid) _scryOracleByPrintId.set(sid, normOid);
  let defaultTags = _scryTagsByOracleId.get(normOid);
  if (!Array.isArray(defaultTags)) {
    try {
      const r = await apiPostJson('/scryfall/tags/batch', { oracleIds: [normOid], schemaVersion: _SCRY_TAG_SCHEMA_VERSION });
      const byOid = r?.tagsByOracleId || {};
      if (Object.prototype.hasOwnProperty.call(byOid, normOid)) {
        defaultTags = Array.isArray(byOid[normOid]) ? byOid[normOid].filter(Boolean) : [];
        _scryTagsByOracleId.set(normOid, defaultTags);
      } else {
        defaultTags = [];
        _scryTagsByOracleId.set(normOid, defaultTags);
      }
    } catch (_) {
      defaultTags = [];
      _scryTagsByOracleId.set(normOid, defaultTags);
    }
  }
  const ov = _tagOverridesByOracleId.get(normOid) || { addTags: [], removeTags: [], customTags: [] };
  _deckCardTagPickerTarget.defaultTags = new Set(defaultTags || []);
  _deckCardTagPickerTarget.overrideAdd = new Set(ov.addTags || []);
  _deckCardTagPickerTarget.overrideRemove = new Set(ov.removeTags || []);

  // Pre-populate card.customTags from the global store so sorting/grouping works
  // even for cards added before tags were created
  const globalCustom = Array.isArray(ov.customTags) ? ov.customTags : [];
  if (!Array.isArray(card.customTags)) card.customTags = [];
  const merged = _dedupeCustomTags([...(card.customTags || []), ...globalCustom]);
  if (merged.length !== (card.customTags || []).length || merged.some((t, i) => t !== (card.customTags || [])[i])) {
    card.customTags = merged;
    save('decks');
  }
  const ovTiers = _normalizeCustomTagTiers(ov.customTagTiers);
  for (const t of card.customTags || []) {
    const key = _tagTierKey(t);
    if (ovTiers[key]) _setCardCustomTagTier(card, t, ovTiers[key]);
  }
}

async function toggleDeckCardProtectedTagOverride(tag) {
  const t = _deckCardTagPickerTarget;
  if (!t) return;
  const card = _findCardForTagPicker(t.cardUid);
  let oracleId = t.oracleId;
  if (!oracleId && card) {
    oracleId = await _resolveOracleIdForCard(card);
    if (oracleId) t.oracleId = oracleId;
  }
  if (!oracleId) {
    showNotif('Could not resolve oracle id for tag override', true);
    return;
  }
  const defOn = t.defaultTags.has(tag);
  const forceOn = t.overrideAdd.has(tag);
  const forceOff = t.overrideRemove.has(tag);
  const wasOn = forceOn || (defOn && !forceOff);
  if (defOn) {
    if (!forceOn && !forceOff) t.overrideRemove.add(tag);
    else { t.overrideAdd.delete(tag); t.overrideRemove.delete(tag); }
  } else {
    if (!forceOn && !forceOff) t.overrideAdd.add(tag);
    else { t.overrideAdd.delete(tag); t.overrideRemove.delete(tag); }
  }
  if (t.overrideAdd.has(tag)) t.overrideRemove.delete(tag);
  const nowOn = t.overrideAdd.has(tag) || (defOn && !t.overrideRemove.has(tag));
  const addTags = [...t.overrideAdd].sort((a, b) => a.localeCompare(b));
  const removeTags = [...t.overrideRemove].sort((a, b) => a.localeCompare(b));
  // Optimistic: commit to the local override row + UI immediately; the queued
  // save persists in the background (no per-click network stall, no force
  // reload — the merge in loadTagOverrides keeps newer local rows anyway).
  const ovRow = _ensureTagOverrideRow(t.oracleId, card?.name);
  if (ovRow) {
    ovRow.addTags = addTags;
    ovRow.removeTags = removeTags;
    ovRow.updatedAt = Date.now();
  }
  void _queueGlobalCustomTagsSave(t.oracleId);
  const active = getActiveDeck();
  const activeSlot = active && getDeckCardByUid(active, t.cardUid);
  if (nowOn !== wasOn && activeSlot) recordDeckEvent(nowOn ? 'tag_add' : 'tag_remove', activeSlot, tag);
  renderTagOverridesList();
  renderTagSettingsSearchResults();
  if (active && syncDeckAutoRoleTags(active)) saveActiveDeck(active);
  if (active) renderActiveDeck();
  if (typeof patchOpenCardDetailMyTags === 'function') patchOpenCardDetailMyTags();
  if (typeof _loadCardDetailDefaultTags === 'function' && card) void _loadCardDetailDefaultTags(card);
  renderDeckCardTagPicker();
}

/**
 * Mark a Scryfall default tag (Discard, Ramp, …) as primary/secondary on a card. The
 * tag STAYS a default tag — the tier just adds teal/gold emphasis and turns the tag on
 * if it wasn't already present. Stored in the per-oracle override's customTagTiers, so
 * it can be applied independently to any card.
 *   click            → set the active filter's tier (primary/secondary); re-click clears it
 *   { cycleTier }    → flip primary↔secondary (right-click; only when a tier is set)
 */
async function toggleDeckCardDefaultTagTier(tag, opts = {}) {
  tag = String(tag || '').trim();
  const t = _deckCardTagPickerTarget;
  if (!t || !tag || tag === 'Commander' || !_isProtectedDeckTag(tag)) return;
  const card = _findCardForTagPicker(t.cardUid);
  if (!card) return;

  let oracleId = _normalizeTagOracleId(t.oracleId);
  if (!oracleId) {
    oracleId = _normalizeTagOracleId(await _resolveOracleIdForCard(card));
    if (oracleId) {
      t.oracleId = oracleId;
      card.oracleId = oracleId;
      const sid = String(card.scryfallId || '').trim().toLowerCase();
      if (sid) _scryOracleByPrintId.set(sid, oracleId);
    }
  }
  if (!oracleId) {
    showNotif('Could not resolve this card for tags — try again in a moment', true);
    return;
  }

  if (!_tagOverridesByOracleId.has(oracleId)) {
    _tagOverridesByOracleId.set(oracleId, { addTags: [], removeTags: [], customTags: [], customTagTiers: {}, updatedAt: Date.now(), cardName: card.name });
  }
  const ov = _tagOverridesByOracleId.get(oracleId);
  if (!ov.customTagTiers || typeof ov.customTagTiers !== 'object') ov.customTagTiers = {};
  if (!Array.isArray(ov.addTags)) ov.addTags = [];
  if (!Array.isArray(ov.removeTags)) ov.removeTags = [];

  const key = _tagTierKey(tag);
  const currentTier = ov.customTagTiers[key] || null;
  const present = t.overrideAdd.has(tag) || (t.defaultTags.has(tag) && !t.overrideRemove.has(tag));

  let nextTier;
  if (opts.cycleTier) {
    if (!currentTier) return;
    nextTier = currentTier === 'secondary' ? 'primary' : 'secondary';
  } else {
    const want = _tierForTagPickerAssign();
    nextTier = currentTier === want ? null : want;
  }

  if (nextTier) {
    ov.customTagTiers[key] = nextTier;
    // A tier is only visible if the tag is on — turn it on if it wasn't already.
    if (!present) { t.overrideRemove.delete(tag); t.overrideAdd.add(tag); }
  } else {
    delete ov.customTagTiers[key];
  }
  ov.addTags = [...t.overrideAdd].sort((a, b) => a.localeCompare(b));
  ov.removeTags = [...t.overrideRemove].sort((a, b) => a.localeCompare(b));
  ov.updatedAt = Date.now();
  if (!ov.cardName) ov.cardName = card.name;
  void _queueGlobalCustomTagsSave(oracleId);

  // Mirror the tier onto in-memory card copies so deck-list / inspector colors update.
  const applyTier = c => {
    if (!c) return;
    if (nextTier) _setCardCustomTagTier(c, tag, nextTier);
    else _removeCardCustomTagTier(c, tag);
  };
  applyTier(card);
  const collCard = (collection || []).find(c => _cardMatchesRef(c, t.cardUid));
  applyTier(collCard);
  const cardNameLower = (card.name || '').toLowerCase();
  [...decks, ...sharedDecks].forEach(d => {
    _deckAllZoneCards(d).forEach(c => {
      const cOid = String(c.oracleId || _scryOracleByPrintId.get(c.scryfallId || '') || '').toLowerCase();
      if ((oracleId && cOid === oracleId) || (c.name || '').toLowerCase() === cardNameLower) applyTier(c);
    });
  });

  if (collCard) save('collection');
  save('decks');
  renderDeckCardTagPicker();
  if (typeof _loadCardDetailMyTags === 'function') void _loadCardDetailMyTags(card);
  if (typeof _loadCardDetailDefaultTags === 'function') void _loadCardDetailDefaultTags(card);
  const active = getActiveDeck();
  if (active) {
    try { renderDeckList(active); }
    catch (e) { console.error('renderDeckList failed after default-tag tier change', e); }
  }
  showNotif(nextTier ? `"${tag}" set as ${nextTier} on this card` : `Cleared tier on "${tag}"`);
}

async function addAndAssignDeckTagFromPicker() {
  const input = document.getElementById('deckCardTagNewInput');
  const tag = normalizeDeckTagName(input?.value);
  if (!tag) return;
  const isShared = _deckCardTagPickerTarget?.ownerScope?.kind === 'shared';
  if (_isProtectedDeckTag(tag) && !_userDeckTagsUnion().includes(tag)) {
    if (input) input.value = '';
    try { await toggleDeckCardProtectedTagOverride(tag); }
    catch (e) { console.error('toggleDeckCardProtectedTagOverride failed', e); showNotif(e?.message || 'Could not assign tag', true); }
    return;
  }
  // In shared scope a new tag belongs to the owner's deck only — keep it out of your catalog.
  if (!isShared && !_userDeckTagsUnion().includes(tag)) {
    _ensureUserTagInCatalog(tag);
    save('prefs');
  }
  if (input) input.value = '';
  // Don't swallow failures: a thrown error here used to vanish (fire-and-forget),
  // leaving the tag saved but no chip rendered and no feedback to the user.
  try {
    await toggleDeckCardCustomTag(tag);
  } catch (e) {
    console.error('toggleDeckCardCustomTag failed', e);
    showNotif(e?.message || 'Could not assign tag', true);
  }
}

/** Mainboard cards only — planned-add ghosts in a group must not inflate the header count. */
function _deckGroupCardCount(cards) {
  return (cards || []).reduce((s, c) => s + (c._plannedAdd ? 0 : (c.qty || 1)), 0);
}

/** Collapse duplicate mainboard rows (stale JSON blob + deck_cards drift on one client). */
function _dedupeDeckMainboardCards(deck) {
  if (!deck?.cards?.length) return false;
  const byKey = new Map();
  for (const c of deck.cards) {
    const inv = getCardInventoryKey(c);
    const key = (c.isCommander ? 'cmd:' : 'card:') + inv;
    const prev = byKey.get(key);
    if (prev) {
      prev.qty = (prev.qty || 1) + (c.qty || 1);
    } else {
      byKey.set(key, c);
    }
  }
  const next = [...byKey.values()];
  const changed = next.length !== deck.cards.length
    || next.some((c, i) => c !== deck.cards[i]);
  if (changed) deck.cards = next;
  return changed;
}

/**
 * A readable name for a colour group. Presets keep the name they were given;
 * anything hand-picked is named by the nearest hue band, so "Teal" and a
 * slightly different teal group together rather than as two hex strings.
 */
function _cardColorGroupLabel(hex) {
  const preset = (typeof CARD_COLOR_PRESETS !== 'undefined' ? CARD_COLOR_PRESETS : [])
    .find(p => p.hex === hex);
  if (preset) return preset.name;
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return max > 0.6 ? 'White' : max > 0.25 ? 'Grey' : 'Black';
  let hue = 0;
  if (max === r) hue = 60 * (((g - b) / d) % 6);
  else if (max === g) hue = 60 * ((b - r) / d + 2);
  else hue = 60 * ((r - g) / d + 4);
  hue = (hue + 360) % 360;
  const bands = [[15, 'Red'], [45, 'Orange'], [70, 'Gold'], [160, 'Green'],
    [200, 'Teal'], [255, 'Blue'], [290, 'Violet'], [335, 'Pink'], [360, 'Red']];
  return (bands.find(([to]) => hue < to) || bands[bands.length - 1])[1];
}

function _buildDeckGroups(cards, groupBy) {
  // Commander always gets its own group regardless of sort mode
  const commanderCards = cards.filter(c => c.isCommander);
  const rest = cards.filter(c => !c.isCommander);
  const withCommander = g => commanderCards.length ? { Commander: commanderCards, ...g } : g;

  if (groupBy === 'subtype') {
    const groups = {};
    rest.forEach(c => {
      const key = _deckCardSubtypeGroup(c);
      if (!groups[key]) groups[key] = [];
      groups[key].push(c);
    });
    const ordered = {};
    Object.keys(groups).sort((a, b) => {
      if (a === 'Land') return 1;
      if (b === 'Land') return -1;
      return a.localeCompare(b);
    }).forEach(k => { ordered[k] = groups[k]; });
    return withCommander(ordered);
  }
  if (_isTagGroupByMode(groupBy)) {
    const leftover = _deckTagGroupLeftoverLabel(groupBy);
    const groups = { [leftover]: [] };
    rest.forEach(c => {
      const tags = _tagsOnCardForGroupTier(c, groupBy);
      if (!tags.length) { groups[leftover].push(c); return; }
      const seenTagKeys = new Set();
      tags.forEach(t => {
        const tagKey = _tagTierKey(t);
        if (!tagKey || seenTagKeys.has(tagKey)) return;
        seenTagKeys.add(tagKey);
        const label = normalizeDeckTagName(t) || t;
        if (!groups[label]) groups[label] = [];
        groups[label].push(c);
      });
    });
    const ordered = {};
    Object.keys(groups).sort(_compareDeckTagGroupKeys).forEach(k => { if (groups[k].length) ordered[k] = groups[k]; });
    return withCommander(ordered);
  }
  if (groupBy === 'coloring') {
    const groups = new Map();
    rest.forEach(c => {
      const hex = typeof cardColorHex === 'function' ? cardColorHex(c) : null;
      const label = hex ? _cardColorGroupLabel(hex) : 'Uncoloured';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(c);
    });
    const ordered = {};
    [...groups.keys()]
      .sort((x, y) => {
        if (x === 'Uncoloured') return 1;
        if (y === 'Uncoloured') return -1;
        return _deckCardColorSortKey(groups.get(x)[0]) - _deckCardColorSortKey(groups.get(y)[0]);
      })
      .forEach(k => { ordered[k] = groups.get(k); });
    return withCommander(ordered);
  }
  if (groupBy === 'color') {
    const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
    const groups = { White: [], Blue: [], Black: [], Red: [], Green: [], Multicolor: [], Colorless: [] };
    rest.forEach(c => {
      const ci = c.colorIdentity || c.colors || [];
      if (ci.length === 0) groups.Colorless.push(c);
      else if (ci.length > 1) groups.Multicolor.push(c);
      else groups[COLOR_NAMES[ci[0]] || 'Colorless'].push(c);
    });
    return withCommander(groups);
  }
  if (groupBy === 'cmc') {
    const raw = {};
    rest.forEach(c => {
      const key = c.type?.toLowerCase().includes('land') ? 'Land' : `${Math.round(c.cmc || 0)}`;
      if (!raw[key]) raw[key] = [];
      raw[key].push(c);
    });
    const sorted = {};
    Object.keys(raw).sort((a, b) => {
      if (a === 'Land') return 1; if (b === 'Land') return -1;
      return parseInt(a) - parseInt(b);
    }).forEach(k => sorted[k === 'Land' ? 'Land' : `${k} MV`] = raw[k]);
    return withCommander(sorted);
  }
  if (groupBy === 'architecture') {
    const byKey = new Map();
    for (const c of rest) {
      const k = architectureCardKey(c);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(c);
    }
    const seen = new Set();
    const ordered = {};
    const buckets = typeof architectureGroupBuckets === 'function'
      ? architectureGroupBuckets(_archGroupModel)
      : [];
    for (const b of buckets) {
      const cards = [];
      for (const k of b.keys) {
        const list = byKey.get(k);
        if (!list) continue;
        seen.add(k);
        cards.push(...list);
      }
      if (cards.length) ordered[b.label] = cards;
    }
    // Cards the model never saw (planned adds, maybe board) — Unassigned.
    const leftover = [];
    for (const [k, list] of byKey) {
      if (!seen.has(k)) leftover.push(...list);
    }
    if (leftover.length) {
      if (ordered.Unassigned) ordered.Unassigned.push(...leftover);
      else ordered.Unassigned = leftover;
    }
    return withCommander(ordered);
  }
  // Default: type
  const groups = { Creatures: [], Instants: [], Sorceries: [], Artifacts: [], Enchantments: [], Planeswalkers: [], Lands: [], Other: [] };
  rest.forEach(c => {
    const t = _typeLineOfDeckCard(c).toLowerCase();
    if (t.includes('creature'))          groups.Creatures.push(c);
    else if (t.includes('instant'))      groups.Instants.push(c);
    else if (t.includes('sorcery'))      groups.Sorceries.push(c);
    else if (t.includes('artifact'))     groups.Artifacts.push(c);
    else if (t.includes('enchantment'))  groups.Enchantments.push(c);
    else if (t.includes('planeswalker')) groups.Planeswalkers.push(c);
    else if (t.includes('land'))         groups.Lands.push(c);
    else                                 groups.Other.push(c);
  });
  return withCommander(groups);
}

// Precomputed ownership maps — rebuilt before each stacked render
let _ownedByUid  = {}; // scryfallId+foil key → collection card
let _ownedByName = {}; // lowercase name     → collection card (any printing/foil)

function isDeckOwnershipEnabled() {
  // Somebody else's deck, opened read-only: shading each card against a
  // collection says nothing useful about a list you are only reading — and the
  // owner's collection is not ours to ask for, so every card came out grey.
  // Copy it to your decks and the shading comes back on your own copy.
  if (typeof activeDeckIsPublicView === 'function' && activeDeckIsPublicView()) return false;
  return deckOwnershipEnabled !== false;
}

/** When collaborating on a shared deck, ownership/suggestions use the deck owner's collection. */
function _useOwnerCollectionForOwnership() {
  if (!isDeckOwnershipEnabled()) return false;
  if (typeof activeDeckIsShared === 'undefined' || !activeDeckIsShared) return false;
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  return !!(deck?.ownerId);
}

function _ownershipCollection() {
  if (!_useOwnerCollectionForOwnership()) return collection;
  if (typeof getDeckOwnerCollectionCards === 'function') {
    const ownerCards = getDeckOwnerCollectionCards();
    if (ownerCards.length) return ownerCards;
  }
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck?.ownerId && typeof sharedCollections !== 'undefined') {
    const sc = sharedCollections.find(s => Number(s.ownerId) === Number(deck.ownerId));
    if (sc?.cards?.length) return sc.cards;
  }
  // Shared deck, but the owner's collection isn't loaded yet (or the fetch failed).
  // Do NOT fall back to the viewer's own collection — that would mark cards "owned"
  // based on the wrong person, showing them full-color instead of grayed. Treat as
  // empty (everything unowned) until loadDeckOwnerCollectionLookup() resolves and
  // triggers a re-render. See renderActiveDeck's shared-deck branch.
  return [];
}

function _ownershipCollectionLabel() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (_useOwnerCollectionForOwnership() && deck?.ownerEmail) {
    return `${deck.ownerEmail.split('@')[0]}'s collection`;
  }
  return 'your collection';
}

function _deckByIdForOwnership(deckId) {
  if (!deckId) return null;
  return decks.find(d => d.id === deckId)
    || (typeof sharedDecks !== 'undefined' ? sharedDecks.find(d => d.id === deckId) : null);
}

/**
 * Collapse a basic land held in both finishes into one tile.
 *
 * The deck stores a foil and a non-foil copy as separate entries, so a deck with
 * both showed the same Island twice — two identical images differing only by a
 * flag. Basics are fungible, so the list shows one tile with the combined count
 * and the inspector still reports the real Non-foil / Foil split.
 *
 * Display only: these are copies, the deck's own entries are untouched. Scoped
 * to one printing — a different art or set is a different thing to look at — and
 * to real cards, so planned adds keep their own tiles.
 */
function _mergeBasicLandFinishes(cards) {
  if (!Array.isArray(cards) || cards.length < 2) return cards;
  const byPrinting = new Map();
  const out = [];
  for (const c of cards) {
    const mergeable = c && c.scryfallId && !c._plannedAdd && BASIC_LANDS.has(c.name);
    if (!mergeable) { out.push(c); continue; }
    const key = String(c.scryfallId);
    const seen = byPrinting.get(key);
    if (!seen) {
      const copy = { ...c };
      byPrinting.set(key, copy);
      out.push(copy);
      continue;
    }
    // The non-foil copy is the one to show, so a merged pair does not shimmer.
    const total = (seen.qty || 1) + (c.qty || 1);
    if (seen.foil && !c.foil) Object.assign(seen, c);
    seen.qty = total;
  }
  return out;
}

function getCardInventoryKey(card) {
  if (!card) return '';
  if (card.uid) return card.uid;
  if (card.scryfallId) return card.scryfallId + (card.foil ? '_f' : '_n');
  return (card.name || '').toLowerCase() + (card.foil ? '_f' : '_n');
}

/** Normalize card names for cut/add matching (DFC face, spacing). */
function _deckCardNameKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').split(' // ')[0].trim();
}

/** Match a planning slot to a mainboard/extra card — uid, scryfall id, or name. */
function _deckCardMatchesSlot(slot, card) {
  if (!slot || !card) return false;
  const a = getCardInventoryKey(slot);
  const b = getCardInventoryKey(card);
  if (a && b && a === b) return true;
  const stripFoil = k => (k || '').replace(/_[fn]$/, '');
  if (slot.scryfallId && card.scryfallId && slot.scryfallId === card.scryfallId) return true;
  if (stripFoil(a) && stripFoil(b) && stripFoil(a) === stripFoil(b)) return true;
  const sn = _deckCardNameKey(slot.name);
  const cn = _deckCardNameKey(card.name);
  return !!(sn && cn && sn === cn);
}

function _deckZoneSlotMatches(slot, card) {
  if (!slot || !card) return false;
  if (getCardInventoryKey(slot) === getCardInventoryKey(card)) return true;
  return _deckCardMatchesSlot(slot, card);
}

function _deckCardDragKey(card) {
  return getCardInventoryKey(card) || '';
}

function getCollectionOwnedQtyForKey(cardKey) {
  if (!cardKey) return 0;
  return _ownershipCollection()
    .filter(c => getCardInventoryKey(c) === cardKey)
    .reduce((sum, c) => sum + (c.qty || 1), 0);
}

function _allocatedQtyInDeck(deck, cardKey) {
  if (!deck || !cardKey) return 0;
  const main = (deck.cards || [])
    .filter(c => getCardInventoryKey(c) === cardKey)
    .reduce((inner, c) => inner + (c.qty || 1), 0);
  const extra = _deckExtraPoolsForAlloc(deck)
    .filter(c => getCardInventoryKey(c) === cardKey)
    .reduce((inner, c) => inner + (c.qty || 1), 0);
  return main + extra;
}

function getAllocatedDeckQtyForKey(cardKey, excludeDeckId = null) {
  if (!cardKey) return 0;
  if (_useOwnerCollectionForOwnership()) {
    const deck = getActiveDeck();
    if (!deck) return 0;
    if (excludeDeckId && deck.id === excludeDeckId) return 0;
    return _allocatedQtyInDeck(deck, cardKey);
  }
  return decks.reduce((sum, deck) => {
    if (excludeDeckId && deck.id === excludeDeckId) return sum;
    return sum + _allocatedQtyInDeck(deck, cardKey);
  }, 0)
    + (typeof sharedDecks !== 'undefined' ? sharedDecks : []).reduce((sum, deck) => {
      if (excludeDeckId && deck.id === excludeDeckId) return sum;
      return sum + _allocatedQtyInDeck(deck, cardKey);
    }, 0);
}

function getAvailableCollectionQtyForCard(card, excludeDeckId = null) {
  const cardKey = getCardInventoryKey(card);
  const owned = getCollectionOwnedQtyForKey(cardKey);
  const allocated = getAllocatedDeckQtyForKey(cardKey, excludeDeckId);
  return Math.max(0, owned - allocated);
}

function findDeckCardSlot(deck, card) {
  const key = getCardInventoryKey(card);
  return (deck?.cards || []).find(c => getCardInventoryKey(c) === key);
}

function getDeckAllocationsForCard(card, excludeDeckId = null) {
  const key = getCardInventoryKey(card);
  if (!key) return [];
  const pool = _useOwnerCollectionForOwnership()
    ? (typeof sharedDecks !== 'undefined' ? sharedDecks : [])
    : [...decks, ...(typeof sharedDecks !== 'undefined' ? sharedDecks : [])];
  return pool
    .filter(d => !excludeDeckId || d.id !== excludeDeckId)
    .map(d => {
      const qty = _allocatedQtyInDeck(d, key);
      return qty > 0 ? { deckId: d.id, deckName: d.name, qty } : null;
    })
    .filter(Boolean);
}

function getInventoryBreakdown(card, currentDeckId = null) {
  const key = getCardInventoryKey(card);
  const owned = getCollectionOwnedQtyForKey(key);
  const deckId = currentDeckId || getActiveDeck()?.id || null;
  const usedInCurrent = deckId ? _allocatedQtyInDeck(_deckByIdForOwnership(deckId), key) : 0;
  if (_useOwnerCollectionForOwnership()) {
    const available = Math.max(0, owned - usedInCurrent);
    return {
      owned,
      usedTotal: usedInCurrent,
      usedInCurrent,
      usedInOther: 0,
      available,
    };
  }
  const usedTotal = getAllocatedDeckQtyForKey(key);
  const usedInOther = Math.max(0, usedTotal - usedInCurrent);
  const available = Math.max(0, owned - usedTotal);
  return { owned, usedTotal, usedInCurrent, usedInOther, available };
}

/** Qty of this printing (inventory key) on the active deck’s maybe board — for mainboard hints. */
function _maybeBoardQtyForDeckSlot(sideboard, cardKey) {
  if (!cardKey || !sideboard?.length) return 0;
  return sideboard
    .filter(c => getCardInventoryKey(c) === cardKey)
    .reduce((s, c) => s + (c.qty || 1), 0);
}

/** Total maybe-board qty for this card name (any printing in that zone). */
function _maybeBoardQtyForCardName(deck, name) {
  const n = (name || '').toLowerCase();
  if (!n) return 0;
  return _deckMaybeBoard(deck)
    .filter(c => (c.name || '').toLowerCase() === n)
    .reduce((s, c) => s + (c.qty || 1), 0);
}

function _matchSideboardQtyForDeckSlot(pool, cardKey) {
  if (!cardKey || !pool?.length) return 0;
  return pool
    .filter(c => getCardInventoryKey(c) === cardKey)
    .reduce((s, c) => s + (c.qty || 1), 0);
}

function _matchSideboardQtyForCardName(deck, name) {
  const n = (name || '').toLowerCase();
  if (!n || !_deckMatchSideboardEnabled(deck)) return 0;
  return _deckMatchSideboard(deck)
    .filter(c => (c.name || '').toLowerCase() === n)
    .reduce((s, c) => s + (c.qty || 1), 0);
}

function _rebuildOwnershipMaps() {
  _ownedByUid  = {};
  _ownedByName = {};
  _ownershipCollection().forEach(c => {
    // Skip zero-qty rows — they're not effectively owned and would mark a card
    // as owned (full-color) even though it's gone from the collection. Missing/NaN
    // qty is treated as owned (legacy rows predate the qty field).
    const q = Number(c.qty);
    if (Number.isFinite(q) && q < 1) return;
    const uidKey = getCardInventoryKey(c);
    if (uidKey) _ownedByUid[uidKey] = _ownedByUid[uidKey] || c;
    const nameKey = (c.name || '').toLowerCase();
    if (nameKey && !_ownedByName[nameKey]) _ownedByName[nameKey] = c;
  });
}

/** Ownership status for a deck card against the prebuilt ownership maps. Call _rebuildOwnershipMaps() first. */
function _deckCardOwnership(c) {
  const ownershipOn = isDeckOwnershipEnabled();
  if (!ownershipOn) return { ownershipOn: false, owned: null, ownedByName: null, notOwned: false, foilMismatch: false, printingMismatch: false };
  const sid = c && c.scryfallId ? String(c.scryfallId) : '';
  // Printing-strict: the slot counts as "owned" (full color) only if you own THIS exact
  // printing — either finish. Owning a different printing of the same card does NOT count;
  // it grays out (matching the inspector, which is also printing-specific).
  const ownedThisPrinting = sid
    ? (_ownedByUid[sid + '_n'] || _ownedByUid[sid + '_f'] || null)
    : (_ownedByUid[getCardInventoryKey(c)] || null);
  // Any printing by name — only used to tell "own a different printing" apart from
  // "don't own it at all" for the badge.
  const ownedByName = _ownedByName[(c.name || '').toLowerCase()] || null;
  const owned = ownedThisPrinting;
  const foilMismatch     = !!ownedThisPrinting && (!!ownedThisPrinting.foil !== !!c.foil);
  const printingMismatch = !ownedThisPrinting && !!ownedByName;
  return { ownershipOn, owned, ownedByName, notOwned: !owned, foilMismatch, printingMismatch };
}

/** Small "unowned" / "own foil" pill for list-view rows (grid tiles use _stackTile badges instead). */
function _deckRowOwnershipChipHtml(own) {
  if (!own || !own.ownershipOn) return '';
  if (own.printingMismatch) {
    return `<span class="deck-not-owned-chip" title="You own a different printing, not this one">other printing</span>`;
  }
  if (own.notOwned) {
    return `<span class="deck-not-owned-chip" title="Not in ${_ownershipCollectionLabel()}">unowned</span>`;
  }
  if (own.foilMismatch) {
    return `<span class="deck-foil-mismatch-chip" title="You own a different finish">${own.owned?.foil ? 'own foil' : 'own non-foil'}</span>`;
  }
  return '';
}

/**
 * Stack-tile art source: the Scryfall `small` file (146px, ~12KB) when the
 * tile renders at or below small's own resolution, `normal` (~100KB) above it.
 * Every tile served normal regardless of size — an ~8x bandwidth/decode tax on
 * compact stacks, and small is usually already cached from the collection grid
 * (same URL). tileWidthPx unknown/0 keeps the old normal-first behavior.
 */
function _stackTileImgSrc(c, tileWidthPx) {
  const cap = typeof cardImgCapNormal === 'function' ? cardImgCapNormal : (u => u);
  const small = cap(c.image || '');
  const big = cap(c.imageLarge
    || (c.scryfallId ? `https://cards.scryfall.io/normal/front/${c.scryfallId[0]}/${c.scryfallId[1]}/${c.scryfallId}.jpg` : ''));
  if (!small || !big) return big || small;
  const dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio > 0) ? devicePixelRatio : 1;
  const need = (Number(tileWidthPx) || 0) * dpr;
  return need > 0 && need <= 150 ? small : big;
}

function _stackTile(c, zone = 'main', poolHints = null) {
  const qty = c.qty || 1;
  const cardKey = getCardInventoryKey(c);
  const nameKey = String(c.name || '').trim().toLowerCase();
  const isExtra = zone !== 'main';
  const img = _stackTileImgSrc(c, typeof deckCardSize === 'number' ? deckCardSize : 0);
  const safeName = c.name.replace(/"/g, '&quot;');

  const { ownershipOn, owned, notOwned, foilMismatch, printingMismatch } = _deckCardOwnership(c);
  const imgStyle = notOwned ? 'filter:grayscale(82%) brightness(0.8) contrast(0.9)' : '';

  // Ownership badge
  let ownerBadge = '';
  if (ownershipOn && printingMismatch) {
    ownerBadge = `<div class="stack-not-owned" title="You own a different printing, not this one">other printing</div>`;
  } else if (ownershipOn && notOwned) {
    ownerBadge = `<div class="stack-not-owned">✗ unowned</div>`;
  } else if (ownershipOn && foilMismatch) {
    ownerBadge = `<div class="stack-foil-mismatch">${owned.foil ? '✦ own foil' : 'own non-foil'}</div>`;
  }

  const mbPoolQty = zone === 'main' && poolHints?.mb
    ? _maybeBoardQtyForDeckSlot(poolHints.mb, cardKey)
    : 0;
  const sbPoolQty = zone === 'main' && poolHints?.sb
    ? _matchSideboardQtyForDeckSlot(poolHints.sb, cardKey)
    : 0;
  const mbPoolBadge = mbPoolQty > 0
    ? `<div class="stack-mb-pool" title="Same printing on maybe board">MB ×${mbPoolQty}</div>`
    : '';
  const sbPoolBadge = sbPoolQty > 0
    ? `<div class="stack-sb-pool" title="Same printing on sideboard">SB ×${sbPoolQty}</div>`
    : '';
  const isPlannedAdd = !!c._plannedAdd;
  const cutQty = zone === 'main' && !isPlannedAdd && poolHints?.cuts
    ? _plannedCutQtyForDeckSlot(poolHints.cuts, cardKey, c)
    : 0;
  const cutBadge = cutQty > 0 || zone === 'cut'
    ? `<div class="stack-cut-flag" role="img" aria-label="Planned cut" title="Planned cut${(zone === 'main' && cutQty > 0 && qty > 1) ? ` (${cutQty} of ${qty})` : ''} — still in the deck">${_SWAP_CUT_ICON}</div>`
    : '';
  const addBadge = isPlannedAdd || zone === 'add'
    ? `<div class="stack-add-flag" role="img" aria-label="Planned add" title="Planned add — not counted in the deck">${_SWAP_ADD_ICON}</div>`
    : '';
  // The user's own colour, in the corner opposite the add/cut wedge.
  const colorHex = typeof cardColorHex === 'function' ? cardColorHex(c) : null;
  const colorFlag = colorHex
    ? `<div class="stack-color-flag" style="--cf:${colorHex}" role="img" aria-label="Coloured ${escapeHtml(colorHex)}" title="Coloured ${escapeHtml(colorHex)}"></div>`
    : '';
  const swapCls = (cutQty > 0 || zone === 'cut') ? ' is-planned-cut' : (isPlannedAdd || zone === 'add') ? ' is-planned-add' : '';

  const isGameChanger = typeof isGameChangerCard === 'function' && isGameChangerCard(c);
  const gcBadge = isGameChanger
    ? `<div class="stack-game-changer" title="Commander game changer">GC</div>`
    : '';

  const tagBadge = _defaultTagBadgeHtml(c, { variant: 'corner' });

  const dragKey = _deckCardDragKey(c).replace(/"/g, '&quot;');

  // Nothing that changes the deck is drawn on somebody else's: no remove, no
  // printing swap, no zone moves. The handlers below refuse too — this is so the
  // card does not offer what it will not do.
  const canEditTile = typeof canEditActiveDeck !== 'function' || canEditActiveDeck();
  const swapBtns = !canEditTile ? '' : zone === 'cut'
    ? `<button class="stack-swap stack-swap--keep" draggable="false" data-uid="${dragKey}" data-swap-zone="cut" data-swap-action="keep" title="Remove the cut marker — the card stays in the deck">Keep</button>` +
      `<button class="stack-swap stack-swap--cut" draggable="false" data-uid="${dragKey}" data-swap-zone="cut" data-swap-action="commit" title="Remove this card from the deck now">→ Cut</button>`
    : zone === 'add'
    ? `<button class="stack-swap" draggable="false" data-uid="${dragKey}" data-swap-zone="add" title="Move into the deck now">→ Main</button>`
    : isExtra
    ? `<button class="stack-swap" draggable="false" data-uid="${dragKey}" data-swap-zone="${zone}" title="Move to mainboard">→ Main</button>`
    : `${poolHints?.sbEnabled ? `<button class="stack-swap stack-swap--sb" draggable="false" data-uid="${dragKey}" data-swap-zone="sb" title="Move to sideboard">→ SB</button>` : ''}` +
      `<button class="stack-swap stack-swap--mb" draggable="false" data-uid="${dragKey}" data-swap-zone="mb" title="Move to maybe board">→ MB</button>`;

  const validCls = _deckCardValidationClass(c, poolHints?.validationErrorNames);
  return `
    <div class="deck-stack-card deck-zone-draggable${notOwned ? ' not-owned' : ''}${isGameChanger ? ' is-game-changer' : ''}${validCls}${swapCls}" data-uid="${dragKey}" data-zone="${isPlannedAdd ? 'add' : zone}" data-sid="${c.scryfallId || ''}" data-name="${safeName}" data-card-key="${cardKey}" data-card-name-key="${nameKey.replace(/"/g, '&quot;')}" onpointerdown="_deckZoneCardPointerDown(event)">
      <div class="stack-wrap">
        ${img
          ? `<img src="${escapeHtml(img)}" draggable="false" class="stack-main${c.isCommander ? ' is-commander' : ''}${imgFadeLoadedCls(img) ? ' loaded' : ''}" alt="${escapeHtml(c.name)}" loading="${imgFadeLoadingAttr(img)}" decoding="async" onload="this.classList.add('loaded');imgFadeSeenMark(this)" onerror="this.classList.add('loaded')" style="${imgStyle}">`
          : `<div class="stack-main stack-face-fallback${c.isCommander ? ' is-commander' : ''}"
               style="aspect-ratio:0.715;background:var(--bg4);display:flex;align-items:center;justify-content:center;color:var(--text3);padding:4px;text-align:center;${imgStyle}">${escapeHtml(c.name)}</div>`}
        <div class="stack-qty">×${qty}</div>
        ${tagBadge}
        ${gcBadge}
        ${mbPoolBadge}
        ${sbPoolBadge}
        ${colorFlag}
        ${cutBadge}
        ${addBadge}
        ${ownerBadge}
        ${canEditTile ? `<button class="stack-remove" draggable="false" data-uid="${dragKey}" data-zone="${isPlannedAdd ? 'add' : zone}" title="Remove">✕</button>
        <button class="stack-version" draggable="false" title="Change printing" aria-label="Change printing"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:11px;height:11px"><path d="M13 8a5 5 0 0 1-8.6 3.5"/><path d="M3 8a5 5 0 0 1 8.6-3.5"/><path d="M11.6 1.8v2.7H8.9"/><path d="M4.4 14.2v-2.7h2.7"/></svg></button>` : ''}
        ${swapBtns}
      </div>
      <div class="stack-name" style="${notOwned ? 'color:var(--text3);opacity:0.6' : ''}">${escapeHtml(c.name)}</div>
    </div>`;
}

let _deckDragZone = null;
let _deckPointerDrag = null;
let _deckSuppressClick = false;
let _deckTagLinkHoverRef = null;

const _DECK_PTR_OPTS = { passive: false, capture: true };

function _clearDeckTagLinkedHighlight(el) {
  if (!el) return;
  el.querySelectorAll('.tag-group-linked,.tag-group-source').forEach(node => {
    node.classList.remove('tag-group-linked');
    node.classList.remove('tag-group-source');
  });
  _deckTagLinkHoverRef = null;
}

/** Architecture rows often have only data-card-name-key; empty cardKey must not count as a match. */
function _deckTagLinkSameCard(from, to) {
  if (!from || !to) return false;
  const fromKey = String(from.dataset.cardKey || '');
  const toKey = String(to.dataset.cardKey || '');
  if (fromKey && toKey && fromKey === toKey) return true;
  const fromName = String(from.dataset.cardNameKey || '');
  const toName = String(to.dataset.cardNameKey || '');
  return !!(fromName && toName && fromName === toName);
}

function _setDeckTagLinkedHighlight(el, key, nameKey, sourceEl) {
  if (_archHoverChromeLocked()) return;
  if (!el || (!key && !nameKey)) return;
  const ref = `${key || ''}::${nameKey || ''}`;
  if (_deckTagLinkHoverRef === ref) return;
  _clearDeckTagLinkedHighlight(el);
  _deckTagLinkHoverRef = ref;
  const nodes = el.querySelectorAll('.deck-card-row[data-card-key], .deck-stack-card[data-card-key], .deck-card-row[data-card-name-key], .deck-stack-card[data-card-name-key]');
  nodes.forEach(node => {
    const nodeKey = String(node.dataset.cardKey || '');
    const nodeName = String(node.dataset.cardNameKey || '');
    const keyMatch = !!key && nodeKey === key;
    const nameMatch = !!nameKey && nodeName === nameKey;
    if (keyMatch || nameMatch) node.classList.add('tag-group-linked');
  });
  if (sourceEl) sourceEl.classList.add('tag-group-source');
}

function _bindDeckTagGroupHoverLinking(el, enabled) {
  if (!el) return;
  el.onmouseover = null;
  el.onmouseout = null;
  el.onfocusin = null;
  el.onfocusout = null;
  _clearDeckTagLinkedHighlight(el);
  if (!enabled) return;
  const pickRow = target => target?.closest('.deck-card-row[data-card-key], .deck-stack-card[data-card-key], .deck-card-row[data-card-name-key], .deck-stack-card[data-card-name-key]');
  el.onmouseover = e => {
    if (_archHoverChromeLocked()) return;
    const row = pickRow(e.target);
    if (!row || !el.contains(row)) return;
    const key = row.dataset.cardKey || '';
    const nameKey = row.dataset.cardNameKey || '';
    if (!key && !nameKey) return;
    _setDeckTagLinkedHighlight(el, key, nameKey, row);
  };
  el.onmouseout = e => {
    const from = pickRow(e.target);
    if (!from) return;
    const to = pickRow(e.relatedTarget);
    if (_deckTagLinkSameCard(from, to)) return;
    _clearDeckTagLinkedHighlight(el);
  };
  el.onfocusin = e => {
    if (_archHoverChromeLocked()) return;
    const row = pickRow(e.target);
    if (!row || !el.contains(row)) return;
    const key = row.dataset.cardKey || '';
    const nameKey = row.dataset.cardNameKey || '';
    if (!key && !nameKey) return;
    _setDeckTagLinkedHighlight(el, key, nameKey, row);
  };
  el.onfocusout = e => {
    const to = pickRow(e.relatedTarget);
    if (to) return;
    _clearDeckTagLinkedHighlight(el);
  };
}

/** Hovering a card in the Adds/Cuts zones emphasizes its counterpart(s) in the deck list — always on, unlike tag-group linking. */
function _bindSwapZoneHoverLinking(el, enabled) {
  if (!el) return;
  el.onpointerover = null;
  el.onpointerout = null;
  if (!enabled) return;
  const pickRow = target => target?.closest?.('.deck-card-row[data-zone], .deck-stack-card[data-zone]');
  const isSwapZone = row => row?.dataset?.zone === 'add' || row?.dataset?.zone === 'cut';
  el.onpointerover = e => {
    const row = pickRow(e.target);
    if (!row || !el.contains(row) || !isSwapZone(row)) return;
    const key = row.dataset.cardKey || '';
    const nameKey = row.dataset.cardNameKey || '';
    if (!key && !nameKey) return;
    _setDeckTagLinkedHighlight(el, key, nameKey, row);
  };
  el.onpointerout = e => {
    const from = pickRow(e.target);
    if (!from || !isSwapZone(from)) return;
    const to = pickRow(e.relatedTarget);
    if (_deckTagLinkSameCard(from, to)) return;
    _clearDeckTagLinkedHighlight(el);
  };
}

function _clearDeckStackPeek(root, keep) {
  if (!root) return;
  root.querySelectorAll('.deck-stack-card.is-stack-peek').forEach(n => {
    if (n !== keep) n.classList.remove('is-stack-peek');
  });
}

function _deckStackPeekCardFromEvent(e, root) {
  const card = e.target?.closest?.('.deck-stack-card');
  if (!card || !root?.contains(card)) return null;
  return card;
}

function _onDeckStackPeekOver(e) {
  if (_archHoverChromeLocked()) return;
  const root = e.currentTarget;
  if (root.classList.contains('is-arch-dragging')) return;
  const card = _deckStackPeekCardFromEvent(e, root);
  if (!card) return;
  if (card.classList.contains('is-stack-peek')) return;
  _clearDeckStackPeek(root, card);
  card.classList.add('is-stack-peek');
}

function _onDeckStackPeekDown(e) {
  if (_archHoverChromeLocked()) return;
  const root = e.currentTarget;
  if (root.classList.contains('is-arch-dragging')) return;
  const card = _deckStackPeekCardFromEvent(e, root);
  _clearDeckStackPeek(root, card);
  if (card) card.classList.add('is-stack-peek');
}

function _onDeckStackPeekOut(e) {
  if (typeof _deckIsPhone === 'function' && _deckIsPhone()) return;
  const root = e.currentTarget;
  const fromCard = e.target?.closest?.('.deck-stack-card');
  if (!fromCard || !root.contains(fromCard)) return;
  const toCard = e.relatedTarget?.closest?.('.deck-stack-card');
  if (toCard && root.contains(toCard)) return;
  fromCard.classList.remove('is-stack-peek');
}

/** Extra-zone (and mainboard) stacks: sticky peek class so tap/click lifts a card
 *  the same way :hover does on the mainboard. Bound once on #deckCardList. */
/**
 * Let the art you are actually looking at start downloading first.
 * Every card image renders loading="lazy" on a deck's first visit
 * (imgFadeLoadingAttr only returns eager for art already seen this session), and
 * a lazy image does not fetch until the browser has laid out and decided it is
 * visible — so the cards on screen were the last to request. Promote the ones in
 * or just past the viewport; everything further down stays lazy.
 * Reads every rect before writing any attribute, so this is one layout pass, not
 * one per image.
 */
function _prioritizeVisibleDeckArt(el) {
  if (!el) return;
  const limit = (window.innerHeight || 800) * 1.25;
  const imgs = [...el.querySelectorAll('img.stack-main[loading="lazy"]')];
  if (!imgs.length) return;
  const near = imgs.filter(im => im.getBoundingClientRect().top <= limit);
  for (const im of near) {
    im.setAttribute('fetchpriority', 'high');
    im.setAttribute('loading', 'eager');
  }
}

function _bindDeckStackPeek(el) {
  if (!el || el.dataset.stackPeekBound === '1') return;
  el.dataset.stackPeekBound = '1';
  el.addEventListener('pointerover', _onDeckStackPeekOver);
  el.addEventListener('pointerdown', _onDeckStackPeekDown, true);
  el.addEventListener('focusin', _onDeckStackPeekOver);
  el.addEventListener('pointerout', _onDeckStackPeekOut);
}

function _deckZoneSectionEl(root, zone) {
  if (!root || !zone) return null;
  return root.querySelector(`.deck-extra-zone-section[data-zone="${zone}"]`);
}

function _deckIsMainboardDropTarget(target) {
  if (!target) return false;
  if (target.closest('.deck-stack-card[data-zone="main"], .deck-card-row[data-zone="main"], .deck-list-group-head--main')) return true;
  if (target.closest('.deck-mainboard-area--cards, .deck-mainboard-area, .deck-stack-column, .deck-stack-group, .deck-stack-backplates')) return true;
  if (target.closest('.deck-stack-layers') && !target.closest('.deck-extra-zone-section')) return true;
  return false;
}

// Which zones each drag source may drop onto. Cuts only accept mainboard cards
// (marking, not moving); planned adds come from the maybe board, sideboard, or search.
const _DECK_ZONE_DROP_TARGETS = {
  main: ['mb', 'sb', 'cut'],
  mb: ['main', 'sb', 'add'],
  sb: ['main', 'mb', 'add'],
  add: ['main', 'mb', 'sb'],
  cut: ['main'],
  search: ['main', 'mb', 'sb', 'add'],
};

function _deckZoneDropAllowed(from, to) {
  if (!from || !to || from === to) return false;
  return (_DECK_ZONE_DROP_TARGETS[from] || []).includes(to);
}

function _deckDropTargetZone(target, dragEvent, fromZone) {
  const from = fromZone || _deckDragZone;
  if (!target) return null;
  const ok = z => (_deckZoneDropAllowed(from, z) ? z : null);

  // Zone/search → main: prefer mainboard before any extra-zone heuristics (avoids snapping to the other zone)
  if (from !== 'main' && _deckIsMainboardDropTarget(target)) return ok('main');

  const sec = target.closest('.deck-extra-zone-section[data-zone]');
  if (sec?.dataset?.zone) return ok(sec.dataset.zone);

  // Main → zone column only: pick eligible section by pointer Y when several exist
  if (from === 'main' && target.closest('.deck-extra-zones-wrap')) {
    const wrap = target.closest('.deck-extra-zones-wrap');
    const sections = [...wrap.querySelectorAll('.deck-extra-zone-section[data-zone]')]
      .filter(s => _deckZoneDropAllowed(from, s.dataset.zone));
    if (sections.length === 1) return sections[0].dataset.zone;
    if (sections.length > 1 && dragEvent) {
      const y = dragEvent.clientY ?? 0;
      let best = sections[0];
      let bestDist = Infinity;
      for (const s of sections) {
        const r = s.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        const d = Math.abs(y - mid);
        if (d < bestDist) { bestDist = d; best = s; }
      }
      return best.dataset.zone;
    }
  }

  if (from !== 'main' && target.closest('#deckCardList') && !target.closest(`.deck-extra-zone-section[data-zone="${from}"]`)) {
    return ok('main');
  }

  return null;
}

function _deckDropHighlightEl(target, dragEvent, fromZone) {
  const root = document.getElementById('deckCardList');
  if (!root) return null;
  const z = _deckDropTargetZone(target, dragEvent, fromZone);
  if (!z || z === fromZone) return null;
  if (z === 'main') {
    return root.querySelector('.deck-mainboard-area--cards')
      || root.querySelector('.deck-mainboard-area');
  }
  return _deckZoneSectionEl(root, z);
}

function _deckSetDropHighlight(st, el) {
  if (!st) return;
  if (st.highlightEl === el) return;
  if (st.highlightEl) st.highlightEl.classList.remove('drag-over');
  st.highlightEl = el || null;
  if (el) el.classList.add('drag-over');
}

function _deckApplyZoneDrop(data, dropZone) {
  if (!data?.uid || !dropZone || dropZone === data.zone) return;
  if (!_deckZoneDropAllowed(data.zone, dropZone)) return;
  if (data.zone === 'search') { _deckApplySearchDrop(data.uid, dropZone); return; }
  if (dropZone === 'main') {
    if (data.zone === 'add') commitPlannedAdd(data.uid);
    else if (data.zone === 'cut') unmarkPlannedCut(data.uid);
    else moveToMainboard(data.uid, data.zone);
  } else if (data.zone === 'main') {
    if (dropZone === 'mb') moveToSideboard(data.uid);
    else if (dropZone === 'sb') moveToMatchSideboard(data.uid);
    else if (dropZone === 'cut') markPlannedCut(data.uid);
  } else if (data.zone === 'add' || dropZone === 'add') {
    _movePlanningZoneCard(data.uid, data.zone, dropZone);
  } else moveBetweenDeckZones(data.uid, data.zone, dropZone);
}

/** Drop from the search grid — key is the tile's data-add ("addToDeck:<uid>" or "addScryfall:<id>"). */
function _deckApplySearchDrop(addKey, dropZone) {
  const raw = String(addKey || '');
  const i = raw.indexOf(':');
  if (i < 0) return;
  const type = raw.slice(0, i);
  const id = raw.slice(i + 1);
  const owned = type === 'addToDeck';
  if (type !== 'addToDeck' && type !== 'addScryfall') return;
  if (dropZone === 'main') owned ? addToDeck(id) : addScryfallCardToDeck(id);
  else if (dropZone === 'mb') owned ? addToSideboard(id) : addScryfallCardToSideboard(id);
  else if (dropZone === 'sb') owned ? addToMatchSideboard(id) : addScryfallCardToMatchSideboard(id);
  else if (dropZone === 'add') owned ? addToAdds(id) : addScryfallCardToAdds(id);
}

// ── Drag a mainboard card onto a tag group to tag it ───────────────────────
// While grouped by tags, dropping a card on another tag group gives it that
// group's tag at the tier being viewed: Primary → primary, Secondary → secondary,
// Default → the default tag forced on, All → the tag assigned as-is. Additive:
// the card keeps the tags it already had (so it may now show in both groups).

function _deckTagDropEnabled(fromZone) {
  if (fromZone !== 'main') return false;
  if (!_isTagGroupByMode(deckGroupBy)) return false;
  // A collaborator's deck carries the owner's tags; that path goes through the tag picker.
  if (activeDeckIsShared) return false;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) return false;
  return true;
}

/** Tag group name an element sits in — stack group (grid) or the nearest group head above a row (list). */
function _deckTagGroupNameAt(el) {
  if (!el?.closest) return '';
  if (el.closest('.deck-extra-zone-section')) return '';
  const grp = el.closest('.deck-stack-group[data-stack-group]');
  if (grp) return _deckStackGroupNameFromEl(grp);
  const head = el.closest('.deck-list-group-head--main[data-stack-group]');
  if (head) return _deckStackGroupNameFromEl(head);
  const row = el.closest('.deck-card-row');
  if (!row) return '';
  for (let p = row.previousElementSibling; p; p = p.previousElementSibling) {
    if (p.matches('.deck-list-group-head--main[data-stack-group]')) return _deckStackGroupNameFromEl(p);
  }
  return '';
}

function _deckTagDropTarget(st, under) {
  if (!st || !_deckTagDropEnabled(st.zone)) return null;
  const tag = _deckTagGroupNameAt(under);
  if (!tag || tag === 'Commander' || _isDeckTagLeftoverLabel(tag)) return null;
  if (tag === st.fromTagGroup) return null;
  return tag;
}

function _deckTagGroupHighlightEl(root, tag) {
  if (!root) return null;
  const attr = CSS.escape(_deckStackGroupAttr(tag));
  return root.querySelector(`.deck-stack-group[data-stack-group="${attr}"]:not(.deck-stack-group--backplate)`)
    || root.querySelector(`.deck-list-group-head--main[data-stack-group="${attr}"]`);
}

async function _deckApplyTagGroupDrop(key, tag) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const card = (deck.cards || []).find(c => _deckCardDragKey(c) === key || c.uid === key);
  if (!card) return;
  const mode = deckGroupBy;
  const label = normalizeDeckTagName(tag);
  if (!label) return;
  const already = _tagsOnCardForGroupTier(card, mode)
    .some(t => normalizeDeckTagName(t).toLowerCase() === label.toLowerCase());
  if (already) { showNotif(`${card.name} already has "${label}"`); return; }
  const kind = _isUserMyTag(label) ? 'my' : 'default';
  const action = mode === 'tag_primary' ? 'primary' : mode === 'tag_secondary' ? 'secondary' : 'add';
  await applyInspectorCardTagAction(card, label, action, { kind });
  const tierNote = action === 'add' ? '' : ` (${action})`;
  showNotif(`Tagged ${card.name} "${label}"${tierNote}`);
}

function _deckConsumeSuppressClick() {
  if (!_deckSuppressClick) return false;
  _deckSuppressClick = false;
  return true;
}

function _deckRemoveZoneDragGhost() {
  document.getElementById('deckZoneDragGhost')?.remove();
}

function _deckPointerDragBind() {
  window.addEventListener('pointermove', _deckPointerMove, _DECK_PTR_OPTS);
  window.addEventListener('pointerup', _deckPointerEnd, _DECK_PTR_OPTS);
  window.addEventListener('pointercancel', _deckPointerEnd, _DECK_PTR_OPTS);
}

function _deckPointerDragUnbind() {
  window.removeEventListener('pointermove', _deckPointerMove, _DECK_PTR_OPTS);
  window.removeEventListener('pointerup', _deckPointerEnd, _DECK_PTR_OPTS);
  window.removeEventListener('pointercancel', _deckPointerEnd, _DECK_PTR_OPTS);
}

function _deckZoneCardPointerDown(e) {
  if (_deckIsPhone()) return; // phone: zone moves via card/inspector buttons only
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) return;
  if (e.button !== 0) return;
  const tile = e.currentTarget;
  if (!tile?.classList?.contains('deck-zone-draggable')) return;
  if (e.target?.closest?.('button')) return;
  const root = document.getElementById('deckCardList');
  if (!root?.contains(tile)) return;
  const key = tile.dataset.uid || tile.dataset.cardKey || '';
  if (!key) return;
  e.preventDefault();
  e.stopPropagation();
  _deckPointerDrag = {
    tile,
    key,
    zone: tile.dataset.zone || 'main',
    fromTagGroup: _deckTagGroupNameAt(tile),
    root,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    pointerId: e.pointerId,
  };
  if (tile.setPointerCapture) {
    try { tile.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  _deckPointerDragBind();
}
window._deckZoneCardPointerDown = _deckZoneCardPointerDown;

/** Drag a search-result tile into the deck list (mainboard, MB, SB, or planned adds). */
function _deckSearchTilePointerDown(e) {
  if (_deckIsPhone()) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) return;
  if (e.button !== 0) return;
  const tile = e.target?.closest?.('.deck-search-tile');
  if (!tile?.dataset?.add) return;
  if (e.target?.closest?.('button')) return;
  const root = document.getElementById('deckCardList');
  if (!root) return;
  e.preventDefault();
  _deckPointerDrag = {
    tile,
    key: tile.dataset.add,
    zone: 'search',
    root,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    pointerId: e.pointerId,
  };
  if (tile.setPointerCapture) {
    try { tile.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  _deckPointerDragBind();
}

function _deckPointerMove(e) {
  const st = _deckPointerDrag;
  if (!st || e.pointerId !== st.pointerId) return;
  if (!st.moved) {
    if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < 6) return;
    st.moved = true;
    _deckDragZone = st.zone;
    st.root.classList.add('is-deck-dragging');
    st.root.dataset.deckDragFrom = st.zone;
    st.tile.classList.add('dragging');
    const img = st.tile.querySelector('.stack-main, img');
    if (img) {
      const ghost = document.createElement('div');
      ghost.id = 'deckZoneDragGhost';
      ghost.style.cssText = 'position:fixed;pointer-events:none;z-index:9900;opacity:0.92;transform:none;';
      const clone = img.cloneNode(true);
      clone.removeAttribute('loading');
      clone.style.maxWidth = 'var(--deck-card-w, 220px)';
      clone.style.width = 'var(--deck-card-w, 220px)';
      clone.style.height = 'auto';
      clone.style.display = 'block';
      ghost.appendChild(clone);
      document.body.appendChild(ghost);
      st.ghost = ghost;
    }
  }
  if (st.ghost) {
    const r = st.tile.getBoundingClientRect();
    const ox = st.startX - r.left;
    const oy = st.startY - r.top;
    st.ghost.style.left = `${e.clientX - ox}px`;
    st.ghost.style.top = `${e.clientY - oy}px`;
  }
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const tagTarget = _deckTagDropTarget(st, under);
  const hl = tagTarget ? _deckTagGroupHighlightEl(st.root, tagTarget) : _deckDropHighlightEl(under, e, st.zone);
  _deckSetDropHighlight(st, hl);
  e.preventDefault();
}

function _deckPointerEnd(e) {
  const st = _deckPointerDrag;
  _deckPointerDrag = null;
  _deckPointerDragUnbind();
  if (!st || e.pointerId !== st.pointerId) return;

  if (st.tile.releasePointerCapture) {
    try { st.tile.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  _deckRemoveZoneDragGhost();

  _deckDragZone = null;
  st.root.classList.remove('is-deck-dragging');
  st.tile.classList.remove('dragging');
  _deckSetDropHighlight(st, null);
  delete st.root.dataset.deckDragFrom;

  if (!st.moved) return;

  _deckSuppressClick = true;
  setTimeout(() => { _deckSuppressClick = false; }, 400);

  const under = document.elementFromPoint(e.clientX, e.clientY);
  const tagTarget = _deckTagDropTarget(st, under);
  if (tagTarget) { void _deckApplyTagGroupDrop(st.key, tagTarget); return; }
  const dropZone = _deckDropTargetZone(under, e, st.zone);
  _deckApplyZoneDrop({ uid: st.key, zone: st.zone }, dropZone);
}

function _attachDeckDragHandlers(el) {
  /* pointer drag wired via onpointerdown on each .deck-zone-draggable tile */
}

// ── Stack group reorder (drag title to swap with another group) ─────────────

let _deckStackGroupDrag = null;

function _deckStackGroupLayoutKey(deckId, groupBy) {
  return `mtg_deck_stack_group_layout_${deckId || 'none'}_${groupBy || 'type'}`;
}

function _loadDeckStackGroupLayout(deckId, groupBy) {
  try {
    const raw = localStorage.getItem(_deckStackGroupLayoutKey(deckId, groupBy));
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.custom === true && Array.isArray(parsed.columns)) {
      return {
        custom: true,
        columns: parsed.columns.map(col => (Array.isArray(col) ? col.filter(Boolean) : [])),
      };
    }
    if (parsed?.custom === true && Array.isArray(parsed.order)) {
      return { custom: true, columns: null, legacyOrder: parsed.order.filter(Boolean) };
    }
  } catch { /* ignore */ }
  return { custom: false, columns: null };
}

function _saveDeckStackGroupLayout(deckId, groupBy, columns) {
  localStorage.setItem(
    _deckStackGroupLayoutKey(deckId, groupBy),
    JSON.stringify({ custom: true, columns })
  );
}

function _clearDeckStackGroupLayout(deckId, groupBy) {
  localStorage.removeItem(_deckStackGroupLayoutKey(deckId, groupBy));
}

function _hasDeckStackGroupCustomLayout(deckId, groupBy) {
  return _loadDeckStackGroupLayout(deckId, groupBy).custom;
}

function resetDeckStackLayout() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  _clearDeckStackGroupLayout(deck.id, deckGroupBy);
  renderDeckList(deck);
  if (typeof showNotif === 'function') showNotif('Stack layout reset to automatic');
}
window.resetDeckStackLayout = resetDeckStackLayout;

function _syncDeckStackLayoutResetBtn(deck) {
  const btn = document.getElementById('deckStackLayoutResetBtn');
  if (!btn) return;
  const show = !!deck && deckListView === 'grid' && !activeDeckIsShared
    && _hasDeckStackGroupCustomLayout(deck.id, deckGroupBy);
  btn.style.display = show ? '' : 'none';
}

function _legacyOrderToColumns(order, numCols) {
  const n = Math.max(1, numCols || 1);
  const cols = Array.from({ length: n }, () => []);
  for (let i = 0; i < order.length; i++) cols[i % n].push(order[i]);
  return cols;
}

function _normalizeStackColumnNames(columnNames, numCols) {
  const n = Math.max(1, numCols || 1);
  const cols = columnNames.map(col => (Array.isArray(col) ? col.filter(Boolean) : []));
  while (cols.length < n) cols.push([]);
  while (cols.length > n) {
    const extra = cols.pop();
    if (extra?.length && cols.length) cols[cols.length - 1].push(...extra);
  }
  const seen = new Set();
  for (const col of cols) {
    for (let i = col.length - 1; i >= 0; i--) {
      if (seen.has(col[i])) col.splice(i, 1);
      else seen.add(col[i]);
    }
  }
  return cols;
}

function _resolveStackLayoutColumns(layout, numCols) {
  if (!layout?.custom) return null;
  if (layout.columns?.length) {
    return _normalizeStackColumnNames(layout.columns, numCols);
  }
  if (layout.legacyOrder?.length) return _legacyOrderToColumns(layout.legacyOrder, numCols);
  return null;
}

/** Match gray backplates to real card stack heights (zones-beside layout). */
function _syncDeckStackBackplateHeights(el) {
  const view = el?.querySelector('.deck-stack-view.deck-stack-view--zones-beside');
  if (!view) return;
  const cardCols = view.querySelectorAll('.deck-mainboard-area--cards > .deck-stack-column');
  const backCols = view.querySelectorAll('.deck-stack-backplates > .deck-stack-column');
  if (!cardCols.length || cardCols.length !== backCols.length) return;
  cardCols.forEach((cardCol, ci) => {
    const backCol = backCols[ci];
    if (!backCol) return;
    const cardGroups = cardCol.querySelectorAll('.deck-stack-group[data-stack-group]');
    const backGroups = backCol.querySelectorAll('.deck-stack-group--backplate');
    cardGroups.forEach((cardG, gi) => {
      const backG = backGroups[gi];
      if (!backG) return;
      const backdrop = backG.querySelector('.deck-stack-group-backdrop');
      if (!backdrop) return;
      const cardH = Math.round(cardG.getBoundingClientRect().height);
      const label = cardG.querySelector('.deck-stack-group-label');
      const labelH = label ? Math.round(label.getBoundingClientRect().height) : 0;
      const pad = 16;
      const backdropH = Math.max(72, cardH - labelH - pad);
      backdrop.style.minHeight = `${backdropH}px`;
    });
    backCol.style.height = cardCol.getBoundingClientRect().height
      ? `${Math.round(cardCol.getBoundingClientRect().height)}px`
      : '';
  });
  const backplates = view.querySelector('.deck-stack-backplates');
  const cardsArea = view.querySelector('.deck-mainboard-area--cards');
  if (backplates && cardsArea) {
    backplates.style.height = `${Math.round(cardsArea.getBoundingClientRect().height)}px`;
  }
}

function _scheduleDeckStackBackplateSync(el) {
  if (!el) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => _syncDeckStackBackplateHeights(el));
  });
}

function _deckStackGroupAttr(name) {
  return encodeURIComponent(String(name || ''));
}

function _deckStackGroupNameFromEl(el) {
  const raw = el?.dataset?.stackGroup;
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function _deckStackMainboardEl(root) {
  return root?.querySelector(
    '.deck-stack-view > .deck-mainboard-area--cards, .deck-stack-view > .deck-mainboard-area, .deck-stack-layers .deck-mainboard-area--cards'
  ) || null;
}

const _DECK_STACK_GROUP_SEL = '.deck-stack-group[data-stack-group]:not(.deck-stack-group--backplate)';

/** Snapshot column → group names from what is on screen (WYSIWYG). */
function _deckStackColumnsFromDom(root) {
  const main = _deckStackMainboardEl(root);
  if (!main) return [];
  const columns = [];
  const walkCol = (col) => {
    const names = [];
    col.querySelectorAll(_DECK_STACK_GROUP_SEL).forEach(el => {
      const name = _deckStackGroupNameFromEl(el);
      if (name) names.push(name);
    });
    columns.push(names);
  };
  const colEls = main.querySelectorAll(':scope > .deck-stack-column');
  if (colEls.length) colEls.forEach(walkCol);
  else walkCol(main);
  return columns;
}

function _deckStackGroupFromTarget(target) {
  return target?.closest?.('.deck-stack-group[data-stack-group]:not(.deck-stack-group--backplate)');
}

function _deckStackGroupAtPoint(root, x, y, dragName) {
  const main = _deckStackMainboardEl(root);
  if (!main) return null;
  for (const el of document.elementsFromPoint(x, y)) {
    if (!main.contains(el)) continue;
    const grp = _deckStackGroupFromTarget(el);
    if (!grp || grp.classList.contains('is-stack-group-dragging')) continue;
    const name = _deckStackGroupNameFromEl(grp);
    if (!name || name === dragName) continue;
    return { el: grp, name };
  }
  let best = null;
  let bestArea = Infinity;
  main.querySelectorAll(_DECK_STACK_GROUP_SEL).forEach(grp => {
    if (grp.classList.contains('is-stack-group-dragging')) return;
    const name = _deckStackGroupNameFromEl(grp);
    if (!name || name === dragName) return;
    const r = grp.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    const area = r.width * r.height;
    if (area < bestArea) {
      best = { el: grp, name };
      bestArea = area;
    }
  });
  return best;
}

function _findStackGroupInColumns(columns, name) {
  for (let c = 0; c < columns.length; c++) {
    const i = columns[c].indexOf(name);
    if (i >= 0) return { col: c, idx: i };
  }
  return null;
}

/** Exchange two stacks in place; nothing else moves. Returns false if swap could not run. */
function _swapStackGroupsInColumns(columns, nameA, nameB) {
  if (!nameA || !nameB || nameA === nameB) return false;
  const posA = _findStackGroupInColumns(columns, nameA);
  const posB = _findStackGroupInColumns(columns, nameB);
  if (!posA || !posB) return false;
  const tmp = columns[posA.col][posA.idx];
  columns[posA.col][posA.idx] = columns[posB.col][posB.idx];
  columns[posB.col][posB.idx] = tmp;
  return true;
}

function _deckStackGroupClearDropTargets(root) {
  root?.querySelectorAll('.deck-stack-group.stack-group-drop-target').forEach(el => {
    el.classList.remove('stack-group-drop-target', 'stack-group-drop-before', 'stack-group-drop-after');
  });
}

function _deckStackGroupPointerBind() {
  window.addEventListener('pointermove', _deckStackGroupPointerMove, _DECK_PTR_OPTS);
  window.addEventListener('pointerup', _deckStackGroupPointerEnd, _DECK_PTR_OPTS);
  window.addEventListener('pointercancel', _deckStackGroupPointerEnd, _DECK_PTR_OPTS);
}

function _deckStackGroupPointerUnbind() {
  window.removeEventListener('pointermove', _deckStackGroupPointerMove, _DECK_PTR_OPTS);
  window.removeEventListener('pointerup', _deckStackGroupPointerEnd, _DECK_PTR_OPTS);
  window.removeEventListener('pointercancel', _deckStackGroupPointerEnd, _DECK_PTR_OPTS);
}

function _deckStackGroupPointerDown(e) {
  if (_deckIsPhone()) return; // phone: stack rearranging disabled
  if (typeof activeDeckIsShared !== 'undefined' && activeDeckIsShared) return;
  if (deckListView !== 'grid') return;
  if (e.button !== 0) return;
  const label = e.currentTarget;
  const group = label.closest('.deck-stack-group[data-stack-group]');
  const root = document.getElementById('deckCardList');
  if (!group || !root?.contains(group)) return;
  const name = _deckStackGroupNameFromEl(group);
  if (!name) return;
  e.preventDefault();
  e.stopPropagation();
  _deckStackGroupDrag = {
    group,
    name,
    root,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    pointerId: e.pointerId,
  };
  if (label.setPointerCapture) {
    try { label.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  _deckStackGroupPointerBind();
}
window._deckStackGroupPointerDown = _deckStackGroupPointerDown;

function _deckStackGroupPointerMove(e) {
  const st = _deckStackGroupDrag;
  if (!st || e.pointerId !== st.pointerId) return;
  if (!st.moved) {
    if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < 6) return;
    st.moved = true;
    st.group.classList.add('is-stack-group-dragging');
    st.root.classList.add('is-stack-group-dragging');
    const ghost = document.createElement('div');
    ghost.className = 'deck-stack-group-drag-ghost';
    ghost.textContent = st.group.querySelector('.deck-stack-group-label')?.textContent?.trim() || st.name;
    document.body.appendChild(ghost);
    st.ghost = ghost;
  }
  if (st.ghost) {
    st.ghost.style.left = `${e.clientX + 12}px`;
    st.ghost.style.top = `${e.clientY + 8}px`;
  }
  _deckStackGroupClearDropTargets(st.root);
  const hit = _deckStackGroupAtPoint(st.root, e.clientX, e.clientY, st.name);
  if (hit) {
    st.dropTarget = hit.el;
    st.dropTargetName = hit.name;
    hit.el.classList.add('stack-group-drop-target');
  }
  e.preventDefault();
}

function _deckStackGroupPointerEnd(e) {
  const st = _deckStackGroupDrag;
  _deckStackGroupDrag = null;
  _deckStackGroupPointerUnbind();
  if (!st || e.pointerId !== st.pointerId) return;
  const captureEl = st.group.querySelector('.deck-stack-group-label--drag') || st.group;
  if (captureEl.releasePointerCapture) {
    try { captureEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  st.ghost?.remove();
  st.group.classList.remove('is-stack-group-dragging');
  st.root.classList.remove('is-stack-group-dragging');
  _deckStackGroupClearDropTargets(st.root);
  if (!st.moved) return;
  _deckSuppressClick = true;
  setTimeout(() => { _deckSuppressClick = false; }, 400);
  const deck = getActiveDeck();
  if (!deck) return;
  const hit = (st.dropTargetName && st.dropTargetName !== st.name)
    ? { name: st.dropTargetName, el: st.dropTarget }
    : _deckStackGroupAtPoint(st.root, e.clientX, e.clientY, st.name);
  if (!hit?.name || hit.name === st.name) return;

  const columns = _deckStackColumnsFromDom(st.root).map(col => col.slice());
  if (!_swapStackGroupsInColumns(columns, st.name, hit.name)) return;

  _saveDeckStackGroupLayout(deck.id, deckGroupBy, columns);
  renderDeckList(deck);
}

// ── Vertical stack column layout helpers ─────────────────────────────────────

let _deckStackResizeObserver = null;
let _deckStackLastColCount = 0;
let _deckStackLastZonesBeside = null;
let _deckStackResizeTimer = null;

// card at 220px wide → ~306px tall (63×88mm ratio); overlap = 272px; visible = 34px
function _estimateGroupHeight(cards) {
  // base = label + padding + one full top card. Scales with deckCardSize (card h ≈ width × 1.4).
  const base = 95 + deckCardSize * 1.4;
  // Horizontal orient: cards fan sideways, so height is one card tall regardless of count.
  if (deckStackOrient !== 'vertical') return Math.round(base);
  // Vertical orient: each card past the first adds a ~36px visible sliver (see the
  // margin-top overlap in .deck-stack-cards.vertical), so taller stacks = more cards.
  const count = Array.isArray(cards) ? cards.length : 1;
  return Math.round(base + Math.max(0, count - 1) * 36);
}

/** Gray stack boxes only — paired with _renderGroup(..., { cardsOnly: true }) for zone layering. */
function _renderStackGroupBackplate([grp, cards]) {
  const total = _deckGroupCardCount(cards);
  const backdropH = Math.max(280, _estimateGroupHeight(cards) - 52);
  const grpAttr = _deckStackGroupAttr(grp);
  return `
    <div class="deck-stack-group deck-stack-group--backplate" data-stack-group="${grpAttr}" aria-hidden="true">
      <div class="deck-stack-group-label">${escapeHtml(grp)} <span class="deck-stack-group-count">(${total})</span></div>
      <div class="deck-stack-group-backdrop" style="min-height:${backdropH}px"></div>
    </div>`;
}

// Greedy LPT (longest-processing-time) column packing: Commander pins to col 0,
// then remaining groups are placed tallest-first into the shortest column. Sorting
// by height first both balances column heights and floats the larger stacks to the
// tops of the columns. Ties keep the incoming group order (stable sort). Cols are
// capped to entries.length so there are never empty trailing columns.
function _assignGroupsToColumnsBalanced(entries, numCols) {
  const effectiveCols = Math.max(1, Math.min(numCols, entries.length));
  const commanderIdx = entries.findIndex(([grp]) => grp === 'Commander');
  const commander = commanderIdx >= 0 ? entries[commanderIdx] : null;
  const rest = entries.filter((_, i) => i !== commanderIdx);

  rest.sort((a, b) => _estimateGroupHeight(b[1]) - _estimateGroupHeight(a[1]));

  const cols = Array.from({ length: effectiveCols }, () => ({ groups: [], height: 0 }));

  if (commander) {
    cols[0].groups.push(commander);
    cols[0].height += _estimateGroupHeight(commander[1]);
  }

  for (const entry of rest) {
    const min = cols.reduce((m, c) => c.height < m.height ? c : m);
    min.groups.push(entry);
    min.height += _estimateGroupHeight(entry[1]);
  }
  return cols.map(c => c.groups);
}

function _assignGroupsToColumns(entries, numCols, deckId, groupBy) {
  const layout = _loadDeckStackGroupLayout(deckId, groupBy);
  const columns = _resolveStackLayoutColumns(layout, numCols);
  if (columns) {
    const map = new Map(entries);
    const result = columns.map(colNames =>
      colNames.map(name => [name, map.get(name)]).filter(([, cards]) => cards?.length)
    );
    for (const [name, cards] of entries) {
      if (!columns.some(col => col.includes(name))) {
        if (!result[0]) result[0] = [];
        result[0].push([name, cards]);
      }
    }
    // Drop trailing empty columns (groups deleted, window widened, etc.)
    return result.filter((col, i) => col.length > 0 || i === 0);
  }
  return _assignGroupsToColumnsBalanced(entries, numCols);
}

// Everything collapsed: the column narrows to one square button, the same
// control the Themes panel collapses to.
const _DECK_EXTRA_ZONE_PILL_W = 34;

function _calcVertExtraZoneWidth(deck, zonesBeside) {
  if (!deck || !zonesBeside) return 0;
  return _deckExtraZoneColumnPx(deck) + 24;
}

function _calcVertColCount(el, deck, zonesBeside) {
  const extra = deck ? _calcVertExtraZoneWidth(deck, zonesBeside) : 0;
  return Math.max(1, Math.floor((el.clientWidth - extra - 32) / (deckCardSize + 36)));
}

function _attachVertStackObserver(el, deck) {
  if (_deckStackResizeObserver) _deckStackResizeObserver.disconnect();
  const layout = _deckStackZoneLayout(el, deck, true);
  _deckStackLastColCount = layout.numCols;
  _deckStackLastZonesBeside = layout.zonesBeside;
  _deckStackResizeObserver = new ResizeObserver(() => {
    clearTimeout(_deckStackResizeTimer);
    _deckStackResizeTimer = setTimeout(() => {
      const next = _deckStackZoneLayout(el, deck, true);
      if (next.numCols !== _deckStackLastColCount || next.zonesBeside !== _deckStackLastZonesBeside) {
        _deckStackLastColCount = next.numCols;
        _deckStackLastZonesBeside = next.zonesBeside;
        renderDeckList(deck);
      }
    }, 150);
  });
  _deckStackResizeObserver.observe(el);
}

function _detachVertStackObserver() {
  if (_deckStackResizeObserver) {
    _deckStackResizeObserver.disconnect();
    _deckStackResizeObserver = null;
  }
}

// ── Generated tokens (Scryfall all_parts) ─────────────────────────────────────

let _deckTokensTimer = null;
let _deckTokensReq = 0;
let _deckTokensCache = { deckId: '', fp: '', tokens: [] };

function _deckTokensFingerprint(deck) {
  const ids = [];
  for (const c of _deckAllZoneCards(deck)) {
    if (c?.scryfallId) ids.push(c.scryfallId);
  }
  return [...new Set(ids)].sort().join('|');
}

/** Token-type cards (not token generators). Shared predicate: Cuts candidate pool + Adds Plan-count/pool. */
function _isTokenTypeDeckCard(c) {
  const tl = String(
    (typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(c) : null)
    || c?.type || c?.typeLine || c?.type_line || ''
  ).toLowerCase();
  return /\btoken\b/.test(tl) || c?.layout === 'token';
}

function _normalizeDeckTokenName(name) {
  return String(name || '').trim().toLowerCase();
}

function _mergeDeckTokenSources(target, sources) {
  if (!target.sources) target.sources = [];
  for (const s of sources || []) {
    if (!target.sources.some(x => x.scryfallId === s.scryfallId)) target.sources.push(s);
  }
}

/** Collapse token printings to one row per oracle (fallback: card name). */
function _collapseDeckTokensDistinct(tokens, scryfallById) {
  const map = new Map();
  for (const t of tokens) {
    const sc = scryfallById?.get(t.id);
    const oid = sc?.oracle_id ? String(sc.oracle_id).toLowerCase() : '';
    const key = oid || `name:${_normalizeDeckTokenName(t.name)}` || `id:${t.id}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...t, sources: [...(t.sources || [])] });
      continue;
    }
    _mergeDeckTokenSources(existing, t.sources);
    if ((!existing.image && t.image) || (!existing.imageLarge && t.imageLarge)) {
      existing.id = t.id;
      existing.image = t.image || existing.image;
      existing.imageLarge = t.imageLarge || existing.imageLarge;
    }
    if (!existing.typeLine && t.typeLine) existing.typeLine = t.typeLine;
  }
  return [...map.values()];
}

function _scheduleDeckTokensRefresh(deck) {
  clearTimeout(_deckTokensTimer);
  if (!deck) {
    _renderDeckTokensSection(null);
    return;
  }
  _deckTokensTimer = setTimeout(() => _refreshDeckGeneratedTokens(deck), 320);
}

/** Load generatable tokens/emblems for a deck (shared cache with deck builder UI). */
async function fetchDeckGeneratedTokens(deck) {
  if (!deck) return [];
  const fp = _deckTokensFingerprint(deck);
  if (_deckTokensCache.deckId === deck.id && _deckTokensCache.fp === fp) {
    return _deckTokensCache.tokens;
  }

  const sourceIds = [...new Set(
    _deckAllZoneCards(deck)
      .filter(c => c?.scryfallId && !_isTokenTypeDeckCard(c))
      .map(c => c.scryfallId)
  )];

  if (!sourceIds.length) {
    _deckTokensCache = { deckId: deck.id, fp, tokens: [] };
    return [];
  }

  const cards = await fetchAllCardsByScryfallIds(sourceIds);
  const tokenMap = new Map();
  for (const sc of cards) {
    const parts = (sc.all_parts || []).filter(p =>
      p.component === 'token' || /\bemblem\b/i.test(p.type_line || '')
    );
    for (const p of parts) {
      // Key by part id, NOT name — different tokens can share a name (three
      // distinct "Rat" tokens, say); _collapseDeckTokensDistinct merges true
      // reprints by oracle_id afterwards.
      const key = p.id;
      const existing = tokenMap.get(key);
      const src = { name: sc.name, scryfallId: sc.id };
      if (existing) {
        _mergeDeckTokenSources(existing, [src]);
        if (!existing.typeLine && p.type_line) existing.typeLine = p.type_line;
      } else {
        tokenMap.set(key, {
          id: p.id,
          name: p.name,
          typeLine: p.type_line || '',
          image: null,
          imageLarge: null,
          sources: [src],
        });
      }
    }
  }
  let tokens = [...tokenMap.values()];
  if (tokens.length) {
    const tokenCards = await fetchAllCardsByScryfallIds(tokens.map(t => t.id));
    const byId = new Map(tokenCards.map(sc => [sc.id, sc]));
    tokens = tokens.map(t => {
      const sc = byId.get(t.id);
      if (!sc) return t;
      const iu = sc.image_uris || sc.card_faces?.[0]?.image_uris;
      return {
        ...t,
        name: t.name || sc.name,
        typeLine: t.typeLine || sc.type_line || '',
        image: iu?.small || t.image,
        imageLarge: iu?.normal || t.imageLarge,
      };
    });
    tokens = _collapseDeckTokensDistinct(tokens, byId);
  }
  tokens.sort((a, b) => a.name.localeCompare(b.name));
  _deckTokensCache = { deckId: deck.id, fp, tokens };
  return tokens;
}

async function _refreshDeckGeneratedTokens(deck) {
  if (!deck) return;
  const fp = _deckTokensFingerprint(deck);
  if (_deckTokensCache.deckId === deck.id && _deckTokensCache.fp === fp) {
    _renderDeckTokensSection(deck, _deckTokensCache.tokens);
    return;
  }
  const reqId = ++_deckTokensReq;
  _renderDeckTokensSection(deck, null, { loading: true });
  try {
    const tokens = await fetchDeckGeneratedTokens(deck);
    if (reqId !== _deckTokensReq) return;
    _renderDeckTokensSection(deck, tokens);
  } catch (e) {
    if (reqId !== _deckTokensReq) return;
    _renderDeckTokensSection(deck, null, { error: e.message || 'Could not load tokens' });
  }
}

function _deckTokenTileHtml(t) {
  const img = t.imageLarge || t.image
    || (t.id ? `https://cards.scryfall.io/normal/front/${t.id[0]}/${t.id[1]}/${t.id}.jpg` : '');
  const safeName = escapeHtml(t.name);
  return `<div class="deck-stack-card deck-token-card" data-sid="${t.id}">
      <div class="stack-wrap">
        ${img
          ? `<img src="${escapeHtml(img)}" class="stack-main${imgFadeLoadedCls(img) ? ' loaded' : ''}" alt="${safeName}" loading="${imgFadeLoadingAttr(img)}" decoding="async" onload="this.classList.add('loaded');imgFadeSeenMark(this)" onerror="this.classList.add('loaded')">`
          : `<div class="stack-main stack-face-fallback" style="aspect-ratio:0.715;background:var(--bg4);display:flex;align-items:center;justify-content:center;color:var(--text3);padding:4px;text-align:center;font-size:0.62rem">${safeName}</div>`}
      </div>
    </div>`;
}

function _renderDeckTokensSection(deck, tokens, opts = {}) {
  const section = document.getElementById('deckTokensSection');
  const body = document.getElementById('deckTokensBody');
  const countEl = document.getElementById('deckTokensCount');
  if (!section || !body) return;
  if (!deck) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  if (opts.loading) {
    body.innerHTML = '<div class="deck-tokens-loading">Loading generated tokens…</div>';
    if (countEl) countEl.textContent = '';
    return;
  }
  if (opts.error) {
    body.innerHTML = `<div class="deck-tokens-quiet">${opts.error}</div>`;
    if (countEl) countEl.textContent = '';
    return;
  }
  const list = tokens || [];
  if (countEl) countEl.textContent = list.length ? `(${list.length})` : '';
  if (!list.length) {
    body.innerHTML = '<div class="deck-tokens-quiet">No token-generating cards in this deck.</div>';
    body.onclick = null;
    body.onmouseover = null;
    body.onmouseout = null;
    _hideTokenSourcesTooltip();
    return;
  }
  if (deckListView === 'grid') {
    body.innerHTML = `<div class="deck-stack-cards deck-tokens-grid">${list.map(_deckTokenTileHtml).join('')}</div>`;
  } else {
    body.innerHTML = list.map(t => {
      const srcCount = t.sources.length;
      return `<div class="deck-token-row" data-sid="${t.id}">
        <span class="deck-token-name">${escapeHtml(t.name)}</span>
        <span class="deck-token-type">${escapeHtml(t.typeLine || '')}</span>
        <span class="deck-token-sources">${srcCount} source${srcCount === 1 ? '' : 's'}</span>
      </div>`;
    }).join('');
  }
  const tokensBySid = new Map(list.map(t => [String(t.id), t]));
  body.onclick = e => {
    const row = e.target.closest('[data-sid]');
    if (row) openCardDetail(row.dataset.sid, 'deck');
  };
  body.onmouseover = e => {
    const el = e.target.closest('[data-sid]');
    if (!el || el.dataset.sid === _tokenSrcTipSid) return;
    const t = tokensBySid.get(el.dataset.sid);
    if (!t) return;
    _tokenSrcTipSid = el.dataset.sid;
    _showTokenSourcesTooltip(el, t);
  };
  body.onmouseout = e => {
    const el = e.target.closest('[data-sid]');
    if (!el) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    _hideTokenSourcesTooltip();
  };
}

const _DECK_ZONE_SHORT_LABELS = { mb: 'MB', sb: 'SB', add: 'ADDS', cut: 'CUTS' };

function _renderDeckExtraZoneGrid(deck, zone, label, cards, orientClass, emptyHint, poolHints = null) {
  const collapsed = _deckZoneCollapsed(zone);
  const headerLabel = _DECK_ZONE_SHORT_LABELS[zone] || 'MB';
  const total = cards.reduce((s, c) => s + (c.qty || 1), 0);
  const chevron = collapsed ? '▸' : '▾';
  const sorted = _deckStackSortCards(cards);
  const body = collapsed
    ? ''
    : (sorted.length
      ? `<div class="deck-stack-cards${orientClass}">${sorted.map(c => _stackTile(c, zone, poolHints)).join('')}</div>`
      : `<div class="deck-list-quiet" style="padding:4px 0">${emptyHint}</div>`);
  return `
    <div class="deck-sideboard-section deck-extra-zone-section deck-extra-zone--${zone}${collapsed ? ' is-collapsed' : ''}" data-zone="${zone}" style="${_deckExtraZoneSectionStyle()}">
      <button type="button" class="deck-sideboard-header deck-extra-zone-header" data-zone-toggle="${zone}" title="${label.replace(/"/g, '&quot;')} (${total})">
        <span class="deck-extra-zone-chevron" aria-hidden="true">${chevron}</span>
        <span class="deck-extra-zone-label">${headerLabel}</span>
        <span class="deck-stack-group-count">(${total})</span>
      </button>
      <div class="deck-extra-zone-body">${body}</div>
    </div>`;
}

function _renderDeckExtraZoneList(deck, zone, label, cards, emptyHint, validationErrorNames = null) {
  const collapsed = _deckZoneCollapsed(zone);
  const total = cards.reduce((s, c) => s + (c.qty || 1), 0);
  const chevron = collapsed ? '▸' : '▾';
  const sorted = _deckStackSortCards(cards);
  const adjustFnByZone = { sb: 'adjustMatchSideboardCardQtyByUid', mb: 'adjustSideboardCardQtyByUid', add: 'adjustPlannedAddQtyByUid', cut: 'adjustPlannedCutQtyByUid' };
  const adjustFn = adjustFnByZone[zone] || 'adjustSideboardCardQtyByUid';
  const rows = collapsed ? '' : (sorted.length
    ? sorted.map(c => {
      const dk = _deckCardDragKey(c).replace(/'/g, "\\'");
      const own = _deckCardOwnership(c);
      const mainBtn = zone === 'cut'
        ? `<button class="btn btn-ghost btn-sm" title="Remove the cut marker — the card stays in the deck" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();unmarkPlannedCut('${dk}')">Keep</button>` +
          `<button class="btn btn-ghost btn-sm" title="Remove this card from the deck now" style="font-size:0.65rem;padding:1px 6px;color:var(--red)" onclick="event.stopPropagation();commitPlannedCut('${dk}')">→ Cut</button>`
        : zone === 'add'
        ? `<button class="btn btn-ghost btn-sm" title="Move into the deck now" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();commitPlannedAdd('${dk}')">→ Main</button>`
        : `<button class="btn btn-ghost btn-sm" title="Move to mainboard" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();moveToMainboard('${dk}','${zone}')">→ Main</button>`;
      return `
          <div class="deck-card-row deck-zone-draggable${own.notOwned ? ' not-owned' : ''}${_deckCardValidationClass(c, validationErrorNames)}${zone === 'add' ? ' is-planned-add' : ''}${zone === 'cut' ? ' is-planned-cut' : ''}" data-uid="${_deckCardDragKey(c)}" data-zone="${zone}" data-card-key="${getCardInventoryKey(c)}" data-card-name-key="${String(c.name || '').trim().toLowerCase().replace(/"/g, '&quot;')}" onpointerdown="_deckZoneCardPointerDown(event)" onclick="openCardDetail('${c.uid || c.scryfallId}','deck')">
            <span class="deck-card-name">${escapeHtml(c.name)}</span>${_deckRowOwnershipChipHtml(own)}
            <span style="display:flex;gap:5px;align-items:center">${sortColorsWUBRG(c.colors).map(col => `<img src="https://svgs.scryfall.io/card-symbols/${col}.svg" class="mana-pip" alt="${col}" title="${col}" draggable="false">`).join('')}</span>
            ${mainBtn}
            <div style="display:flex;align-items:center;gap:5px;margin-left:auto" onclick="event.stopPropagation()">
              <button class="btn btn-ghost btn-sm btn-icon" title="Remove one" onclick="${adjustFn}('${dk}',-1)">−</button>
              <span class="deck-list-qty">${c.qty||1}</span>
              <button class="btn btn-ghost btn-sm btn-icon" title="Add one" onclick="${adjustFn}('${dk}',1)">+</button>
            </div>
          </div>`;
    }).join('')
    : `<div class="deck-list-quiet deck-list-quiet--pad">${emptyHint}</div>`);
  return `
    <div class="deck-sideboard-section deck-extra-zone-section deck-extra-zone--${zone}${collapsed ? ' is-collapsed' : ''}" data-zone="${zone}" style="margin:0;${_deckExtraZoneSectionStyle()}">
      <button type="button" class="deck-list-group-head deck-list-group-head--sb deck-extra-zone-header" data-zone-toggle="${zone}" title="${label.replace(/"/g, '&quot;')} (${total})">
        <span class="deck-extra-zone-chevron" aria-hidden="true">${chevron}</span>
        <span class="deck-extra-zone-label">${label}</span>
        <span class="deck-stack-group-count">(${total})</span>
      </button>
      <div class="deck-extra-zone-body">${rows}</div>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────

let _deckCutArchetypeOverride = '';
let _deckCutThresholdOverrides = {};
let _deckCutLastDeckId = null;
const DECK_CUT_PREFS_KEY = 'mtg_deck_cut_prefs';
// 7 stops per side (was 3) with the same endpoints — v2 values live on the finer
// −7…7 scale; a legacy −3…3 value is rescaled ×7/3 so its position keeps its feel.
let _deckCutPlaystyleStep = (() => {
  try {
    const v2 = localStorage.getItem('mtg_deck_cut_playstyle_v2');
    if (v2 != null) { const v = parseInt(v2); return Number.isFinite(v) ? Math.max(-7, Math.min(7, v)) : 0; }
    const v1 = parseInt(localStorage.getItem('mtg_deck_cut_playstyle') || '0');
    return Number.isFinite(v1) ? Math.max(-7, Math.min(7, Math.round(v1 * 7 / 3))) : 0;
  } catch { return 0; }
})();

function _readAllCutPrefs() {
  try {
    const raw = localStorage.getItem(DECK_CUT_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function _parseThresholdNumber(val) {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function _loadCutPrefsForDeck(deckId) {
  if (!deckId) return { archetype: '', thresholds: {} };
  const p = _readAllCutPrefs()[deckId];
  if (!p || typeof p !== 'object') return { archetype: '', thresholds: {} };
  const archetype = typeof p.archetype === 'string' ? p.archetype : '';
  const thresholds = {};
  if (p.thresholds && typeof p.thresholds === 'object') {
    for (const [tag, val] of Object.entries(p.thresholds)) {
      const n = _parseThresholdNumber(val);
      // Keep explicit 0 — Number.isFinite alone is fine for numbers, but coerce
      // string "0" from older/localStorage shapes so Recursion:0 is not dropped.
      if (n != null) thresholds[tag] = n;
    }
  }
  return { archetype, thresholds };
}

function _applyCutPrefsToState(prefs) {
  _deckCutArchetypeOverride = prefs.archetype || '';
  _deckCutThresholdOverrides = _deckCutArchetypeOverride === 'custom'
    ? { ...prefs.thresholds }
    : {};
}

/** Load per-deck cut/add targets when the active deck changes (Cuts or Adds path). */
function _ensureCutPrefsForDeck(deck) {
  if (!deck || !deck.id) return;
  if (deck.id === _deckCutLastDeckId) return;
  _deckCutLastDeckId = deck.id;
  _applyCutPrefsToState(_loadCutPrefsForDeck(deck.id));
  // The category-targets dropdown is per-deck too — never leave it showing the
  // previous deck's sliders.
  if (typeof _closeSuggestTargetsPop === 'function') _closeSuggestTargetsPop();
  // Close both editors so stale typed values cannot disagree with scoring.
  for (const id of ['deckCutThresholdEditor', 'deckAddThresholdEditor']) {
    const editorEl = document.getElementById(id);
    if (editorEl) editorEl.style.display = 'none';
  }
  for (const btnId of ['deckCutThresholdBtn', 'deckAddThresholdBtn']) {
    const threshBtn = document.getElementById(btnId);
    if (threshBtn) {
      threshBtn.classList.remove('active');
      threshBtn.setAttribute('aria-pressed', 'false');
    }
  }
}

function _syncCutArchetypeSelects() {
  for (const id of ['deckCutArchetypeSelect', 'deckAddArchetypeSelect']) {
    const sel = document.getElementById(id);
    if (sel) sel.value = _deckCutArchetypeOverride;
  }
}

function _saveCutPrefsForDeck(deckId) {
  if (!deckId) return;
  const all = _readAllCutPrefs();
  const prev = all[deckId] || {};
  const entry = { archetype: _deckCutArchetypeOverride };
  if (_deckCutArchetypeOverride === 'custom') {
    entry.thresholds = { ..._deckCutThresholdOverrides };
  } else {
    entry.thresholds = (prev.thresholds && typeof prev.thresholds === 'object') ? prev.thresholds : {};
  }
  all[deckId] = entry;
  try { localStorage.setItem(DECK_CUT_PREFS_KEY, JSON.stringify(all)); } catch { /* quota */ }
}

function _autoDetectArchetype(deck) {
  const edhrecTheme = document.getElementById('edhrecThemeSelect')?.value || '';
  const cards = deck.cards || [];

  // Tag distribution across non-land, non-commander cards
  const nonLandCmdr = cards.filter(c => {
    if (c.isCommander || (deck.commander && c.name === deck.commander)) return false;
    const tl = typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(c) : (c.type || '');
    return !tl.toLowerCase().includes('land');
  });
  const deckSize = nonLandCmdr.length || 1;
  const tagCounts = {};
  for (const card of nonLandCmdr) {
    for (const tag of _probTagsOnCard(card, deck)) tagCounts[tag] = (tagCounts[tag] || 0) + 1;
  }
  const frac = tag => (tagCounts[tag] || 0) / deckSize;

  // Commander's own role tags for Voltron detection
  const commanderCard = cards.find(c => c.isCommander || (deck.commander && c.name === deck.commander));
  const cmdTags = new Set(commanderCard ? _probTagsOnCard(commanderCard, deck) : []);

  return {
    edhrecTheme,
    isGraveyard: edhrecTheme === 'graveyard' || frac('Recursion') > 0.12 || frac('Graveyard Cast') > 0.08 || frac('Self-Mill') > 0.07,
    isTokens:    edhrecTheme === 'tokens'    || frac('Token Maker') > 0.10,
    isArtifacts: edhrecTheme === 'artifacts',
    isCounters:  edhrecTheme === 'counters',
    isLifegain:  edhrecTheme === 'lifegain'  || (frac('Lifegain') + frac('Drain')) > 0.15,
    isRamp:      edhrecTheme === 'ramp'      || frac('Ramp') > 0.22,
    isControl:   frac('Counterspell') > 0.08 || frac('Board Wipe') > 0.07,
    isCombo:     frac('Tutor') > 0.07,
    isVoltron:   cmdTags.has('Pump') || cmdTags.has('Evasion') || cmdTags.has('Extra Combat'),
  };
}

function _detectDeckArchetype(deck) {
  const ov = _deckCutArchetypeOverride;
  if (ov && ov !== 'custom') {
    return {
      edhrecTheme: ov,
      isGraveyard: ov === 'graveyard',
      isTokens:    ov === 'tokens',
      isArtifacts: ov === 'artifacts',
      isCounters:  ov === 'counters',
      isLifegain:  ov === 'lifegain',
      isRamp:      ov === 'ramp',
      isControl:   ov === 'control',
      isCombo:     ov === 'combo',
      isVoltron:   ov === 'voltron',
    };
  }
  if (ov === 'custom') {
    return {
      edhrecTheme: '',
      isGraveyard: false, isTokens: false, isArtifacts: false, isCounters: false,
      isLifegain: false, isRamp: false, isControl: false, isCombo: false, isVoltron: false,
    };
  }
  return _autoDetectArchetype(deck);
}

function _archetypeLabel(a) {
  const parts = [];
  if (a.isVoltron)   parts.push('Voltron');
  if (a.isCombo)     parts.push('Combo');
  if (a.isControl)   parts.push('Control');
  if (a.isGraveyard) parts.push('Graveyard');
  if (a.isTokens)    parts.push('Tokens');
  if (a.isArtifacts) parts.push('Artifacts');
  if (a.isCounters)  parts.push('Counters');
  if (a.isLifegain)  parts.push('Lifegain');
  if (a.isRamp)      parts.push('Ramp');
  return parts.length ? parts.join(' · ') : 'Goodstuff';
}

function _onCutArchetypeChange(value) {
  _deckCutArchetypeOverride = value;
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (value === 'custom' && deck) {
    _deckCutThresholdOverrides = { ..._loadCutPrefsForDeck(deck.id).thresholds };
  } else {
    _deckCutThresholdOverrides = {};
  }
  if (deck) _saveCutPrefsForDeck(deck.id);
  if (deck) {
    _renderCutSuggestions(deck);
    _renderAddSuggestions(deck);
    _refreshOpenThresholdEditors(deck);
  }
}

// Shared role-target editor used by both the Cuts and Adds panels (one threshold model).
function _renderThresholdEditorInto(deck, elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  const base = _computeBaseThresholds(deck);
  const effective = _computeCutThresholds(deck);
  const tags = Object.keys(base);
  el.innerHTML = `<div class="cut-threshold-grid">
    ${tags.map(tag => {
      const delta = effective[tag] - base[tag];
      const hint = delta !== 0 ? ` title="Slider adjusts to ${effective[tag]} (${delta > 0 ? '+' : ''}${delta})"` : '';
      const safeTag = String(tag).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return `<label class="cut-threshold-cell">
        <span class="cut-threshold-label">${tag}${delta !== 0 ? `<span class="cut-threshold-delta">${delta > 0 ? '+' : ''}${delta}</span>` : ''}</span>
        <input type="number" min="0" max="60" value="${base[tag]}"
          class="cut-threshold-input"${hint}
          oninput="_onCutThresholdInput('${safeTag}', this)"
          onchange="_onCutThresholdInput('${safeTag}', this)">
      </label>`;
    }).join('')}
  </div>
  <div style="padding:.35rem .75rem .5rem;border-top:1px solid var(--border1)">
    <button class="btn btn-ghost btn-sm" onclick="_resetCutThresholds()" style="font-size:.72rem">Reset to archetype defaults</button>
  </div>`;
}

function _renderCutThresholdEditorContent(deck) { _renderThresholdEditorInto(deck, 'deckCutThresholdEditor'); }
function _renderAddThresholdEditorContent(deck) { _renderThresholdEditorInto(deck, 'deckAddThresholdEditor'); }

// Re-render whichever target editors are currently open (keeps Cuts/Adds editors in sync).
function _refreshOpenThresholdEditors(deck) {
  for (const id of ['deckCutThresholdEditor', 'deckAddThresholdEditor']) {
    const ed = document.getElementById(id);
    if (ed && ed.style.display !== 'none') _renderThresholdEditorInto(deck, id);
  }
}

function _toggleAddThresholdEditor() {
  const el = document.getElementById('deckAddThresholdEditor');
  const btn = document.getElementById('deckAddThresholdBtn');
  if (!el) return;
  const open = el.style.display !== 'none';
  if (open) {
    el.style.display = 'none';
    if (btn) {
      btn.classList.remove('active');
      btn.setAttribute('aria-pressed', 'false');
    }
    return;
  }
  // Load prefs before opening — _ensureCutPrefsForDeck may close editors on deck change.
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) _ensureCutPrefsForDeck(deck);
  el.style.display = '';
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  }
  if (deck) _renderAddThresholdEditorContent(deck);
}

function setDeckCutPlaystyleStep(step) {
  const s = Math.max(-7, Math.min(7, Math.round(step)));
  _deckCutPlaystyleStep = s;
  try { localStorage.setItem('mtg_deck_cut_playstyle_v2', s); } catch { /* quota */ }
  const deck = typeof activeDeckId !== 'undefined' && activeDeckId
    ? (typeof decks !== 'undefined' ? decks : []).find(d => d.id === activeDeckId)
    : null;
  if (deck) {
    if (typeof normalizeDeckPlan === 'function') {
      deck.plan = normalizeDeckPlan({ ...(deck.plan || {}), playstyleS: s });
    }
    _renderCutSuggestions(deck); _renderAddSuggestions(deck); _refreshOpenThresholdEditors(deck);
  }
}

function _toggleCutThresholdEditor() {
  const el = document.getElementById('deckCutThresholdEditor');
  const btn = document.getElementById('deckCutThresholdBtn');
  if (!el) return;
  const open = el.style.display !== 'none';
  if (open) {
    el.style.display = 'none';
    if (btn) {
      btn.classList.remove('active');
      btn.setAttribute('aria-pressed', 'false');
    }
    return;
  }
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) _ensureCutPrefsForDeck(deck);
  el.style.display = '';
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  }
  if (deck) _renderCutThresholdEditorContent(deck);
}

/** Commit a role-target field (oninput + onchange — iOS number inputs can miss one). */
function _onCutThresholdInput(tag, el) {
  const raw = el && el.value;
  const n = raw === '' || raw == null ? 0 : Number(raw);
  if (!Number.isFinite(n) || n < 0) return;
  _setCutThreshold(tag, Math.min(60, Math.floor(n)));
}

function _setCutThreshold(tag, val) {
  const n = _parseThresholdNumber(val);
  if (n != null) _deckCutThresholdOverrides[tag] = n;
  else delete _deckCutThresholdOverrides[tag];
  _deckCutArchetypeOverride = 'custom';
  _syncCutArchetypeSelects();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) {
    _saveCutPrefsForDeck(deck.id);
    _renderCutSuggestions(deck);
    _renderAddSuggestions(deck);
  }
}

function _resetCutThresholds() {
  _deckCutThresholdOverrides = {};
  _deckCutArchetypeOverride = '';
  _syncCutArchetypeSelects();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) {
    const all = _readAllCutPrefs();
    if (all[deck.id]) {
      all[deck.id] = { archetype: '', thresholds: {} };
      try { localStorage.setItem(DECK_CUT_PREFS_KEY, JSON.stringify(all)); } catch { /* quota */ }
    }
    _renderCutSuggestions(deck);
    _renderAddSuggestions(deck);
    _refreshOpenThresholdEditors(deck);
  }
}

// Base template: Command Zone defaults → archetype → custom. No slider.
function _computeBaseThresholds(deck) {
  const t = {
    'Ramp': 10, 'Card Draw': 10, 'Removal': 10,
    'Board Wipe': 3, 'Plan': 30, 'Tutor': 2, 'Counterspell': 3,
    'Protection': 3, 'Recursion': 3,
  };
  const a = _detectDeckArchetype(deck);
  if (a.isGraveyard) { t['Recursion'] = 8; t['Board Wipe'] = 2; t['Removal'] = 7; }
  if (a.isTokens)    { t['Board Wipe'] = 2; t['Removal'] = 7; }
  if (a.isArtifacts) { t['Ramp'] = 13; t['Tutor'] = 5; t['Recursion'] = 5; }
  if (a.isCounters)  { t['Protection'] = 6; t['Board Wipe'] = 2; }
  if (a.isLifegain)  { t['Protection'] = 5; t['Card Draw'] = 11; }
  if (a.isRamp)      { t['Ramp'] = 15; t['Card Draw'] = 11; }
  if (a.isControl)   { t['Counterspell'] = 8; t['Removal'] = 11; t['Board Wipe'] = 5; }
  if (a.isCombo)     { t['Tutor'] = 7; t['Counterspell'] = 5; t['Ramp'] = 12; t['Board Wipe'] = 2; }
  if (a.isVoltron)   { t['Protection'] = 8; t['Board Wipe'] = 1; t['Removal'] = 9; }
  // Custom user values sit on top of archetype (0 is meaningful — do not use || defaults)
  for (const [tag, val] of Object.entries(_deckCutThresholdOverrides)) {
    const n = _parseThresholdNumber(val);
    if (n != null) t[tag] = n;
  }
  // CP-Q31: confirmed plan roles replace the static table (Modified A) when present.
  try {
    const plan = typeof getDeckPlan === 'function' ? getDeckPlan(deck) : null;
    if (plan && typeof isPlanConfirmed === 'function' && isPlanConfirmed(plan)
        && Array.isArray(plan.confirmedRoles) && plan.confirmedRoles.some(r => r && r.checked !== false)
        && typeof thresholdsFromConfirmedPlan === 'function') {
      const next = thresholdsFromConfirmedPlan(plan, t);
      // Theme B: when R* is set and Ramp is an active ideal, prefer early-ramp R* for Ramp.
      if (plan.earlyRampIdeal != null && next.Ramp != null) {
        next.Ramp = Math.max(0, Math.round(Number(plan.earlyRampIdeal)) || 0);
      }
      return next;
    }
  } catch (_) { /* keep archetype table */ }
  return t;
}

// Effective thresholds: base template + slider nudge on top. The slider has 7
// stops per side but ±7 lands exactly where the original ±3 did — each stop
// applies 3/7 of the original per-step nudge, coefficients unchanged.
function _computeCutThresholds(deck) {
  const t = _computeBaseThresholds(deck);
  const step = _deckCutPlaystyleStep * (3 / 7);
  if (step < 0) {
    const a = Math.abs(step);
    t['Ramp']       = Math.max(0, Math.round(t['Ramp']       - 0.5  * a));
    t['Card Draw']  = Math.max(0, Math.round(t['Card Draw']  + 0.5  * a));
    t['Removal']    = Math.max(0, Math.round(t['Removal']    - 0.5  * a));
    t['Board Wipe'] = Math.max(0, Math.round(t['Board Wipe'] - 1.0  * a));
    t['Plan']       = Math.max(0, Math.round(t['Plan']       + 2.84 * a));
  } else if (step > 0) {
    t['Ramp']       = Math.round(t['Ramp']       + 0.5  * step);
    t['Card Draw']  = Math.round(t['Card Draw']  + 0.5  * step);
    t['Removal']    = Math.round(t['Removal']    + 0.34 * step);
    t['Board Wipe'] = Math.round(t['Board Wipe'] + 0.34 * step);
    t['Plan']       = Math.max(0, Math.round(t['Plan'] - 2.68 * step));
  }
  return t;
}

function _buildCutReason(card, tags, surplusTag, roleCount, thresholds, cmdCmc, noRole, bucketExcess, planCount) {
  const cmc = card.cmc || 0;
  const timingNote = cmc === cmdCmc && cmdCmc > 0 ? `, same turn as your ${cmdCmc}-MV commander` : '';
  const overCurve = bucketExcess > 0.05;
  if (noRole) {
    const pt = thresholds['Plan'] ?? 30;
    const surplusNote = planCount > pt ? ` (${planCount} Plan, ideal ≤${pt})` : '';
    return `No clear role${surplusNote} — MV ${cmc}${overCurve ? ' (over curve)' : ''}`;
  }
  if (surplusTag) {
    const count = roleCount[surplusTag] || 0;
    const thresh = thresholds[surplusTag] ?? '?';
    return `${count} ${surplusTag} (ideal ≤${thresh}) — MV ${cmc}${timingNote}`;
  }
  if (overCurve) return `Over curve at MV ${cmc}${timingNote}`;
  return `High MV (${cmc}) — limited role${timingNote}`;
}

function _suggestCardsToCut(deck) {
  // planned cuts are already leaving — don't re-flag them or count them toward roles
  const cards = (deck.cards || []).filter(c => !_isPlannedCutCard(deck, c));
  const commanderCard = cards.find(c => c.isCommander || (deck.commander && c.name === deck.commander));
  const cmdCmc = commanderCard?.cmc ?? 4;
  const thresholds = _computeCutThresholds(deck);
  // Commander-tribal/theme context, applied inversely to replacements/adds: on-tribe and
  // on-theme cards are shielded from cuts; payoffs gated on an under-supported "whenever
  // you cast …" trigger are better cuts because they're mostly dead in this deck.
  const tribes = _deckTribalTypes(deck);
  const castThemes = _deckCommanderCastThemes(deck);
  const metricCounts = _replacementDeckMetricCounts(deck);

  const roleCount = {};
  for (const card of cards) {
    const tags = _probTagsOnCard(card, deck);
    for (const tag of tags) roleCount[tag] = (roleCount[tag] || 0) + (card.qty || 1);
  }
  // CP-Q26b Protection union for Cuts surplus/deficit counting
  if (typeof cardCountsAsProtection === 'function') {
    let protHave = 0;
    for (const card of cards) {
      if (card.isCommander || (deck.commander && card.name === deck.commander)) continue;
      const tags = _probTagsOnCard(card, deck);
      if (tags.includes('Protection') || cardCountsAsProtection({ roleTags: tags, ir: card.ir })) {
        protHave += (card.qty || 1);
      }
    }
    roleCount.Protection = protHave;
  }

  // Mana curve excess per CMC bucket (0–7+), using the existing ideal-curve pipeline
  const buckets = [0, 1, 2, 3, 4, 5, 6, 7];
  const nonLands = cards.filter(c => typeof _isLandDeckCard === 'function' ? !_isLandDeckCard(c) : !resolveCardTypeLine(c).toLowerCase().includes('land'));
  const curveCounts = buckets.map(b =>
    nonLands.filter(c => Math.min(Math.floor(typeof _effectiveCmc === 'function' ? _effectiveCmc(c) : (c.cmc || 0)), 7) === b)
      .reduce((s, c) => s + (c.qty || 1), 0)
  );
  const curveTotal = curveCounts.reduce((s, n) => s + n, 0) || 1;
  const { idealWeights } = typeof _computeIdealManaCurveContext === 'function'
    ? _computeIdealManaCurveContext(deck, curveCounts)
    : { idealWeights: [0.06, 0.13, 0.20, 0.20, 0.16, 0.12, 0.08, 0.05] };
  const curveExcess = buckets.map((_, i) => (curveCounts[i] / curveTotal) - idealWeights[i]);

  const candidates = cards.filter(c => {
    if (c.isCommander || (deck.commander && c.name === deck.commander)) return false;
    if (_isTokenTypeDeckCard(c)) return false; // tokens aren't real deck cards
    const tl = typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(c) : (c.type || '');
    if (tl && tl.toLowerCase().includes('land')) return false;
    return true;
  });

  // Count "Plan" cards (no utility role tags) and compute surplus vs threshold
  const planCount = candidates.reduce((s, c) => {
    const ct = _probTagsOnCard(c, deck).filter(t => t !== 'Land' && t !== 'Commander');
    return ct.length === 0 ? s + (c.qty || 1) : s;
  }, 0);
  const planSurplus = Math.max(0, planCount - (thresholds['Plan'] ?? 30));

  for (const card of candidates) {
    const tags = _probTagsOnCard(card, deck).filter(t => t !== 'Land' && t !== 'Commander');
    const noRole = tags.length === 0;

    let maxSurplus = 0, surplusTag = '';
    for (const tag of tags) {
      const thresh = thresholds[tag];
      if (thresh == null) continue;
      const surplus = (roleCount[tag] || 0) - thresh;
      if (surplus > maxSurplus) { maxSurplus = surplus; surplusTag = tag; }
    }

    const cmcPenalty = cmdCmc > 0 ? (card.cmc === cmdCmc ? 0.8 : card.cmc > cmdCmc ? 0.4 : 0) : 0;
    const cmcFactor = Math.min((card.cmc || 0) * 0.12, 1.2);
    // Use Plan threshold surplus for no-role cards; floor of 1.5 keeps them as candidates
    const noRoleBonus = noRole ? Math.max(1.5, planSurplus) : 0;
    // More tags = more versatile = less likely to cut
    const multiRoleDiscount = Math.max(0, tags.length - 1) * 0.4;
    // Cheaper cards are more replaceable; $0 → +0.5, $10+ → +0
    const price = typeof getUnitMarketMaxUsd === 'function' ? getUnitMarketMaxUsd(card) : 0;
    const priceBonus = Math.max(0, 1 - price / 10) * 0.5;
    // Curve: how much the card's CMC bucket exceeds the ideal fraction
    const cmcBucket = Math.min(Math.floor(typeof _effectiveCmc === 'function' ? _effectiveCmc(card) : (card.cmc || 0)), 7);
    const bucketExcess = curveExcess[cmcBucket] ?? 0;
    const curvePenalty = Math.min(Math.max(0, bucketExcess) * 5, 1.5);
    // Tribal shield / dead-payoff penalty (commander-tribal decks and cast-trigger gates)
    const blob = _replacementOracleBlob(card);
    let tribalShield = 0;
    if (tribes.length) {
      if (tribes.some(t => _ckCandidateTribes(card).includes(t))) tribalShield += 2;
      if (tribes.some(t => _tribeWordRegex(t).test(blob))) tribalShield += 1;
    }
    const cutTheme = castThemes.find(t => t.test(card));
    const themeShield = cutTheme ? 2 : 0;
    const gate = _replCastTriggerFactor(blob, metricCounts);
    const gatePenalty = (1 - gate.factor) * 2.5;
    card._cutScore = maxSurplus + cmcFactor + cmcPenalty + noRoleBonus - multiRoleDiscount + priceBonus + curvePenalty - tribalShield - themeShield + gatePenalty;
    card._cutBreakdown = {
      noRole, noRoleBonus,
      surplusTag, surplusCount: roleCount[surplusTag] || 0, surplusThresh: thresholds[surplusTag],
      maxSurplus, cmcFactor, cmcPenalty, cmc: card.cmc || 0, cmdCmc,
      curvePenalty, cmcBucket, priceBonus,
      gatePenalty, gateLabel: gate.label, gateHave: gate.have,
      multiRoleDiscount, tagCount: tags.length, tribalShield, themeShield,
      tagList: tags,
    };
    let reason = _buildCutReason(card, tags, surplusTag, roleCount, thresholds, cmdCmc, noRole, bucketExcess, planCount);
    if (gatePenalty > 0.1) reason += ` — payoff needs ${gate.label} (deck has ${gate.have})`;
    if (tribalShield > 0) reason += ' — spared some: fits tribal theme';
    if (themeShield > 0) reason += ` — spared some: feeds commander trigger (${cutTheme.label})`;
    card._cutReason = reason;
  }

  return candidates
    .slice()
    .sort((a, b) => (b._cutScore || 0) - (a._cutScore || 0))
    .slice(0, 5);
}

function _toggleCutPanel() {
  const body = document.getElementById('deckCutSuggestionsBody');
  const btn = document.getElementById('deckCutCollapseBtn');
  if (!body) return;
  const collapsed = body.style.display === 'none';
  body.style.display = collapsed ? '' : 'none';
  // Arrow points right (rotated) while collapsed — matches toggleDeckListCollapse.
  if (btn) btn.classList.toggle('is-rotated', !collapsed);
}

// ── suggestion engine mode (Classic ↔ Hybrid ↔ Semantic) ─────────────────────
// Explicit per-user toggle in Suggested Adds/Cuts headers.
//   Classic  — role-tag heuristics only
//   Hybrid   — Foundation / Hybrid v2 (capability evaluator + readout). Classic + Semantic unchanged.
//   Semantic — partner POST /api/decks/analyze only (no silent fallback)
// Settings Deck Goal toggle is master: when off, header toggle hides and Classic is forced.
const SUGGEST_ALGO_KEY = 'mtg_suggest_algo';
/* Classic is retired. The stored value is a *preference*: 'auto' (the default)
   resolves per deck — Semantic normally, Hybrid once a plan is declared, so a
   plan automatically brings the theme into the suggestions. 'semantic' and
   'hybrid' are explicit overrides. Legacy 'classic' reads as 'auto'. */
function _normalizeSuggestAlgoMode(raw) {
  const v = String(raw || '').toLowerCase();
  if (v === 'hybrid' || v === 'semantic') return v;
  return 'auto';
}
let _suggestAlgoMode = (() => {
  try { return _normalizeSuggestAlgoMode(localStorage.getItem(SUGGEST_ALGO_KEY)); }
  catch { return 'auto'; }
})();

/** True when the open deck has a declared plan (strategy + win condition). */
function _deckHasPlan(deck) {
  const d = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  if (!d) return false;
  return typeof isPlanDeclared === 'function' && isPlanDeclared(d.plan);
}

/** The mode actually used for a render, after resolving 'auto'. */
function _effectiveSuggestAlgoMode() {
  // Plan is hidden for now, so Hybrid (which needs one) is unreachable and
  // Classic is retired — suggestions always run on the semantic engine.
  return 'semantic';
}

function _semanticModeOn() { return _effectiveSuggestAlgoMode() === 'semantic'; }
function _hybridModeOn() { return _effectiveSuggestAlgoMode() === 'hybrid'; }

function setSuggestAlgoMode(mode) {
  let next = _normalizeSuggestAlgoMode(mode);
  if (next === 'hybrid' && !_hybridFeatureEnabled()) next = 'semantic'; // dev switch off
  if (_suggestAlgoMode === next) return;
  _suggestAlgoMode = next;
  try { localStorage.setItem(SUGGEST_ALGO_KEY, next); } catch { /* quota */ }
  _syncSuggestAlgoUI();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) { _renderCutSuggestions(deck); _renderAddSuggestions(deck); }
}

// Active-state on both header toggles + hide the staple-half header controls
// (pool toggle, playstyle sliders, archetype selects, ⚙) in pure Semantic mode.
// Hybrid keeps them visible, since its staple half still uses them.
function _syncSuggestAlgoUI() {
  const mode = _effectiveSuggestAlgoMode();
  const semantic = mode === 'semantic';
  for (const [hybId, semId] of [
    ['deckCutAlgoHybridBtn', 'deckCutAlgoSemanticBtn'],
    ['deckAddAlgoHybridBtn', 'deckAddAlgoSemanticBtn'],
  ]) {
    const h = document.getElementById(hybId);
    const s = document.getElementById(semId);
    if (!s) continue;
    // Only one engine remains, so the whole toggle group is hidden.
    if (s.parentElement) s.parentElement.style.display = 'none';
    s.classList.toggle('active', mode === 'semantic');
    s.setAttribute('aria-pressed', String(mode === 'semantic'));
    if (h) h.style.display = 'none';
  }
  document.querySelectorAll('#tab-decks .suggest-classic-only').forEach(el => {
    el.style.display = semantic ? 'none' : '';
  });
  // The category-targets sliders drive thresholdOverrides on the analyze API —
  // semantic-only; classic has its own ⚙ threshold editor.
  const targetsBtn = document.getElementById('deckAddTargetsBtn');
  if (targetsBtn) {
    targetsBtn.style.display = semantic ? '' : 'none';
    if (!semantic) _closeSuggestTargetsPop();
  }
  // Developer switch: with Hybrid disabled, remove its option from the mode toggles.
  const hybridOn = _hybridFeatureEnabled();
  for (const id of ['deckCutAlgoHybridBtn', 'deckAddAlgoHybridBtn']) {
    const b = document.getElementById(id);
    if (b) b.style.display = hybridOn ? '' : 'none';
  }
  // Analysis-basis toggle (Now / After swaps): semantic-only, and only when the deck
  // actually has planned swaps to project.
  const projWrap = document.getElementById('deckAnalyzeProjToggle');
  if (projWrap) {
    const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    const show = semantic && deck && _deckSwapsEnabled(deck)
      && !!(((deck.adds || []).length) || ((deck.cuts || []).length));
    projWrap.style.display = show ? '' : 'none';
    const proj = _analyzeProjMode === 'projected';
    const nowB = document.getElementById('deckAnalyzeNowBtn');
    const projB = document.getElementById('deckAnalyzeProjBtn');
    if (nowB) { nowB.classList.toggle('active', !proj); nowB.setAttribute('aria-pressed', String(!proj)); }
    if (projB) { projB.classList.toggle('active', proj); projB.setAttribute('aria-pressed', String(proj)); }
  }
}

const _SUGGEST_E2_UNAVAILABLE_HTML =
  '<div class="deck-tab-muted" style="padding:.75rem 1rem">Semantic analysis is unavailable for this deck' +
  ' (offline, or too many of its cards have no semantics data yet) — switch to Classic for role-tag suggestions.</div>';

// ── suggestion feedback (speech-bubble on semantic adds) ─────────────────────
function _toggleSuggestFeedback(btn) {
  const item = btn.closest('.suggest-item');
  const strip = item && item.querySelector('.suggest-feedback');
  if (!strip) return;
  const open = strip.style.display !== 'none';
  strip.style.display = open ? 'none' : 'flex';
  if (!open) { const inp = strip.querySelector('input'); if (inp) inp.focus(); }
}

async function _sendSuggestFeedback(btn) {
  const strip = btn.closest('.suggest-feedback');
  const input = strip && strip.querySelector('input');
  const text = (input && input.value || '').trim();
  if (!text) { showNotif('Type a little feedback first', true); return; }
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  // attach the rendered recommendation snapshot: full score breakdown, rank among the
  // shown adds, analysis basis (now/projected), and the co-shown list — so the feedback
  // stays reviewable even after the deck or the semantics data changes
  let context = null;
  const ctx = _e2FeedbackCtx;
  if (ctx && deck && String(ctx.deckId) === String(deck.id)) {
    const mine = (ctx.adds || []).find(a => a.name === (strip.dataset.card || ''));
    if (strip.dataset.kind === 'cut') {
      // Cuts are not in ctx.adds — record the list they came from explicitly.
      context = {
        kind: 'cut', basis: ctx.basis, goals: ctx.goals,
        rank: Number(strip.dataset.rank) || null,
        of: Number(strip.dataset.of) || null,
      };
    } else if (mine) {
      context = {
        basis: ctx.basis, goals: ctx.goals, rank: mine.rank, of: ctx.adds.length,
        breakdown: mine.breakdown, reasons: mine.reasons,
        shown: ctx.adds.map(a => ({ rank: a.rank, name: a.name, score: a.score })),
      };
    }
  }
  btn.disabled = true;
  try {
    const res = await fetch(mtgApiRoot() + '/decks/suggestion-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        deckId: deck && deck.id != null ? deck.id : null,
        cardName: strip.dataset.card || '',
        score: Number(strip.dataset.score) || null,
        goal: strip.dataset.goal || null,
        engine: 'semantic',
        feedback: text,
        context,
      }),
    });
    if (!res.ok) throw new Error('save failed');
    const saved = await res.json().catch(() => null);
    input.value = '';
    strip.style.display = 'none';
    showNotif(saved && saved.id ? `Feedback #${saved.id} saved — thanks` : 'Feedback saved — thanks');
  } catch (_) {
    showNotif('Could not save feedback', true);
  } finally {
    btn.disabled = false;
  }
}

// ── planning-zone awareness ───────────────────────────────────────────────────
// Names on the planned-adds board — never re-suggest what the user already decided.
function _plannedAddNames(deck) {
  const s = new Set();
  for (const a of deck?.adds || []) { const n = String(a?.name || '').toLowerCase(); if (n) s.add(n); }
  return s;
}

function _isPlannedCutCard(deck, card) {
  return (deck?.cuts || []).some(slot => _deckCardMatchesSlot(slot, card));
}

// Projected list: main deck minus planned cuts plus planned adds — the deck as it
// will be once swaps are applied. Cut qty is respected (via effective planned cuts).
function _projectedDeckCards(deck) {
  const qtyOf = c => (c?.qty == null || c.qty === '' ? 1 : Math.max(0, Number(c.qty) || 0));
  const out = (deck?.cards || []).map(c => ({ ...c, qty: qtyOf(c) }));
  const cuts = typeof _effectivePlannedCuts === 'function'
    ? _effectivePlannedCuts(deck)
    : (deck?.cuts || []);
  for (const slot of cuts) {
    let remaining = qtyOf(slot);
    for (const c of out) {
      if (remaining <= 0) break;
      if (!(c.qty > 0 && _deckCardMatchesSlot(slot, c))) continue;
      const take = Math.min(c.qty, remaining);
      c.qty -= take;
      remaining -= take;
    }
  }
  const kept = out.filter(c => c.qty > 0);
  for (const a of deck?.adds || []) {
    if (!a?.name) continue;
    kept.push({ ...a, qty: qtyOf(a), isCommander: false });
  }
  return kept;
}

/**
 * Deck view for Commander Gameplan: planned adds count as mainboard, planned cuts
 * do not. When Adds & Cuts is off (or the plan is empty), returns the deck as-is.
 */
function _gameplanDeckView(deck) {
  if (!deck) return deck;
  if (typeof _deckSwapsEnabled === 'function' && !_deckSwapsEnabled(deck)) return deck;
  const hasPlan = !!(((deck.adds || []).length) || ((deck.cuts || []).length));
  if (!hasPlan) return deck;
  return { ...deck, cards: _projectedDeckCards(deck), _gameplanAfterSwaps: true };
}

// Analysis basis: the deck as-is ('now') or after applying planned swaps ('projected').
const ANALYZE_PROJ_KEY = 'mtg_analyze_projected';
let _analyzeProjMode = (() => {
  try { return localStorage.getItem(ANALYZE_PROJ_KEY) === 'projected' ? 'projected' : 'now'; }
  catch { return 'now'; }
})();

function _analyzeProjected(deck) {
  return _analyzeProjMode === 'projected' && _semanticModeOn() && _deckSwapsEnabled(deck)
    && !!(((deck?.adds || []).length) || ((deck?.cuts || []).length));
}

function setAnalyzeProjMode(mode) {
  const next = mode === 'projected' ? 'projected' : 'now';
  if (_analyzeProjMode === next) return;
  _analyzeProjMode = next;
  try { localStorage.setItem(ANALYZE_PROJ_KEY, next); } catch { /* quota */ }
  _e2AnalysisCache = { key: null, data: null, promise: null };
  _syncSuggestAlgoUI();
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) { _renderCutSuggestions(deck); _renderAddSuggestions(deck); }
}

// ── engine2 semantic analysis client (POST /api/decks/analyze) ────────────────
// Deterministic server-side analysis over precomputed card semantics: deck goal,
// synergy-aware cuts, and on-plan adds. Only called in semantic mode.
let _e2AnalysisCache = { key: null, data: null, promise: null };

/** The cached analysis, but only when it belongs to THIS deck. The cache is a
 * single slot keyed by deck + list; reading `.data` blind paints one deck's goals
 * onto the next deck opened. */
function _e2CachedAnalysis(deck) {
  if (!deck || !_e2AnalysisCache || !_e2AnalysisCache.data) return null;
  try {
    return _e2AnalysisCache.key === _e2AnalysisKey(deck) ? _e2AnalysisCache.data : null;
  } catch (_) {
    return null;
  }
}

function _e2AnalysisKey(deck) {
  const list = _analyzeProjected(deck) ? _projectedDeckCards(deck) : (deck.cards || []);
  const cards = list.map(c => `${c.name}x${c.qty || 1}`).sort().join('|');
  // Targets, focus and the price cap all change the answer for the same list, so
  // they are part of the key — otherwise an edit would keep serving stale results.
  const ov = _semanticThresholdOverrides(deck, list);
  const ovSig = ov ? Object.keys(ov).sort().map(k => `${k}=${ov[k]}`).join(',') : '';
  const focus = _semanticFocusCat(deck) || '';
  const cap = _semanticMaxPrice(deck);
  const vendor = typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg';
  return `${deck.id}::${_analyzeProjected(deck) ? 'proj' : 'now'}::${cards}::${ovSig}`
    + `::${focus}::${cap == null ? 'any' : cap}::${vendor}`;
}

async function _e2Analyze(deck) {
  if (!_semanticModeOn()) return null;
  const key = _e2AnalysisKey(deck);
  if (_e2AnalysisCache.key === key) {
    return _e2AnalysisCache.promise ? _e2AnalysisCache.promise : _e2AnalysisCache.data;
  }
  const promise = (async () => {
    try {
      const list = _analyzeProjected(deck) ? _projectedDeckCards(deck) : (deck.cards || []);
      const commander = list.find(c => c.isCommander)?.name || deck.commander || null;
      const ownedNames = [];
      if (typeof _ownershipCollection === 'function') {
        const seen = new Set();
        for (const c of _ownershipCollection()) {
          const nm = (c.name || '').toLowerCase();
          if (nm && !seen.has(nm)) { seen.add(nm); ownedNames.push(nm); }
        }
      }
      const payload = {
        cards: list.map(c => ({ name: c.name, count: c.qty || 1, isCommander: !!c.isCommander })),
        commander,
        // Semantic mode ignores the classic playstyle slider (it's hidden in this
        // mode) — a saved slider position must not invisibly shift the targets.
        playstyleStep: 0,
        ownedNames,
        // maxCardPrice is a hard cap; flagAbove only marks a pick as pricey. The
        // vendor is the one the app displays, so the cap is measured in the same
        // number the row shows.
        budget: { maxCardPrice: _semanticMaxPrice(deck), flagAbove: 5 },
        priceVendor: typeof getPrimaryPriceVendor === 'function' ? getPrimaryPriceVendor() : 'tcg',
      };
      // Per-deck category targets from the sliders dropdown; the server applies
      // them after its own goal/playstyle adjustments (engine2/thresholds.js).
      const overrides = _semanticThresholdOverrides(deck, list);
      if (overrides) payload.thresholdOverrides = overrides;
      // Focus retrieves by role instead of by the deck's wanted axes, so the list
      // is every card in the category rather than the few the plan already wanted.
      const focusCat = _semanticFocusCat(deck);
      if (focusCat) payload.focusCategory = focusCat;
      const reqInit = {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      };
      let res = await fetch('/api/decks/analyze', reqInit);
      if (res.status === 429) {
        // The endpoint allows 1 request/second per account — a quick pair of
        // slider commits can brush it. One retry beats blanking the panel.
        await new Promise(r => setTimeout(r, 1100));
        res = await fetch('/api/decks/analyze', reqInit);
      }
      if (!res.ok) return null;
      const data = await res.json();
      // Low semantics coverage → classic heuristics know this deck better.
      if (!data || (data.coverage?.semantics ?? 0) < 0.7) return null;
      return data;
    } catch (_) {
      return null; // offline / endpoint missing — classic path takes over
    }
  })();
  _e2AnalysisCache = { key, data: null, promise };
  const data = await promise;
  _e2AnalysisCache = { key, data, promise: null };
  return data;
}

// Compact goal readout injected above the Suggested Adds panel.
function _renderDeckGoalReadout(deck, e2) {
  const panel = document.getElementById('deckAddSuggestionsPanel');
  if (!panel || !panel.parentNode) return;
  let el = document.getElementById('deckGoalReadout');
  const top = e2 && e2.goals && e2.goals[0];
  if (!_semanticModeOn() || !top) { if (el) el.style.display = 'none'; return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'deckGoalReadout';
  }
  // Always re-seat it at the top of the pane rather than just above the Adds
  // panel. Suggested Cuts sits before Adds and only appears once the deck goes
  // over 100, so anchoring to Adds stranded the goal between the two lists
  // exactly when both were on screen.
  const pane = document.getElementById('deckTabPane-suggestions') || panel.parentNode;
  if (pane && pane.firstElementChild !== el) pane.insertBefore(el, pane.firstElementChild);
  el.className = 'deck-goal-card';
  el.style.cssText = '';
  el.style.display = '';

  // Game plan readout (server engine2/gameplan.js — English lines only): the engine,
  // what the deck spends its output on, and the weakest link in that chain.
  const planLines = (e2.gameplan && Array.isArray(e2.gameplan.lines)) ? e2.gameplan.lines.slice(0, 4) : [];
  const planHtml = planLines.length
    ? `<ul class="deck-goal-plan">${planLines.map(l => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
    : '';
  const comboHtml = (e2.combos || []).slice(0, 2).map(c =>
    `<div class="deck-goal-combo">Combo detected: <span>${escapeHtml(c.label || c.key)}</span> — ${escapeHtml((c.members || []).join(' + '))}</div>`
  ).join('');
  const second = e2.goals[1];
  // Match % is plain text on the verdict scale — blue reads as a strong match,
  // purple as a weak one, same as every other score in the rework.
  // _lgxVerdictColor takes high = good (blue) / low = bad (purple), so the
  // confidence goes in directly — a 93% match must read blue, not purple.
  const matchHtml = (label, p) => {
    const v = Math.round((p || 0) * 100);
    return `<span class="deck-goal-match" style="color:${_lgxVerdictColor(p || 0)}">${v}% match</span>`;
  };
  const secondBit = second && (second.confidence || 0) >= 0.85
    ? `<span class="deck-goal-sep">·</span><span class="deck-goal-kicker">secondary</span>`
      + `<span class="deck-goal-name deck-goal-name--second">${escapeHtml(second.label || second.goal)}</span>`
      + matchHtml('', second.confidence)
    : '';
  // always disambiguate WHICH deck was analyzed once a planning board exists —
  // "goal: wheels" while every wheel sits in the planned-cuts zone reads as a bug
  const projBit = '';
  el.innerHTML =
    `<div class="deck-goal-head">`
    + `<span class="deck-goal-kicker">Deck goal</span>`
    + `<span class="deck-goal-name">${escapeHtml(top.label || top.goal)}</span>`
    + matchHtml('', top.confidence)
    + `${projBit}${secondBit}</div>`
    + `<div class="deck-goal-summary">${escapeHtml(top.summary || '')}</div>` + planHtml + comboHtml;
}

// ── Semantic category targets (sliders dropdown on the Suggested Adds header) ─
// Per-deck card-count targets for the suggestion categories. Saved targets go to
// /api/decks/analyze as thresholdOverrides (applied server-side after the goal
// and playstyle adjustments); whatever the sliders leave unallocated of the
// 100-minus-lands slots flows into the deck's Plan target automatically.
const SEMANTIC_TARGETS_KEY = 'mtg_semantic_targets';
// Mirrors engine2/thresholds.js BASE_THRESHOLDS, minus Plan — Plan is derived.
const _SEM_TARGET_BASE = {
  Ramp: 10, 'Card Draw': 10, Removal: 10, Counterspell: 3, Protection: 3,
  'Board Wipe': 3, Tutor: 2, Recursion: 3,
};
// Every category is steerable — nothing is reserved. Order = slider order.
const _SEM_ALL_CATS = [
  'Ramp', 'Card Draw', 'Removal', 'Counterspell', 'Protection',
  'Board Wipe', 'Tutor', 'Recursion',
];
const _SEM_CAT_LABELS = { Counterspell: 'Counterspells', 'Board Wipe': 'Board Wipes', Tutor: 'Tutors' };
const _SEM_SLIDER_MAX = {
  Ramp: 20, 'Card Draw': 20, Removal: 20, Counterspell: 15, Protection: 15,
  'Board Wipe': 10, Tutor: 10, Recursion: 12,
};
// Max-price stops: tight where cheap cards live, coarse up top. Past the last
// stop the cap is off ("Any").
const _SEM_PRICE_LADDER = [
  0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 75, 100,
];

function _semPriceFromStep(step) {
  const i = Math.max(0, Math.min(_SEM_PRICE_LADDER.length, Math.round(Number(step) || 0)));
  return i >= _SEM_PRICE_LADDER.length ? null : _SEM_PRICE_LADDER[i];
}

function _semPriceToStep(price) {
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) return _SEM_PRICE_LADDER.length; // "Any"
  // Nearest stop at or above the saved number, so a restored cap never loosens.
  const i = _SEM_PRICE_LADDER.findIndex(v => v >= p - 1e-9);
  return i === -1 ? _SEM_PRICE_LADDER.length : i;
}

function _semPriceLabel(price) {
  return price == null ? 'Any' : `$${Number(price).toFixed(2)}`;
}

function _readAllSemanticTargets() {
  try {
    const raw = localStorage.getItem(SEMANTIC_TARGETS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    return all && typeof all === 'object' ? all : {};
  } catch (_) { return {}; }
}

/** {targets:{cat:n}, focus:cat|null, maxPrice:number|null} for this deck, or
 * null when the user has never touched the panel. Any of the three may be
 * absent — a focus alone is a valid saved state. */
function _semanticTargetsForDeck(deckId) {
  if (deckId == null) return null;
  const e = _readAllSemanticTargets()[String(deckId)];
  if (!e || typeof e !== 'object') return null;
  const targets = (e.targets && typeof e.targets === 'object') ? e.targets : {};
  const focus = _SEM_ALL_CATS.includes(e.focus) ? e.focus : null;
  const maxPrice = Number.isFinite(Number(e.maxPrice)) && Number(e.maxPrice) > 0 ? Number(e.maxPrice) : null;
  if (!Object.keys(targets).length && !focus && maxPrice == null) return null;
  return { targets, focus, maxPrice };
}

function _semanticFocusCat(deck) {
  const saved = deck ? _semanticTargetsForDeck(deck.id) : null;
  return saved ? saved.focus : null;
}

function _semanticMaxPrice(deck) {
  const saved = deck ? _semanticTargetsForDeck(deck.id) : null;
  return saved ? saved.maxPrice : null;
}

function _saveSemanticTargetsForDeck(deckId, entry) {
  if (deckId == null) return;
  const all = _readAllSemanticTargets();
  if (entry) all[String(deckId)] = entry;
  else delete all[String(deckId)];
  try { localStorage.setItem(SEMANTIC_TARGETS_KEY, JSON.stringify(all)); } catch (_) { /* quota */ }
}

function _semanticLandCount(list) {
  return (list || []).reduce((s, c) => s + (_isLandCardSafe(c) ? (c.qty || 1) : 0), 0);
}

/** Saved targets → the thresholdOverrides payload for THIS analyzed list, with
 * the rest of the non-land slots allocated to Plan. Null when nothing is saved. */
function _semanticThresholdOverrides(deck, list) {
  const saved = deck ? _semanticTargetsForDeck(deck.id) : null;
  if (!saved) return null;
  const out = {};
  let total = 0;
  for (const cat of Object.keys(_SEM_TARGET_BASE)) {
    const v = Number(saved.targets[cat]);
    if (!Number.isFinite(v)) continue;
    out[cat] = Math.max(0, Math.round(v));
    total += out[cat];
  }
  if (!Object.keys(out).length) return null;
  out.Plan = Math.max(0, 100 - _semanticLandCount(list) - total);
  return out;
}

// ── the dropdown itself ──────────────────────────────────────────────────────
let _suggTargetsCommitTimer = null;

function _suggTargetsPop() { return document.getElementById('deckAddTargetsPop'); }

/** Light the header button while a focus or a price cap is narrowing the list —
 * a filtered panel must never look like an unfiltered one. */
function _syncSuggestTargetsBtn(deck) {
  const btn = document.getElementById('deckAddTargetsBtn');
  if (!btn) return;
  const d = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  const focus = d ? _semanticFocusCat(d) : null;
  const cap = d ? _semanticMaxPrice(d) : null;
  const on = !!focus || cap != null;
  btn.classList.toggle('has-filters', on);
  const bits = [];
  if (focus) bits.push(`focused on ${_SEM_CAT_LABELS[focus] || focus}`);
  if (cap != null) bits.push(`max ${_semPriceLabel(cap)}`);
  btn.title = on
    ? `Suggestion targets — ${bits.join(', ')}`
    : 'Suggestion targets — how many cards to aim for in each category';
}

function _toggleSuggestTargetsPop(ev) {
  if (ev) ev.stopPropagation();
  const pop = _suggTargetsPop();
  if (pop && pop.classList.contains('open')) _closeSuggestTargetsPop();
  else _openSuggestTargetsPop();
}

function _openSuggestTargetsPop() {
  const btn = document.getElementById('deckAddTargetsBtn');
  if (!btn) return;
  let pop = _suggTargetsPop();
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'deckAddTargetsPop';
    // .deck-options-dropdown brings the frosted overlay treatment along; the
    // panel clips absolute children (overflow:hidden), so it lives on <body>
    // as position:fixed, anchored to the button below.
    pop.className = 'deck-options-dropdown suggest-targets-pop';
    document.body.appendChild(pop);
  }
  _renderSuggestTargetsPop();
  pop.classList.add('open');
  btn.classList.add('active');
  btn.setAttribute('aria-expanded', 'true');
  _positionSuggestTargetsPop();
}

/** Anchor the fixed-position panel under its trigger, flipping above when the
 * room below is tight. Re-run on scroll/resize: a slider edit re-renders the
 * suggestion list underneath, and a panel that closed on that would shut itself
 * every time the list it controls got shorter. */
function _positionSuggestTargetsPop() {
  const pop = _suggTargetsPop();
  const btn = document.getElementById('deckAddTargetsBtn');
  if (!pop || !btn) return;
  const r = btn.getBoundingClientRect();
  const margin = 12;
  pop.style.right = Math.max(10, Math.round(window.innerWidth - r.right)) + 'px';
  const below = window.innerHeight - r.bottom - margin;
  const above = r.top - margin;
  const flip = below < 220 && above > below;
  pop.style.maxHeight = Math.min(560, Math.max(160, flip ? above : below)) + 'px';
  if (flip) {
    pop.style.top = 'auto';
    pop.style.bottom = Math.round(window.innerHeight - r.top + 6) + 'px';
  } else {
    pop.style.bottom = 'auto';
    pop.style.top = Math.round(r.bottom + 6) + 'px';
  }
}

function _closeSuggestTargetsPop() {
  const pop = _suggTargetsPop();
  if (pop) pop.classList.remove('open');
  const btn = document.getElementById('deckAddTargetsBtn');
  if (btn) {
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
  }
}

function _renderSuggestTargetsPop() {
  const pop = _suggTargetsPop();
  if (!pop) return;
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) { pop.innerHTML = ''; return; }
  const e2 = _e2CachedAnalysis(deck);
  const saved = _semanticTargetsForDeck(deck.id);
  if (!e2 && !saved) {
    pop.innerHTML = '<div class="suggest-target-note">Waiting for the deck analysis — targets appear once it loads.</div>';
    return;
  }
  const thr = (e2 && e2.thresholds) || {};
  const have = (e2 && e2.roleCounts) || {};
  const focus = saved ? saved.focus : null;
  const cur = cat => {
    if (saved && Number.isFinite(Number(saved.targets[cat]))) return Math.max(0, Math.round(Number(saved.targets[cat])));
    if (Number.isFinite(Number(thr[cat]))) return Math.max(0, Math.round(Number(thr[cat])));
    return _SEM_TARGET_BASE[cat];
  };
  // Focus crosshair: one category at a time, so the suggestions can fill it
  // exclusively. Clicking the lit one clears it.
  const focusIcon = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" style="width:13px;height:13px;flex-shrink:0"><circle cx="8" cy="8" r="5.2"/><circle cx="8" cy="8" r="1.6"/><path d="M8 .9v2.2M8 12.9v2.2M.9 8h2.2M12.9 8h2.2"/></svg>`;
  const rows = _SEM_ALL_CATS.map(cat => {
    const v = cur(cat);
    const max = _SEM_SLIDER_MAX[cat] || 20;
    const label = _SEM_CAT_LABELS[cat] || cat;
    const h = Number(have[cat]);
    const haveBit = Number.isFinite(h) ? `<span class="suggest-target-have">${h} in deck</span>` : '';
    const on = focus === cat;
    return `<div class="suggest-target-row${on ? ' is-focused' : ''}">
      <div class="suggest-target-top">
        <button type="button" class="suggest-target-focus${on ? ' active' : ''}" data-focus-cat="${escapeHtml(cat)}"
          aria-pressed="${on}" title="${on ? 'Stop focusing on' : 'Focus suggestions on'} ${escapeHtml(label)}"
          aria-label="${on ? 'Stop focusing on' : 'Focus suggestions on'} ${escapeHtml(label)}"
          onclick="_toggleSuggestFocus('${escapeHtml(cat).replace(/'/g, "\\'")}')">${focusIcon}</button>
        <span class="suggest-target-name">${label}</span>
        ${haveBit}
        <span class="suggest-target-val" data-val-cat="${escapeHtml(cat)}">${v}</span>
      </div>
      <input type="range" min="0" max="${max}" step="1" value="${v}" data-cat="${escapeHtml(cat)}"
        style="--range-fill:${Math.round(Math.min(1, v / max) * 100)}%" aria-label="${label} target"
        oninput="_onSuggestTargetInput(this)" onchange="_onSuggestTargetChanged()">
    </div>`;
  }).join('');
  const list = _analyzeProjected(deck) ? _projectedDeckCards(deck) : (deck.cards || []);
  pop.dataset.lands = String(_semanticLandCount(list));
  const maxPrice = saved ? saved.maxPrice : null;
  const pStep = _semPriceToStep(maxPrice);
  const pMax = _SEM_PRICE_LADDER.length;
  const focusNote = focus
    ? `<div class="suggest-target-note suggest-target-note-focus">Focused on ${escapeHtml(_SEM_CAT_LABELS[focus] || focus)} — suggestions fill that category only.</div>`
    : '';
  pop.innerHTML = `
    <div class="suggest-target-head">
      <span class="suggest-target-title">Suggestion targets</span>
      <button type="button" class="btn btn-ghost btn-sm suggest-target-reset" onclick="_resetSuggestTargets()">Reset</button>
    </div>
    <div class="suggest-target-row suggest-target-price">
      <div class="suggest-target-top">
        <span class="suggest-target-name">Max price</span>
        <span class="suggest-target-have">per card</span>
        <span class="suggest-target-val" id="suggestTargetPriceVal">${_semPriceLabel(maxPrice)}</span>
      </div>
      <input type="range" min="0" max="${pMax}" step="1" value="${pStep}" id="suggestTargetPriceSlider"
        style="--range-fill:${Math.round((pStep / pMax) * 100)}%" aria-label="Maximum price per suggested card"
        oninput="_onSuggestPriceInput(this)" onchange="_onSuggestPriceChanged()">
    </div>
    ${rows}
    ${focusNote}
    <div class="suggest-target-plan">
      <span class="suggest-target-name">Plan — theme &amp; win conditions</span>
      <span class="suggest-target-val" id="suggestTargetPlanVal"></span>
    </div>
    <div class="suggest-target-note" id="suggestTargetPlanNote"></div>`;
  _syncSuggestTargetPlan();
}

/** Recompute the derived Plan target from the live slider positions. */
function _syncSuggestTargetPlan() {
  const pop = _suggTargetsPop();
  if (!pop) return;
  const lands = Number(pop.dataset.lands) || 0;
  let total = 0;
  pop.querySelectorAll('input[type="range"][data-cat]').forEach(inp => { total += Number(inp.value) || 0; });
  const slots = Math.max(0, 100 - lands);
  const plan = slots - total;
  const valEl = document.getElementById('suggestTargetPlanVal');
  const noteEl = document.getElementById('suggestTargetPlanNote');
  if (valEl) valEl.textContent = String(Math.max(0, plan));
  if (!noteEl) return;
  noteEl.classList.toggle('suggest-target-note-over', plan < 0);
  noteEl.textContent = plan >= 0
    ? `${slots} non-land slots (${lands} lands) − ${total} targeted → ${plan} stay on plan`
    : `Targets overshoot the ${slots} non-land slots by ${-plan} — plan drops to 0`;
}

function _onSuggestTargetInput(inp) {
  const max = Number(inp.max) || 20;
  const v = Math.max(0, Math.round(Number(inp.value) || 0));
  inp.style.setProperty('--range-fill', Math.round(Math.min(1, v / max) * 100) + '%');
  const pop = _suggTargetsPop();
  const val = pop && pop.querySelector(`.suggest-target-val[data-val-cat="${inp.dataset.cat}"]`);
  if (val) val.textContent = String(v);
  _syncSuggestTargetPlan();
}

/** Current panel state → the saved entry, keeping whatever `patch` doesn't set. */
function _commitSuggestTargets(deck, patch) {
  const pop = _suggTargetsPop();
  if (!pop || !deck || deck.id == null) return;
  const prev = _semanticTargetsForDeck(deck.id) || { targets: {}, focus: null, maxPrice: null };
  const thr = (_e2CachedAnalysis(deck) || {}).thresholds || {};
  const targets = {};
  pop.querySelectorAll('input[type="range"][data-cat]').forEach(inp => {
    const cat = inp.dataset.cat;
    if (!(cat in _SEM_TARGET_BASE)) return;
    targets[cat] = Math.max(0, Math.round(Number(inp.value) || 0));
  });
  // The panel may not be rendered yet (a focus set from elsewhere) — fall back
  // to what was saved, then to the engine's own target for the category.
  for (const cat of Object.keys(_SEM_TARGET_BASE)) {
    if (targets[cat] != null) continue;
    const carried = Number(prev.targets[cat]);
    const fallback = Number.isFinite(Number(thr[cat])) ? Number(thr[cat]) : _SEM_TARGET_BASE[cat];
    targets[cat] = Math.max(0, Math.round(Number.isFinite(carried) ? carried : fallback));
  }
  const entry = {
    targets,
    focus: prev.focus,
    maxPrice: prev.maxPrice,
    ...(patch || {}),
  };
  _saveSemanticTargetsForDeck(deck.id, entry);
  _syncSuggestTargetsBtn(deck);
}

/** Slider released — persist the positions and re-run the analysis after a beat
 * of quiet (the endpoint allows 1 req/sec). */
function _onSuggestTargetChanged() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) return;
  _commitSuggestTargets(deck);
  _scheduleSuggestTargetRefresh(700);
}

function _onSuggestPriceInput(inp) {
  const max = Number(inp.max) || _SEM_PRICE_LADDER.length;
  const step = Math.max(0, Math.round(Number(inp.value) || 0));
  inp.style.setProperty('--range-fill', Math.round((step / max) * 100) + '%');
  const val = document.getElementById('suggestTargetPriceVal');
  if (val) val.textContent = _semPriceLabel(_semPriceFromStep(step));
}

function _onSuggestPriceChanged() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  const inp = document.getElementById('suggestTargetPriceSlider');
  if (!deck || !inp) return;
  _commitSuggestTargets(deck, { maxPrice: _semPriceFromStep(inp.value) });
  _scheduleSuggestTargetRefresh(700);
}

/** Focus is exclusive: at most one category, and the lit one toggles off. */
function _toggleSuggestFocus(cat) {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck || !_SEM_ALL_CATS.includes(cat)) return;
  const next = _semanticFocusCat(deck) === cat ? null : cat;
  _commitSuggestTargets(deck, { focus: next });
  _renderSuggestTargetsPop();
  _scheduleSuggestTargetRefresh(250);
}

function _resetSuggestTargets() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!deck) return;
  _saveSemanticTargetsForDeck(deck.id, null);
  _renderSuggestTargetsPop();
  _syncSuggestTargetsBtn(deck);
  _scheduleSuggestTargetRefresh(250);
}

function _scheduleSuggestTargetRefresh(delay) {
  if (_suggTargetsCommitTimer) clearTimeout(_suggTargetsCommitTimer);
  _suggTargetsCommitTimer = setTimeout(() => {
    _suggTargetsCommitTimer = null;
    const d = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    if (!d) return;
    _renderCutSuggestions(d);
    _renderAddSuggestions(d);
  }, delay);
}

// Outside click closes. Capture phase on purpose: a focus button re-renders the
// panel from its own onclick, so by the bubble phase e.target is detached and an
// inside click would read as an outside one — the panel shut itself on every
// focus toggle. Capture runs before that re-render, while the node is still in it.
document.addEventListener('click', e => {
  const pop = _suggTargetsPop();
  if (!pop || !pop.classList.contains('open')) return;
  const btn = document.getElementById('deckAddTargetsBtn');
  if ((btn && btn.contains(e.target)) || pop.contains(e.target)) return;
  _closeSuggestTargetsPop();
}, true);
document.addEventListener('scroll', e => {
  const pop = _suggTargetsPop();
  if (!pop || !pop.classList.contains('open')) return;
  const t = e.target;
  if (t && t.nodeType === 1 && t.closest && t.closest('#deckAddTargetsPop')) return;
  // Follow the trigger rather than closing — only give up once it has scrolled
  // out of view, where there is nothing left to anchor to.
  const btn = document.getElementById('deckAddTargetsBtn');
  const r = btn && btn.getBoundingClientRect();
  if (!r || r.bottom < 0 || r.top > window.innerHeight) _closeSuggestTargetsPop();
  else _positionSuggestTargetsPop();
}, true);
window.addEventListener('resize', () => {
  const pop = _suggTargetsPop();
  if (pop && pop.classList.contains('open')) _positionSuggestTargetsPop();
});

async function _renderCutSuggestions(deck) {
  const panel = document.getElementById('deckCutSuggestionsPanel');
  const body = document.getElementById('deckCutSuggestionsBody');
  const badge = document.getElementById('deckCutOverBadge');
  if (!panel || !body) return;

  _ensureCutPrefsForDeck(deck);

  const total = (deck.cards || []).reduce((s, c) => s + (c.qty || 1), 0);
  // over-100 can live in the CURRENT list or in the AFTER-SWAPS build — a 100-card
  // deck with 40 planned adds and 25 planned cuts is 15 over once swaps apply, and
  // hiding the panel there buried exactly the cuts guidance the user needs
  const hasPlan = ((deck.adds || []).length + (deck.cuts || []).length) > 0;
  const projTotal = hasPlan && _deckSwapsEnabled(deck) && typeof _projectedDeckCards === 'function'
    ? _projectedDeckCards(deck).reduce((s, c) => s + (c.qty || 1), 0)
    : total;
  if (total <= 100 && projTotal <= 100) { panel.style.display = 'none'; return; }

  panel.style.display = '';
  if (badge) {
    badge.textContent = total > 100 && projTotal > 100 && projTotal !== total
      ? `${total - 100} over · ${projTotal - 100} after swaps`
      : total > 100 ? `${total - 100} over` : `${projTotal - 100} over after swaps`;
  }
  _syncSuggestAlgoUI();

  // Sync playstyle slider
  const psSlider = document.getElementById('deckCutPlaystyleSlider');
  if (psSlider) psSlider.value = _deckCutPlaystyleStep;

  // Update archetype select: show auto-detected label on the Auto option
  const sel = document.getElementById('deckCutArchetypeSelect');
  if (sel) {
    sel.options[0].text = `Auto: ${_archetypeLabel(_autoDetectArchetype(deck))}`;
    sel.value = _deckCutArchetypeOverride;
  }

  // Explicit engine selection via the Classic/Semantic header toggle — semantic mode
  // renders only semantic results (or says why it can't); no silent fallback.
  if (_semanticModeOn()) {
    const e2 = await _e2Analyze(deck);
    const swapsOnE2 = _deckSwapsEnabled(deck);
    const byName = new Map((deck.cards || []).map(c => [c.name, c]));
    // On the projected basis the weakest cards are often the user's own planned
    // adds — those cuts mean "don't add this" and must render, not silently drop
    // (6 of 8 candidates vanished from a 115-card rebuild before this).
    const addByName = new Map((deck.adds || []).map(s => [s.name, s]));
    const items = (e2 && Array.isArray(e2.cuts) ? e2.cuts : [])
      .map(cut => {
        const card = byName.get(cut.name);
        if (card) return _isPlannedCutCard(deck, card) ? null : { cut, card, plannedAdd: false }; // already decided — don't re-flag
        const slot = addByName.get(cut.name);
        return slot ? { cut, card: slot, plannedAdd: true } : null;
      })
      .filter(Boolean);
    const basisNote = total <= 100 && projTotal > 100 && !_analyzeProjected(deck)
      ? '<div class="deck-tab-muted" style="padding:.4rem 1rem 0;font-size:.72rem">The overage comes from planned swaps — switch the analysis basis to “After swaps” for cuts on the planned build.</div>'
      : '';
    if (!items.length) {
      body.innerHTML = e2
        ? basisNote + '<div class="deck-tab-muted" style="padding:.75rem 1rem">The semantic engine found no cuts to suggest.</div>'
        : _SUGGEST_E2_UNAVAILABLE_HTML;
      return;
    }
    const collIdx = _suggCollectionIndex();
    body.innerHTML = _suggColHeadHtml('Cut') + basisNote + items.map(({ cut, card, plannedAdd }, i) => {
      const uid = (card.uid || card.scryfallId || card.name || '').replace(/'/g, "\\'");
      const sid = card.scryfallId || card.uid || '';
      const displayName = escapeHtml(card.name);
      // signed contribution: negative = actively hurting the deck, and the breakdown
      // lines sum to exactly this number (legacy responses sent it negated — normalize
      // by sign of the breakdown sum so old cached analyses still read correctly)
      const rawScore = Number(cut.score || 0);
      const bdSum = (cut.breakdown || []).reduce((s, bd) => s + (parseFloat(String(bd.val || '').replace('−', '-')) || 0), 0);
      const contribution = (cut.breakdown && cut.breakdown.length && Math.abs(bdSum + rawScore) < Math.abs(bdSum - rawScore))
        ? -rawScore : rawScore;
      const score = (contribution > 0 ? '+' : '') + contribution.toFixed(1);
      const whyLines = (cut.breakdown && cut.breakdown.length)
        ? cut.breakdown.map(bd => ({ text: escapeHtml(bd.text), val: escapeHtml(bd.val || '') }))
        : (cut.reasons || []).map(r => ({ text: escapeHtml(r), val: '' }));
      const why = _suggestWhyDetailHtml('Contribution to this deck', score, whyLines,
        'Semantic engine analysis — positive lines = reasons to keep, negative = reasons to cut; the most negative totals are the strongest cuts');
      const cutOnclick = plannedAdd ? `discardPlannedAdd('${uid}')`
        : swapsOnE2 ? `markPlannedCut('${uid}')` : `adjustDeckCardQtyByUid('${uid}',-1)`;
      const cutTitle = plannedAdd
        ? 'Remove from planned adds — ranked weakest in the planned build'
        : swapsOnE2
          ? 'Mark as a planned cut — stays in the deck until you apply swaps'
          : 'Remove one copy from the deck';
      // Same row shape as Adds: rank, score, name, ownership + price, action,
      // feedback. The feedback strip is tagged kind:'cut' so the stored context
      // says which list a note came from — suggestion_feedback has no column for
      // it, and without the tag a cut would be indistinguishable from an add.
      const cutGoalKey = (e2 && e2.goals && e2.goals[0] && e2.goals[0].goal) || '';
      const fbBtn = `<button type="button" class="btn btn-ghost btn-sm" title="Give feedback on this pick" aria-label="Give feedback on this pick" style="padding:2px 5px;flex-shrink:0" onclick="_toggleSuggestFeedback(this)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg></button>`;
      const fbStrip = `<div class="suggest-feedback" data-kind="cut" data-rank="${i + 1}" data-of="${items.length}" data-card="${escapeHtml(card.name || '')}" data-score="${score}" data-goal="${escapeHtml(cutGoalKey)}" style="display:none;gap:6px;align-items:center;padding:.3rem .75rem .5rem">
          <input type="text" maxlength="500" placeholder="What's right or wrong about this cut?" style="flex:1;font-size:.74rem;padding:4px 8px;background:var(--bg3);border:1px solid var(--border2);border-radius:6px;color:var(--text)" onkeydown="if(event.key==='Enter')_sendSuggestFeedback(this.parentNode.querySelector('button'))">
          <button type="button" class="btn btn-outline btn-sm" style="padding:2px 10px;font-size:.7rem" onclick="_sendSuggestFeedback(this)">Send</button>
        </div>`;
      // Every row shows ownership and price, planned adds included — the chip that
      // used to replace them left those rows with no price at all. That a row is a
      // planned add is still carried by the button's title.
      const ownTag = _suggMetaHtml(
        collIdx.has(String(card.name || '').toLowerCase()),
        _suggCutPrice(card, collIdx));
      return `<div class="suggest-item">
        <div class="cut-candidate-row">
          <span class="suggest-rank" title="Cut rank — the most negative contribution first">${i + 1}</span>
          <button type="button" class="cut-score-badge cut-why-toggle" aria-expanded="false" aria-label="Contribution to this deck ${score}" onclick="_toggleSuggestWhy(this)">${score}</button>
          <span class="cut-card-name" onclick="${sid ? `openCardDetail('${sid}','deck')` : ''}">${displayName}</span>
          ${ownTag}
          <button class="btn btn-outline btn-sm" title="${cutTitle}" onclick="${cutOnclick}">Cut</button>
          ${fbBtn}
        </div>
        ${why}
        ${fbStrip}
      </div>`;
    }).join('');
    return;
  }

  if (total <= 100) {
    // classic engine works off the current list only; the overage is in the planned build
    body.innerHTML = `<div class="deck-tab-muted" style="padding:.75rem 1rem">The current list is at ${total} — the overage comes from planned swaps (${projTotal} after swaps). Switch to the Semantic engine with the “After swaps” basis for cut suggestions on the planned build.</div>`;
    return;
  }

  let cuts = _suggestCardsToCut(deck);
  let foundationEval = null;
  if (_hybridModeOn() && typeof applyFoundationCuts === 'function') {
    try {
      const ctxCut = typeof _computeCutThresholds === 'function' ? _computeCutThresholds(deck) : {};
      const roleCount = {};
      for (const c of (deck.cards || [])) {
        const tags = (typeof _probTagsOnCard === 'function' ? _probTagsOnCard(c, deck) : []).filter(t => t !== 'Land' && t !== 'Commander');
        for (const t of tags) roleCount[t] = (roleCount[t] || 0) + (c.qty || 1);
      }
      foundationEval = _evaluateDeckFoundation(deck, { roleCount, thresholds: ctxCut });
      cuts = applyFoundationCuts(cuts, foundationEval, roleCount, ctxCut).slice(0, 5);
    } catch (_) { /* keep classic cuts */ }
  }
  if (!cuts.length) {
    body.innerHTML = '<div class="deck-tab-muted" style="padding:.75rem 1rem">No obvious cuts found.</div>';
    return;
  }

  // With Adds & Cuts on, "Cut" plans the cut (card stays in the deck) instead of removing it.
  const swapsOn = _deckSwapsEnabled(deck);
  const foundationHtml = (_hybridModeOn() && foundationEval && typeof compactFoundationReadoutHtml === 'function')
    ? compactFoundationReadoutHtml(foundationEval, escapeHtml)
    : '';
  body.innerHTML = foundationHtml + cuts.map(card => {
    const uid = (card.uid || card.scryfallId || '').replace(/'/g, "\\'");
    const sid = card.scryfallId || card.uid || '';
    const displayName = escapeHtml(card.name);
    const score = (card._cutScore || 0).toFixed(1);
    const b = card._cutBreakdown || {};
    const whyLines = _buildCutWhyLines(b);
    if (card._foundationCut && card._foundationCut.why) {
      whyLines.unshift({ text: escapeHtml(card._foundationCut.why), val: '' });
    }
    const footer = `Role tags: ${(b.tagList && b.tagList.length) ? escapeHtml(b.tagList.join(', ')) : '—'}`;
    const why = _suggestWhyDetailHtml('Why cut this', score, whyLines, footer);
    const cutOnclick = swapsOn ? `markPlannedCut('${uid}')` : `adjustDeckCardQtyByUid('${uid}',-1)`;
    const cutTitle = swapsOn
      ? 'Mark as a planned cut — cut individually from Cuts or apply all swaps'
      : 'Remove one copy from the deck';
    return `<div class="suggest-item">
      <div class="cut-candidate-row">
        <button type="button" class="cut-score-badge cut-why-toggle" aria-expanded="false" aria-label="Why cut · score ${score}" onclick="_toggleSuggestWhy(this)">${score}</button>
        <span class="cut-card-name" onclick="openCardDetail('${sid}','deck')">${displayName}</span>
        <button class="btn-danger-ghost" title="${cutTitle}" onclick="${cutOnclick}">Cut</button>
      </div>
      ${why}
    </div>`;
  }).join('');
}

// ── Suggested Adds ───────────────────────────────────────────────────────────
// Inverse of Suggested Cuts: scores candidates by how well they fill the deck's UNDER-target
// roles. Shares the same archetype/playstyle/threshold model (_computeCutThresholds).
// Entry 6 pool modes:
//   Collection — owned collection only; never calls /api/cards/by-roles backfill.
//   All Cards — full local DB ∩ commander CI via /api/cards/adds-catalog; score-only top 8.
// Suggestions that fail the conditional-keyword gate are dropped.
const _ADD_SUGGESTION_COUNT = 16;
let _addSuggestToken = 0;
// last-rendered semantic adds, snapshotted for suggestion feedback (see _sendSuggestFeedback)
let _e2FeedbackCtx = null;

// Entry 6 — Adds candidate pool: Collection (owned only) vs All Cards (full local DB ∩ CI).
const ADDS_POOL_MODE_KEY = 'mtg_adds_pool_mode';
let _addsPoolMode = (() => {
  try {
    const v = localStorage.getItem(ADDS_POOL_MODE_KEY);
    return v === 'all' ? 'all' : 'collection';
  } catch { return 'collection'; }
})();

function getAddsPoolMode() { return _addsPoolMode; }

function applyAddsPrefsFromServer(prefs) {
  const v = prefs?.adds_pool_mode;
  if (v === 'all' || v === 'collection') {
    _addsPoolMode = v;
    try { localStorage.setItem(ADDS_POOL_MODE_KEY, v); } catch { /* quota */ }
  }
  _syncAddsPoolToggleUI();
}

function setAddsPoolMode(mode) {
  if (mode !== 'all' && mode !== 'collection') return;
  if (_addsPoolMode === mode) return;
  _addsPoolMode = mode;
  try { localStorage.setItem(ADDS_POOL_MODE_KEY, mode); } catch { /* quota */ }
  _syncAddsPoolToggleUI();
  save('prefs');
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) _renderAddSuggestions(deck);
}

function _syncAddsPoolToggleUI() {
  const coll = document.getElementById('deckAddsPoolCollectionBtn');
  const all = document.getElementById('deckAddsPoolAllBtn');
  if (!coll || !all) return;
  const isAll = _addsPoolMode === 'all';
  coll.classList.toggle('active', !isAll);
  all.classList.toggle('active', isAll);
  coll.setAttribute('aria-pressed', String(!isAll));
  all.setAttribute('aria-pressed', String(isAll));
}

/** Score-only sort for All Cards; owned-first for Collection backfill path. */
function _addsCompareScored(a, b, { planOnlyBackfill, scoreOnly }) {
  if (!scoreOnly && a.owned !== b.owned) return a.owned ? -1 : 1;
  if (planOnlyBackfill) {
    const pm = (b.s.planMatch || 0) - (a.s.planMatch || 0);
    if (pm) return pm;
  }
  return (b.s.score || 0) - (a.s.score || 0);
}

/** Pick top Adds suggestions after CK gate (testable). */
function _addsSelectTopPicks(ownedScored, unownedScored, opts) {
  const {
    gate, deckPlan, planOnlyBackfill, scoreOnly, count = _ADD_SUGGESTION_COUNT,
  } = opts || {};
  const gateFn = gate || (() => true);
  const pool = [
    ...ownedScored.filter(gateFn),
    ...unownedScored.filter(gateFn),
  ];
  if (typeof applyPlanBudgetToAddsPicks === 'function' && deckPlan
      && deckPlan.roughMaxPerCardBudgetUsd != null) {
    pool.sort((a, b) => _addsCompareScored(a, b, { planOnlyBackfill, scoreOnly }));
    const budgeted = applyPlanBudgetToAddsPicks(pool, deckPlan, count);
    return budgeted.picks;
  }
  if (scoreOnly) {
    pool.sort((a, b) => _addsCompareScored(a, b, { planOnlyBackfill, scoreOnly: true }));
    return pool.slice(0, count);
  }
  const picks = ownedScored.filter(gateFn).slice(0, count);
  if (picks.length < count) {
    picks.push(...unownedScored.filter(gateFn).slice(0, count - picks.length));
  }
  return picks;
}

function _effCmcSafe(c) { return typeof _effectiveCmc === 'function' ? _effectiveCmc(c) : (c.cmc || 0); }
function _isLandCardSafe(c) {
  if (typeof _isLandDeckCard === 'function') return _isLandDeckCard(c);
  const tl = typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(c) : (c.type || c.type_line || '');
  return tl.toLowerCase().includes('land');
}

// Non-land CMC bucket counts (0–7+). Matches Cuts: include commander CMC.
// Plan-count excludes commander + tokens (match Cuts candidate pool); curve includes commander.
function _addCurveBucketCounts(cards) {
  const buckets = [0, 1, 2, 3, 4, 5, 6, 7];
  const nonLands = (cards || []).filter(c => !_isLandCardSafe(c));
  return buckets.map(b =>
    nonLands
      .filter(c => Math.min(Math.floor(_effCmcSafe(c)), 7) === b)
      .reduce((s, c) => s + (c.qty || 1), 0));
}

// Role deficits + curve deficits for the active deck (uses the shared cut thresholds).
// Prompt 25: planned cuts subtract from have; confirmed plan adds Plan sub-tag deficits.
function _computeAddContext(deck) {
  const cards = deck.cards || [];
  const thresholds = _computeCutThresholds(deck);
  const swapsOn = typeof _deckSwapsEnabled === 'function' && _deckSwapsEnabled(deck);
  const plannedCuts = swapsOn && typeof _effectivePlannedCuts === 'function'
    ? _effectivePlannedCuts(deck) : [];
  const cutQtyFor = (card) => {
    if (!plannedCuts.length) return 0;
    const key = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(card) : '';
    return typeof _plannedCutQtyForDeckSlot === 'function'
      ? _plannedCutQtyForDeckSlot(plannedCuts, key, card) : 0;
  };
  const effectiveQty = (card) => Math.max(0, (card.qty || 1) - cutQtyFor(card));

  const roleCount = {};
  for (const card of cards) {
    const eq = effectiveQty(card);
    if (eq <= 0) continue;
    for (const tag of _probTagsOnCard(card, deck)) roleCount[tag] = (roleCount[tag] || 0) + eq;
  }
  // CP-Q26b: Protection have = union of project tag | IR role | protection.single/mass
  if (typeof cardCountsAsProtection === 'function') {
    let protHave = 0;
    for (const card of cards) {
      const eq = effectiveQty(card);
      if (eq <= 0) continue;
      if (card.isCommander || (deck.commander && card.name === deck.commander)) continue;
      if (_isLandCardSafe(card)) continue;
      const tagged = _probTagsOnCard(card, deck).includes('Protection');
      if (tagged || cardCountsAsProtection({
        roleTags: _probTagsOnCard(card, deck),
        ir: card.ir,
      })) {
        protHave += eq;
      }
    }
    roleCount.Protection = protHave;
  }
  // Plan-count pool: match Cuts candidates — exclude commander, tokens, and lands.
  const nonLandNonCmd = cards.filter(c =>
    !(c.isCommander || (deck.commander && c.name === deck.commander))
    && !_isLandCardSafe(c)
    && !_isTokenTypeDeckCard(c));
  const planCount = nonLandNonCmd.reduce((s, c) => {
    const eq = effectiveQty(c);
    if (eq <= 0) return s;
    const t = _probTagsOnCard(c, deck).filter(x => x !== 'Land' && x !== 'Commander');
    return t.length === 0 ? s + eq : s;
  }, 0);
  const deficits = {};
  for (const [tag, thr] of Object.entries(thresholds)) {
    // Target 0 = "I don't want this role" — never create a fill deficit.
    if (!(thr > 0)) { deficits[tag] = 0; continue; }
    const have = tag === 'Plan' ? planCount : (roleCount[tag] || 0);
    deficits[tag] = Math.max(0, thr - have);
  }

  const plan = typeof getDeckPlan === 'function' ? getDeckPlan(deck) : null;
  const planSubTagRows = [];
  const planSubTagDeficits = {};
  if (plan && typeof isPlanConfirmed === 'function' && isPlanConfirmed(plan)
      && typeof activePlanSubTags === 'function') {
    const planThr = thresholds.Plan || (typeof PLAN_PARENT_DEFAULT_TARGET === 'number' ? PLAN_PARENT_DEFAULT_TARGET : 30);
    const active = activePlanSubTags(plan, planThr);
    for (const row of active) {
      let have = 0;
      for (const tag of (row.projectTags || [])) have += roleCount[tag] || 0;
      // Avoid double-counting cards that match multiple tags in the same row.
      if ((row.projectTags || []).length > 1) {
        have = 0;
        for (const card of cards) {
          const eq = effectiveQty(card);
          if (eq <= 0) continue;
          const tags = _probTagsOnCard(card, deck);
          if ((row.projectTags || []).some(t => tags.includes(t))) have += eq;
        }
      }
      const deficit = Math.max(0, row.target - have);
      planSubTagRows.push({ ...row, have, deficit });
      planSubTagDeficits[row.id] = deficit;
      // P6′: only surface sub-tag deficit when Plan itself still has room.
      if ((deficits.Plan || 0) <= 0) planSubTagDeficits[row.id] = 0;
    }
  }

  const buckets = [0, 1, 2, 3, 4, 5, 6, 7];
  const curveCounts = _addCurveBucketCounts(cards);
  const curveTotal = curveCounts.reduce((s, n) => s + n, 0) || 1;
  const { idealWeights } = typeof _computeIdealManaCurveContext === 'function'
    ? _computeIdealManaCurveContext(deck, curveCounts)
    : { idealWeights: [0.06, 0.13, 0.20, 0.20, 0.16, 0.12, 0.08, 0.05] };
  const curveDeficit = buckets.map((_, i) => Math.max(0, idealWeights[i] - (curveCounts[i] / curveTotal)));
  return {
    thresholds, roleCount, planCount, deficits, curveDeficit, curveCounts,
    planSubTagRows, planSubTagDeficits,
    deckPlan: plan,
    deck,
    // Same deck context the replacement scorer uses: commander-driven tribal types,
    // commander cast-trigger themes, and spell-type counts for gating "whenever you cast …".
    tribes: _deckTribalTypes(deck),
    castThemes: _deckCommanderCastThemes(deck),
    metricCounts: _replacementDeckMetricCounts(deck),
  };
}

/** Utility role tags for Suggested Adds — Land/Commander do not count. */
function _utilityAddRoles(roles) {
  return (roles || []).filter(t => t && t !== 'Land' && t !== 'Commander');
}

function _scoreAddCandidate(card, roles, ctx) {
  // Score = (D × M × hybrid) + C_eff + L + E + B − P + V + T + K + H
  // Pure term math lives in js/adds-scoring.js (deterministic; no runtime AI).
  const blob = _replacementOracleBlob(card);
  const real = _utilityAddRoles(roles);
  // Gate uses pre-gate deficit presence (same cast-trigger shrink as replacements).
  let gate = { factor: 1 };
  const anyDeficit = !real.length
    ? (ctx.deficits?.Plan || 0) > 0
    : real.some(t => (ctx.deficits?.[t] || 0) > 0);
  if (anyDeficit) gate = _replCastTriggerFactor(blob, ctx.metricCounts || {});

  let tribal = 0, tribe = '';
  if (ctx.tribes && ctx.tribes.length) {
    const subs = _ckCandidateTribes(card);
    const sharedTribe = ctx.tribes.find(t => subs.includes(t));
    if (sharedTribe) tribal += 1;
    const mention = ctx.tribes.find(t => _tribeWordRegex(t).test(blob));
    if (mention) tribal += 0.5;
    tribe = sharedTribe || mention || '';
  }
  const theme = (ctx.castThemes || []).find(t => t.test(card));
  const themeBonus = theme ? 2 : 0;

  const deckPlan = ctx.deckPlan || null;
  const planDeclared = typeof isPlanDeclared === 'function' && isPlanDeclared(deckPlan);
  const planConfirmed = typeof isPlanConfirmed === 'function' && isPlanConfirmed(deckPlan);
  let planMatch = 0;
  if (planDeclared && typeof planMatchScore === 'function' && ctx.deck) {
    planMatch = planMatchScore(card, deckPlan, ctx.deck) || 0;
  }
  // CP-Q29 A: soft Protection matching boost (commander-preferring + type hints)
  const protBoost = (planConfirmed && typeof protectionMatchBoost === 'function')
    ? protectionMatchBoost(card, deckPlan)
    : 0;

  // No in-repo spellslinger archetype hook — do not invent one; B gating stays off.
  const scored = typeof scoreAddCandidateTerms === 'function'
    ? scoreAddCandidateTerms(card, roles, ctx, {
      gate, tribal, tribe, theme, themeBonus: themeBonus + protBoost,
      planMatch, planDeclared, planConfirmed,
      hybridRoleModifiers: deckPlan?.hybridRoleModifiers || null,
    })
    : null;
  if (scored) {
    scored.planMatch = planMatch;
    scored.protectionBoost = protBoost;
    if (typeof logAddScoreTerms === 'function' && typeof isAddsScoreDebugEnabled === 'function'
        && isAddsScoreDebugEnabled()) {
      logAddScoreTerms(card?.name || '?', scored, true);
    }
    return scored;
  }
  // Fallback if adds-scoring.js failed to load (should not happen in bundled builds).
  const bucket = Math.min(Math.floor(_effCmcSafe(card)), 7);
  return {
    score: tribal + themeBonus + protBoost,
    topRole: '', topVal: -1, bucket, roles: real, gate, tribal, tribe, theme,
    roleFit: 0, curveBonus: 0, versatility: 0, themeBonus: themeBonus + protBoost,
    protectionBoost: protBoost,
  };
}

function _buildAddReason(name, s, ctx, owned) {
  const parts = [];
  if (s.topRole === 'Plan') {
    parts.push(`Adds a theme/identity card (deck under its ${ctx.thresholds['Plan']}-card plan target)`);
  } else if (s.topRole && (ctx.deficits[s.topRole] || 0) > 0) {
    const have = ctx.roleCount[s.topRole] || 0;
    parts.push(`Fills ${s.topRole} (deck has ${have}, target ${ctx.thresholds[s.topRole]})`);
  }
  const others = s.roles.filter(r => r !== s.topRole && (ctx.deficits[r] || 0) > 0);
  if (others.length) parts.push(`also helps ${others.join(', ')}`);
  if (s.tribal) parts.push(`fits your ${s.tribe.charAt(0).toUpperCase() + s.tribe.slice(1)} theme`);
  if (s.theme) parts.push(`feeds your commander's trigger (${s.theme.label})`);
  if (s.gate && s.gate.factor < 1) parts.push(`but payoff needs ${s.gate.label} (deck has ${s.gate.have})`);
  if ((ctx.curveDeficit[s.bucket] || 0) > 0.02) parts.push(`fills a thin spot on your curve at ${s.bucket}${s.bucket === 7 ? '+' : ''} MV`);
  parts.push(owned ? 'In your collection' : 'Not in your collection');
  return parts.join('. ') + '.';
}

// ── Suggestion "why" breakdowns (shared by Suggested Adds + Suggested Cuts) ───
// Each suggestion row carries a tap-to-expand panel itemising the score: which
// role deficits/surpluses it hits (with deck-vs-target numbers), curve, tribal,
// theme, conditional-keyword gating, etc.
function _fmtWhyVal(v) {
  const r = Math.round(v * 10) / 10;
  return (r >= 0 ? '+' : '') + r;
}
function _capWord(s) { s = String(s || ''); return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

// Card names appear inside score-detail lines ("for Garruk's Uprising, Helga,
// Skittish Seer") where a comma split would break multi-word names. Match against
// the names actually in play instead, longest first so the full name wins.
let _whyLinkRx = null;
let _whyLinkKey = '';
function _whyCardNameRx() {
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  const pool = [];
  const push = list => (list || []).forEach(c => { if (c && c.name) pool.push(String(c.name)); });
  if (deck) { push(deck.cards); push(deck.adds); push(deck.maybeboard); }
  if (typeof collection !== 'undefined') push(collection);
  const key = (deck ? deck.id : '') + ':' + pool.length;
  if (_whyLinkRx && _whyLinkKey === key) return _whyLinkRx;
  const names = [...new Set(pool)].filter(n => n.length >= 4).sort((a, b) => b.length - a.length);
  _whyLinkKey = key;
  _whyLinkRx = names.length
    ? new RegExp('(' + names.map(n => escapeHtml(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g')
    : null;
  return _whyLinkRx;
}

/** Wrap known card names in already-escaped text with an inspector link. */
function _linkifyWhyCards(escapedText) {
  const rx = _whyCardNameRx();
  if (!rx || !escapedText) return escapedText;
  rx.lastIndex = 0;
  return String(escapedText).replace(rx, m =>
    `<button type="button" class="why-card-link" data-why-card="${m}">${m}</button>`);
}

// Delegated so it survives every re-render of the suggestion lists.
document.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('.why-card-link');
  if (!btn) return;
  e.stopPropagation();
  const name = btn.getAttribute('data-why-card') || btn.textContent;
  if (name && typeof openCardDetailByName === 'function') openCardDetailByName(name);
});

function _suggestWhyDetailHtml(title, score, lines, footer) {
  // lines are numbered so a specific factor is easy to cite in feedback ("line 3 is wrong")
  const rows = lines.length
    ? lines.map((l, i) => `<div class="why-line"><span class="why-line-num">${i + 1}</span><span class="why-line-text">${_linkifyWhyCards(l.text)}</span><span class="why-line-val${l.neg ? ' why-line-val--neg' : ''}">${l.val}</span></div>`).join('')
    : '<div class="why-line"><span class="why-line-text">No standout factors — a marginal pick.</span></div>';
  return `<div class="suggest-why-detail" hidden>
      <div class="why-head">${escapeHtml(title)} · score ${score}</div>
      ${rows}
      ${footer ? `<div class="why-foot">${_linkifyWhyCards(footer)}</div>` : ''}
    </div>`;
}

/** Ownership + price beside a suggestion's name. The ownership word is wrapped
 *  separately so phones can hide it and keep the price — see mobile.css. */
function _suggMetaHtml(owned, price) {
  const own = `<span class="sugg-meta-own">${owned ? 'owned' : 'unowned'}</span>`;
  // A number renders as money; a string ('—') renders as-is for an unknown price.
  const priceText = (typeof price === 'number' && price > 0) ? `$${Number(price).toFixed(2)}`
    : (typeof price === 'string' && price) ? price : '';
  const p = priceText ? `<span class="sugg-meta-price">${escapeHtml(priceText)}</span>` : '';
  const sep = p ? '<span class="sugg-meta-sep">&ndash;</span>' : '';
  return `<span class="sugg-meta">${own}${sep ? ' ' + sep + ' ' : ''}${p}</span>`;
}

/** Column header for both suggestion lists. Shared so Adds and Cuts cannot drift
 *  apart — only the action column's label differs. */
function _suggColHeadHtml(actionLabel) {
  // Adds are ordered for coverage, not by score alone (engine2/recommender.js:
  // diversity decay and the coverage / target-gap quotas reorder picks and leave
  // scores untouched), so a 5.0 can sit above an 18.0. Say so where the numbers are.
  const isAdd = actionLabel === 'Add';
  const rankTitle = isAdd
    ? 'Order — spread across what the deck needs most, so a card filling an open need can rank above a higher score'
    : 'Rank';
  const scoreTitle = isAdd
    ? 'How much this card adds to the deck — tap a score for the breakdown'
    : 'Contribution to the deck — tap a score for the breakdown';
  const note = isAdd
    ? `<div class="suggest-order-note">Ordered to cover the deck's open needs first, so it isn't strictly by score.</div>`
    : '';
  return `${note}<div class="suggest-col-head">
    <span class="suggest-rank" title="${rankTitle}">#</span>
    <span class="suggest-col-score" title="${scoreTitle}">Score</span>
    <span class="suggest-col-card">Card</span>
    <span class="suggest-col-actions">${escapeHtml(actionLabel)}</span>
  </div>`;
}

/**
 * Names in the collection, for the owned/unowned text beside a suggestion.
 * Deliberately not _deckCardOwnership: that is printing-strict and returns early
 * when the deck-ownership *display* toggle is off, while this has to mean the
 * same thing the adds engine means by "owned" — the card is in your collection,
 * any printing — regardless of that toggle.
 */
function _suggCollectionIndex() {
  const src = (typeof _ownershipCollection === 'function' ? _ownershipCollection() : null)
    || (typeof collection !== 'undefined' ? collection : []);
  const out = new Map();
  for (const c of (src || [])) {
    const q = Number(c && c.qty);
    if (Number.isFinite(q) && q < 1) continue;   // zero-qty rows are not owned
    const n = String(c && c.name || '').toLowerCase();
    if (n && !out.has(n)) out.set(n, c);
  }
  return out;
}

/**
 * Price for a cut candidate. Deck rows usually carry priceTCG, but a planned-add
 * slot often does not, so fall back to the collection's copy of the same card
 * before giving up. Returns '—' rather than 0 when nothing knows the price — the
 * column stays filled, and "$0.00" would be a lie.
 */
function _suggCutPrice(card, idx) {
  // Whichever vendor Settings designates, falling back to the other — a card
  // priced by only one of them still gets a number rather than a dash.
  const read = c => {
    if (!c) return 0;
    const tcg = (typeof getTCGPriceForCard === 'function' ? Number(getTCGPriceForCard(c)) : 0) || Number(c.priceTCG) || 0;
    const ck  = (typeof getCKPriceForCard === 'function' ? Number(getCKPriceForCard(c)) : 0) || Number(c.priceCK) || 0;
    const primaryCk = typeof getPrimaryPriceVendor === 'function' && getPrimaryPriceVendor() === 'ck';
    return primaryCk ? (ck || tcg) : (tcg || ck);
  };
  let v = read(card);
  if (!v && idx) {
    const alt = idx.get(String(card && card.name || '').toLowerCase());
    if (alt) v = read(alt);
  }
  return v > 0 ? v : '—';
}

function _toggleSuggestWhy(btn) {
  const item = btn.closest('.suggest-item');
  const detail = item && item.querySelector('.suggest-why-detail');
  if (!detail) return;
  const willOpen = detail.hasAttribute('hidden');
  detail.toggleAttribute('hidden', !willOpen);
  btn.setAttribute('aria-expanded', String(willOpen));
  btn.classList.toggle('is-open', willOpen);
}

function _buildAddWhyLines(s, ctx) {
  const lines = [];
  const t = s.terms || null;
  if (s.topRole === 'Plan' && !s.roles.length) {
    lines.push({ text: `Adds a theme/identity card — deck under its ${ctx.thresholds['Plan']}-card plan target`, val: _fmtWhyVal(s.roleFit) });
  } else if (t && Array.isArray(t.matched) && t.matched.length) {
    for (const m of t.matched) {
      // Prefer live ctx over scored matched[] so a target of 0 never shows as a fill
      // (guards desync if suggestions were scored before the latest target edit).
      const thr = ctx.thresholds[m.role];
      const d = ctx.deficits[m.role] || 0;
      if (!(thr > 0) || d <= 0) continue;
      lines.push({
        text: `Fills ${escapeHtml(m.role)} — deck has ${ctx.roleCount[m.role] || 0}, target ${thr}${m.weight < 1 ? ` (×${m.weight})` : ''}`,
        val: _fmtWhyVal(d * (m.weight || 1)),
      });
    }
  } else {
    for (const r of s.roles) {
      const thr = ctx.thresholds[r];
      const d = ctx.deficits[r] || 0;
      if (!(thr > 0) || d <= 0) continue;
      lines.push({ text: `Fills ${escapeHtml(r)} — deck has ${ctx.roleCount[r] || 0}, target ${thr}`, val: _fmtWhyVal(d) });
    }
  }
  if (s.gate && s.gate.factor < 1) {
    lines.push({ text: `Conditional payoff — needs ${escapeHtml(s.gate.label)} (deck has ${s.gate.have})`, val: `×${s.gate.factor.toFixed(2)}`, neg: true });
  }
  if ((s.C_eff ?? s.curveBonus) > 0.01) {
    lines.push({ text: `Fills a thin curve spot at ${s.bucket}${s.bucket === 7 ? '+' : ''} MV`, val: _fmtWhyVal(s.C_eff ?? s.curveBonus) });
  }
  if ((s.L || 0) > 0.01) lines.push({ text: `Efficient CMC for interaction`, val: _fmtWhyVal(s.L) });
  // EDHREC rank score = role percentile × K_E (1). Always show in this panel when
  // scoring produced a percentile (or E contribution).
  {
    const scale = typeof K_E === 'number' ? K_E : 1;
    const p = t && t.p != null && Number.isFinite(Number(t.p)) ? Number(t.p) : null;
    const edhScore = p != null ? p * scale : (Number(s.E) || 0);
    if (edhScore > 0) {
      const role = escapeHtml(t?.eRole || s.topRole || 'pick');
      lines.push({ text: `EDHREC rank · ${role}`, val: _fmtWhyVal(edhScore) });
    }
  }
  if ((s.B || 0) > 0.01) lines.push({ text: `Creature body fills a role`, val: _fmtWhyVal(s.B) });
  if ((s.P || 0) > 0.01) lines.push({ text: `Colored mana commitment`, val: _fmtWhyVal(-(s.P || 0)), neg: true });
  if (s.versatility > 0.01) lines.push({ text: `Versatile — fills ${s.roles.length} roles`, val: _fmtWhyVal(s.versatility) });
  if (s.tribal > 0.01) lines.push({ text: `Fits your ${escapeHtml(_capWord(s.tribe))} theme`, val: _fmtWhyVal(s.tribal) });
  if (s.themeBonus > 0.01 && s.theme) lines.push({ text: `Feeds your commander's trigger (${escapeHtml(s.theme.label)})`, val: _fmtWhyVal(s.themeBonus) });
  if ((s.H || s.terms?.H || 0) > 0.01) {
    lines.push({ text: `Matches your confirmed deck plan`, val: _fmtWhyVal(s.H || s.terms.H) });
  }
  return lines;
}

async function _fetchWizardThemeAdds(deck, plan) {
  const commander = (deck.cards || []).find(c => c.isCommander)?.name || deck.commander || null;
  const ownedNames = [];
  if (typeof _ownershipCollection === 'function') {
    const seen = new Set();
    for (const c of _ownershipCollection()) {
      const nm = (c.name || '').toLowerCase();
      if (nm && !seen.has(nm)) { seen.add(nm); ownedNames.push(nm); }
    }
  }
  const plannedCuts = (typeof _effectivePlannedCuts === 'function' ? _effectivePlannedCuts(deck) : [])
    .map(c => ({ name: c.name, count: c.qty || 1 }));
  const plannedAdds = (typeof _deckPlannedAdds === 'function' ? _deckPlannedAdds(deck) : (deck.adds || []))
    .map(c => ({ name: c.name, count: c.qty || 1 }));
  const res = await fetch('/api/decks/analyze-wizard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cards: (deck.cards || []).map(c => ({ name: c.name, count: c.qty || 1, isCommander: !!c.isCommander })),
      commander,
      ownedNames,
      plannedCuts,
      plannedAdds,
      plan: plan || {},
    }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  if ((data.coverage?.semantics ?? 0) < 0.5) return [];
  return Array.isArray(data.adds) ? data.adds : [];
}

function _evaluateDeckFoundation(deck, ctx) {
  if (typeof evaluateFoundation !== 'function') return null;
  // Production tags live in _probTagsOnCard (oracle-tag cache + customTags +
  // per-deck disables). card.roleTags is only a DB-prefetch fallback and is
  // often absent — clone cards with materialized tags so the evaluator sees
  // Ramp/Draw/Removal/Wipe/Counterspell the same way the rest of Hybrid does.
  const cards = (deck.cards || []).map((c) => {
    const tags = typeof _probTagsOnCard === 'function'
      ? _probTagsOnCard(c, deck)
      : (c.roleTags || c.tags || []);
    if (typeof withFoundationRoleTags === 'function') return withFoundationRoleTags(c, tags);
    const list = Array.isArray(tags) ? tags.slice() : [];
    return Object.assign({}, c, { roleTags: list, tags: list });
  });
  const evalDeck = Object.assign({}, deck, { cards });
  const plan = (typeof getDeckPlan === 'function' ? getDeckPlan(evalDeck) : evalDeck.plan) || {};
  const cmd = cards.find(c => c.isCommander) || null;
  let gameplan = {};
  try {
    if (cmd && typeof _cmdGameplanProbs === 'function') {
      const gp = _cmdGameplanProbs(deck, cmd, []);
      const on = gp && gp.onCurve;
      gameplan = {
        N: gp && gp.meta && gp.meta.N,
        L: gp && gp.meta && gp.meta.L,
        R: gp && gp.meta && gp.meta.R,
        cmdCMC: gp && gp.meta && gp.meta.cmdCMC,
        commanderP: on && on.p != null ? on.p : null,
        landIdeal: gp && gp.meta && gp.meta.landIdeal,
        earlyRampIdeal: gp && gp.meta && gp.meta.earlyRampIdeal,
        targetCastTurn: plan.targetCastTurn,
      };
    }
  } catch (_) { /* optional */ }
  return evaluateFoundation({
    deck: evalDeck,
    plan,
    commanderCard: cmd,
    playstyleS: plan.playstyleS != null ? plan.playstyleS : _deckCutPlaystyleStep,
    roleCount: ctx && ctx.roleCount,
    thresholds: ctx && ctx.thresholds,
    gameplan,
    colors: cmd && (cmd.colorIdentity || cmd.colors),
  });
}

/** Classic staple rows + sandbox theme rows; dedupe by name; cap at suggestion count. */
function _mergeHybridAddPicks(classicPicks, wizardAdds, ctx) {
  const primary = (typeof ADDS_PRIMARY_ROLES !== 'undefined' && ADDS_PRIMARY_ROLES.length)
    ? ADDS_PRIMARY_ROLES : ['Ramp', 'Card Draw', 'Removal'];
  const primaryNeed = typeof hasPrimaryNeed === 'function' && hasPrimaryNeed(ctx?.deficits);
  const staple = [];
  const restClassic = [];
  for (const it of (classicPicks || [])) {
    const roles = it.s?.roles || [];
    const fillsPrimary = roles.some(r => primary.includes(r) && (ctx?.deficits?.[r] || 0) > 0);
    if (primaryNeed && fillsPrimary) staple.push(it);
    else restClassic.push(it);
  }
  const themeSlots = Math.min(6, Math.max(2, Math.floor(_ADD_SUGGESTION_COUNT / 2)));
  const stapleSlots = _ADD_SUGGESTION_COUNT - themeSlots;
  const seen = new Set();
  const out = [];
  const push = (it) => {
    const nm = String(it.card?.name || it.name || '').toLowerCase();
    if (!nm || seen.has(nm)) return;
    seen.add(nm);
    out.push(it);
  };
  for (const it of staple.slice(0, stapleSlots)) push(it);
  for (const a of (wizardAdds || []).slice(0, themeSlots)) {
    push({
      card: {
        name: a.name,
        id: a.scryfallId || '',
        scryfallId: a.scryfallId || '',
        type: a.typeLine || '',
      },
      owned: !!a.owned,
      s: {
        score: Number(a.score) || 0,
        roles: [],
        terms: { H: 0 },
        breakdown: a.breakdown,
        reasons: a.reasons,
        source: 'sandbox',
        planMatch: 1,
      },
    });
  }
  for (const it of restClassic) {
    if (out.length >= _ADD_SUGGESTION_COUNT) break;
    push(it);
  }
  return out.slice(0, _ADD_SUGGESTION_COUNT);
}

function _renderPrimaryRoleStrengthStrip(ctx) {
  const roles = (typeof ADDS_PRIMARY_ROLES !== 'undefined' && ADDS_PRIMARY_ROLES.length)
    ? ADDS_PRIMARY_ROLES : ['Ramp', 'Card Draw', 'Removal'];
  const bits = roles.map(role => {
    const thr = ctx.thresholds?.[role] || 0;
    const have = ctx.roleCount?.[role] || 0;
    if (!(thr > 0)) return '';
    const strong = have >= thr;
    const label = strong
      ? `${escapeHtml(role)} strong at ${have}/${thr}`
      : `${escapeHtml(role)} ${have}/${thr}`;
    return `<span class="add-strength-chip" style="margin-right:.55rem;font-size:.72rem;color:${strong ? 'var(--teal)' : 'var(--text2)'}">${label}</span>`;
  }).filter(Boolean);
  const planThr = ctx.thresholds?.Plan || 30;
  const planHave = ctx.planCount || 0;
  bits.push(`<span class="add-strength-chip" style="margin-right:.55rem;font-size:.72rem;color:var(--text3)">Plan ${planHave}/${planThr}</span>`);
  for (const row of (ctx.planSubTagRows || []).slice(0, 6)) {
    const unlocked = (ctx.deficits?.Plan || 0) > 0;
    bits.push(`<span class="add-strength-chip" style="margin-right:.55rem;font-size:.68rem;color:var(--text3);padding-left:.35rem">↳ ${escapeHtml(row.label)} ${row.have}/${row.target}${unlocked ? '' : ' (after Plan)'}</span>`);
  }
  const primaryNeed = typeof hasPrimaryNeed === 'function'
    ? hasPrimaryNeed(ctx.deficits)
    : roles.some(r => (ctx.deficits?.[r] || 0) >= 1);
  const unlock = primaryNeed
    ? ''
    : `<div style="font-size:.7rem;color:var(--text3);margin-top:.25rem">Staples filled — secondary roles unlocked.</div>`;
  if (!bits.length) return '';
  return `<div class="add-strength-strip" style="padding:.45rem .85rem;border-bottom:1px solid var(--border)">${bits.join('')}${unlock}</div>`;
}

function _buildCutWhyLines(b) {
  const lines = [];
  if (b.noRole) lines.push({ text: `No clear utility role — counts toward your Plan surplus`, val: _fmtWhyVal(b.noRoleBonus) });
  else if (b.surplusTag) lines.push({ text: `Surplus ${escapeHtml(b.surplusTag)} — deck has ${b.surplusCount}, ideal ≤${b.surplusThresh}`, val: _fmtWhyVal(b.maxSurplus) });
  if (b.cmcFactor > 0.01) lines.push({ text: `Mana value ${b.cmc}`, val: _fmtWhyVal(b.cmcFactor) });
  if (b.cmcPenalty > 0.01) lines.push({ text: b.cmc === b.cmdCmc ? `Competes with your ${b.cmdCmc}-MV commander` : `Above your commander's mana value`, val: _fmtWhyVal(b.cmcPenalty) });
  if (b.curvePenalty > 0.01) lines.push({ text: `Over curve at ${b.cmcBucket}${b.cmcBucket === 7 ? '+' : ''} MV`, val: _fmtWhyVal(b.curvePenalty) });
  if (b.priceBonus > 0.01) lines.push({ text: `Inexpensive — easy to replace`, val: _fmtWhyVal(b.priceBonus) });
  if (b.gatePenalty > 0.01) lines.push({ text: `Payoff is mostly dead — needs ${escapeHtml(b.gateLabel)} (deck has ${b.gateHave})`, val: _fmtWhyVal(b.gatePenalty) });
  if (b.multiRoleDiscount > 0.01) lines.push({ text: `Versatile — ${b.tagCount} roles (spared)`, val: _fmtWhyVal(-b.multiRoleDiscount), neg: true });
  if (b.tribalShield > 0.01) lines.push({ text: `Fits your tribal theme (spared)`, val: _fmtWhyVal(-b.tribalShield), neg: true });
  if (b.themeShield > 0.01) lines.push({ text: `Feeds your commander's trigger (spared)`, val: _fmtWhyVal(-b.themeShield), neg: true });
  return lines;
}

async function _renderAddSuggestions(deck) {
  const panel = document.getElementById('deckAddSuggestionsPanel');
  const body = document.getElementById('deckAddSuggestionsBody');
  if (!panel || !body) return;

  // Cuts panel may never run (≤100 cards) — still load shared role targets here.
  if (deck) _ensureCutPrefsForDeck(deck);

  // Sync the shared controls (slider + archetype + pool toggle) onto this panel
  const psSlider = document.getElementById('deckAddPlaystyleSlider');
  if (psSlider) psSlider.value = _deckCutPlaystyleStep;
  const sel = document.getElementById('deckAddArchetypeSelect');
  if (sel) {
    if (sel.options[0]) sel.options[0].text = `Auto: ${_archetypeLabel(_autoDetectArchetype(deck))}`;
    sel.value = _deckCutArchetypeOverride;
  }
  _syncAddsPoolToggleUI();

  if (!deck || !(deck.cards || []).length) { panel.style.display = 'none'; return; }
  panel.style.display = '';
  _syncSuggestAlgoUI();

  // Explicit engine selection via the Classic/Semantic header toggle — semantic mode
  // renders only semantic results + the Deck Goal readout (or says why it can't);
  // no silent fallback to the classic heuristics below.
  if (_semanticModeOn()) {
    const e2Token = ++_addSuggestToken;
    const e2 = await _e2Analyze(deck);
    if (e2Token !== _addSuggestToken) return;
    _renderDeckGoalReadout(deck, e2);
    // Fresh thresholds/roleCounts → keep an open targets dropdown in step.
    if (_suggTargetsPop()?.classList.contains('open')) _renderSuggestTargetsPop();
    _syncSuggestTargetsBtn(deck);
    // hygiene: never re-suggest a card already on the planned-adds board (in projected
    // mode planned adds are part of the analyzed list, so the server excludes them)
    const _plannedNow = _analyzeProjected(deck) ? new Set() : _plannedAddNames(deck);
    const e2AddList = (e2 && Array.isArray(e2.adds) ? e2.adds : [])
      .filter(a => !_plannedNow.has(String(a.name || '').toLowerCase()));
    if (!e2 || !e2AddList.length) {
      // An empty list under a focus or a price cap is the filter talking, not the
      // engine — say which one, so the fix is obvious.
      const fCat = _semanticFocusCat(deck);
      const cap = _semanticMaxPrice(deck);
      const why = [];
      if (fCat) why.push(`the ${escapeHtml(_SEM_CAT_LABELS[fCat] || fCat)} focus`);
      if (cap != null) why.push(`the ${_semPriceLabel(cap)} price cap`);
      body.innerHTML = !e2
        ? _SUGGEST_E2_UNAVAILABLE_HTML
        : why.length
          ? `<div class="deck-tab-muted" style="padding:.75rem 1rem">No suggestions match ${why.join(' and ')} — loosen it in the targets panel.</div>`
          : '<div class="deck-tab-muted" style="padding:.75rem 1rem">The semantic engine has no adds to suggest for this deck.</div>';
      return;
    }
    {
      const swapsOnE2 = _deckSwapsEnabled(deck);
      const shownAdds = e2AddList.slice(0, _ADD_SUGGESTION_COUNT);
      // snapshot what the user is looking at, so feedback can carry the exact
      // recommendation context (breakdown, rank, basis) it was reacting to
      _e2FeedbackCtx = {
        deckId: deck.id != null ? deck.id : null,
        basis: _analyzeProjected(deck) ? 'projected' : 'now',
        goals: (e2.goals || []).map(g => ({ goal: g.goal, confidence: g.confidence })),
        adds: shownAdds.map((a, i) => ({
          rank: i + 1, name: a.name || '', score: a.score,
          // n mirrors the visible numbering in the Why panel, so "line 3" in a
          // feedback note maps to exactly one stored entry
          breakdown: a.breakdown ? a.breakdown.map((b, j) => ({ n: j + 1, text: b.text, val: b.val })) : null,
          reasons: a.reasons ? a.reasons.map((r, j) => ({ n: j + 1, text: r })) : null,
        })),
      };
      body.innerHTML = _suggColHeadHtml('Add') + shownAdds.map((a, i) => {
        const name = a.name || '';
        const safeName = name.replace(/'/g, "\\'");
        const displayName = escapeHtml(name);
        const sid = String(a.scryfallId || '').replace(/'/g, "\\'");
        const score = Number(a.score || 0).toFixed(1);
        // Full scoring breakdown when provided (every ± contribution sums to the score);
        // reasons remain the fallback for older responses.
        const whyLines = (a.breakdown && a.breakdown.length)
          ? a.breakdown.map(b => ({ text: escapeHtml(b.text), val: escapeHtml(b.val || '') }))
          : (a.reasons || []).map(r => ({ text: escapeHtml(r), val: '' }));
        const priceBit = a.price != null ? ` · $${Number(a.price).toFixed(2)}` : '';
        const why = _suggestWhyDetailHtml('Why suggested', score, whyLines,
          `Semantic engine analysis · ${a.owned ? 'In your collection' : 'Not in your collection'}${priceBit}`);
        // Ownership and price read as quiet text beside the name, joined by dashes,
        // instead of competing chips.
        // Each bit is its own element so a narrow phone can drop the ownership
        // word and keep the price, rather than squeezing the card name to nothing.
        const ownTag = _suggMetaHtml(a.owned, a.price);
        const priceTag = '';
        const addTitle = swapsOnE2 ? ' title="Add to planned adds — not counted until you apply swaps"' : '';
        // One Add treatment regardless of ownership — the text beside the name
        // already says whether you own it.
        const addBtn = a.owned
          ? `<button class="btn btn-outline btn-sm"${addTitle} onclick="${swapsOnE2 ? `addOwnedRecommendationToAdds('${safeName}')` : `addOwnedRecommendation('${safeName}')`}">+ Add</button>`
          : (sid
            ? `<button class="btn btn-outline btn-sm"${addTitle} onclick="${swapsOnE2 ? `addScryfallCardToAdds('${sid}')` : `addScryfallCardToDeck('${sid}')`}">+ Add</button>`
            : '');
        const goalKey = (e2.goals && e2.goals[0] && e2.goals[0].goal) || '';
        const fbBtn = `<button type="button" class="btn btn-ghost btn-sm" title="Give feedback on this pick" aria-label="Give feedback on this pick" style="padding:2px 5px;flex-shrink:0" onclick="_toggleSuggestFeedback(this)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg></button>`;
        const fbStrip = `<div class="suggest-feedback" data-card="${escapeHtml(name)}" data-score="${score}" data-goal="${escapeHtml(goalKey)}" style="display:none;gap:6px;align-items:center;padding:.3rem .75rem .5rem">
            <input type="text" maxlength="500" placeholder="What's right or wrong about this pick?" style="flex:1;font-size:.74rem;padding:4px 8px;background:var(--bg3);border:1px solid var(--border2);border-radius:6px;color:var(--text)" onkeydown="if(event.key==='Enter')_sendSuggestFeedback(this.parentNode.querySelector('button'))">
            <button type="button" class="btn btn-outline btn-sm" style="padding:2px 10px;font-size:.7rem" onclick="_sendSuggestFeedback(this)">Send</button>
          </div>`;
        return `<div class="suggest-item">
          <div class="cut-candidate-row">
            <span class="suggest-rank" title="Suggestion rank — matches the rank stored with feedback">${i + 1}</span>
            <button type="button" class="cut-score-badge cut-why-toggle" aria-expanded="false" aria-label="Why suggested · score ${score}" onclick="_toggleSuggestWhy(this)">${score}</button>
            <span class="cut-card-name" onclick="openCardDetail('${sid}','deck')">${displayName}</span>
            ${priceTag}${ownTag}
            ${addBtn}
            ${fbBtn}
          </div>
          ${why}
          ${fbStrip}
        </div>`;
      }).join('');
      return;
    }
  } else {
    _renderDeckGoalReadout(deck, null);
  }

  const ctx = _computeAddContext(deck);
  const isAllCards = _addsPoolMode === 'all';
  const deckPlan = typeof getDeckPlan === 'function' ? getDeckPlan(deck) : null;
  const planOnlyBackfill = !isAllCards && typeof shouldFetchPlanOnlyBackfill === 'function'
    && shouldFetchPlanOnlyBackfill(ctx, deckPlan);

  const token = ++_addSuggestToken;
  await _ckEnsureLoaded();

  // Resolve the commander's color identity robustly (commanderColorIdentity can be stale/empty).
  const cmdCtx = typeof _resolveCommanderContextForEdhrec === 'function' ? _resolveCommanderContextForEdhrec(deck) : null;
  const ciColors = (cmdCtx && cmdCtx.colors && cmdCtx.colors.length)
    ? cmdCtx.colors
    : ((deck.commanderColorIdentity && deck.commanderColorIdentity.length) ? deck.commanderColorIdentity : (deck.colors || []));
  const cmdCI = new Set(ciColors);
  const ciOk = arr => !cmdCI.size || !(arr || []).some(x => !cmdCI.has(x));
  const inDeckNames = new Set((deck.cards || []).map(c => (c.name || '').toLowerCase()));
  for (const n of _plannedAddNames(deck)) inDeckNames.add(n); // planned adds: already decided
  const ownedNames = new Set();
  for (const c of _ownershipCollection()) {
    const nm = (c.name || '').toLowerCase();
    if (nm) ownedNames.add(nm);
  }

  let ownedScored = [];
  let unownedScored = [];

  if (isAllCards) {
    body.innerHTML = '<div class="deck-tab-muted" style="padding:.75rem 1rem">Loading catalog…</div>';
    try {
      const res = await fetch(`${typeof mtgApiRoot === 'function' ? mtgApiRoot() : '/api'}/cards/adds-catalog`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({
          colors: [...cmdCI], exclude: [...inDeckNames], limit: 8000,
        }),
      });
      const data = await res.json();
      if (token !== _addSuggestToken) return;
      for (const c of (data.cards || [])) {
        const nm = (c.name || '').toLowerCase();
        if (inDeckNames.has(nm)) continue;
        if (_isTokenTypeDeckCard(c)) continue;
        const roles = c.roleTags || [];
        // Never suggest roleless cards — Plan-only / curve / EDHREC alone is not enough.
        if (!_utilityAddRoles(roles).length) continue;
        const s = _scoreAddCandidate(c, roles, ctx);
        if (planOnlyBackfill && typeof planMatchScore === 'function') {
          s.planMatch = planMatchScore(c, deckPlan, deck);
        } else {
          s.planMatch = 0;
        }
        // Must fill an active role/Plan hole — don't surface popular off-role cards.
        const fillsHole = (Number(s.terms?.D) || Number(s.roleFit) || 0) > 0;
        if (!fillsHole && !(planOnlyBackfill && s.planMatch > 0)) continue;
        if (s.score <= 0 && !(planOnlyBackfill && s.planMatch > 0)) continue;
        const owned = ownedNames.has(nm);
        const entry = { card: c, owned, s };
        if (owned) ownedScored.push(entry);
        else unownedScored.push(entry);
      }
      ownedScored.sort((a, b) => b.s.score - a.s.score);
      unownedScored.sort((a, b) => b.s.score - a.s.score);
    } catch (_) {
      if (token !== _addSuggestToken) return;
      body.innerHTML = '<div class="deck-tab-muted" style="padding:.75rem 1rem">Could not load catalog — check your connection.</div>';
      return;
    }
  } else {
    // ── Collection mode: owned candidates only (no server backfill) ──
    const ownedPool = [];
    const poolNames = new Set();
    for (const c of _ownershipCollection()) {
      const nm = (c.name || '').toLowerCase();
      if (!nm || inDeckNames.has(nm) || poolNames.has(nm)) continue;
      if (_isLandCardSafe(c)) continue;
      if (_isTokenTypeDeckCard(c)) continue;
      const cci = c.colorIdentity?.length ? c.colorIdentity : (c.colors?.length ? c.colors : []);
      if (!ciOk(cci)) continue;
      if (typeof getInventoryBreakdown === 'function' && getInventoryBreakdown(c, deck.id).available <= 0) continue;
      poolNames.add(nm);
      ownedPool.push(c);
    }
    try {
      const oracleIds = [...new Set(ownedPool.map(c => {
        const raw = (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(c) : null) || c.oracleId || '';
        return String(raw).toLowerCase();
      }).filter(id => /^[0-9a-f-]{36}$/.test(id)))];
      const by = {};
      for (let i = 0; i < oracleIds.length; i += 200) {
        const chunk = oracleIds.slice(i, i + 200);
        const res = await fetch('/api/cards/edhrec-percentiles', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oracleIds: chunk }),
        });
        if (!res.ok) break;
        const data = await res.json();
        Object.assign(by, data.byOracleId || {});
      }
      for (const c of ownedPool) {
        const raw = (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(c) : null) || c.oracleId || '';
        const oid = String(raw).toLowerCase();
        if (by[oid]) c.edhrecRolePct = by[oid];
      }
    } catch (_) { /* offline — E stays 0 */ }
    if (token !== _addSuggestToken) return;

    for (const c of ownedPool) {
      const roles = _probTagsOnCard(c, deck);
      // Never suggest roleless cards — Plan-only / curve / EDHREC alone is not enough.
      if (!_utilityAddRoles(roles).length) continue;
      const s = _scoreAddCandidate(c, roles, ctx);
      const fillsHole = (Number(s.terms?.D) || Number(s.roleFit) || 0) > 0;
      if (!fillsHole || s.score <= 0) continue;
      ownedScored.push({ card: c, owned: true, s });
    }
    ownedScored.sort((a, b) => b.s.score - a.s.score);
  }
  if (token !== _addSuggestToken) return;

  // Keep trying: Collection with no score>0 picks → search All Cards catalog.
  let usedCatalogFallback = false;
  if (!isAllCards) {
    const collectionStrong = _addsSelectTopPicks(ownedScored, unownedScored, {
      gate: () => true,
      deckPlan,
      planOnlyBackfill,
      scoreOnly: false,
    });
    if (!collectionStrong.length) {
      usedCatalogFallback = true;
      body.innerHTML = '<div class="deck-tab-muted" style="padding:.75rem 1rem">No collection picks — searching All Cards…</div>';
      try {
        const res = await fetch(`${typeof mtgApiRoot === 'function' ? mtgApiRoot() : '/api'}/cards/adds-catalog`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({
            colors: [...cmdCI], exclude: [...inDeckNames], limit: 8000,
          }),
        });
        const data = await res.json();
        if (token !== _addSuggestToken) return;
        ownedScored = [];
        unownedScored = [];
        for (const c of (data.cards || [])) {
          const nm = (c.name || '').toLowerCase();
          if (inDeckNames.has(nm)) continue;
          if (_isTokenTypeDeckCard(c)) continue;
          const roles = c.roleTags || [];
          if (!_utilityAddRoles(roles).length) continue;
          const s = _scoreAddCandidate(c, roles, ctx);
          s.planMatch = 0;
          const fillsHole = (Number(s.terms?.D) || Number(s.roleFit) || 0) > 0;
          if (!fillsHole || s.score <= 0) continue;
          const owned = ownedNames.has(nm);
          const entry = { card: c, owned, s };
          if (owned) ownedScored.push(entry);
          else unownedScored.push(entry);
        }
        ownedScored.sort((a, b) => b.s.score - a.s.score);
        unownedScored.sort((a, b) => b.s.score - a.s.score);
      } catch (_) {
        if (token !== _addSuggestToken) return;
        body.innerHTML = '<div class="deck-tab-muted" style="padding:.75rem 1rem">Could not load catalog — check your connection.</div>';
        return;
      }
    }
  }
  if (token !== _addSuggestToken) return;

  const gate = it => _ckEvaluateCandidate(it.card, deck).ok;
  if (deckPlan && deckPlan.roughMaxDeckBudgetUsd != null) {
    let total = 0;
    for (const c of (deck.cards || [])) {
      const usd = typeof planUsdPrice === 'function' ? planUsdPrice(c) : Number(c.priceTCG);
      if (Number.isFinite(usd) && usd > 0) total += usd * (c.qty || 1);
    }
    if (total > Number(deckPlan.roughMaxDeckBudgetUsd) && typeof logDeckPlan === 'function') {
      logDeckPlan('deck-budget-exceeded', { total, max: deckPlan.roughMaxDeckBudgetUsd });
    }
  }
  const picks = _addsSelectTopPicks(ownedScored, unownedScored, {
    gate,
    deckPlan,
    planOnlyBackfill: usedCatalogFallback ? false : planOnlyBackfill,
    scoreOnly: isAllCards || usedCatalogFallback,
  });
  if (typeof applyPlanBudgetToAddsPicks === 'function' && deckPlan
      && deckPlan.roughMaxPerCardBudgetUsd != null && typeof logDeckPlan === 'function') {
    logDeckPlan('budget-filter', { poolMode: _addsPoolMode, pickCount: picks.length });
  }

  // Re-read plan from the live deck for the banner / hybrid gate.
  if (token !== _addSuggestToken) return;
  const livePlan = typeof getDeckPlan === 'function' ? getDeckPlan(deck) : deckPlan;

  // Plan is hidden for now, so no plan banner is shown.
  const planBanner = '';

  // Hybrid v2: Foundation ranking + readout. Sandbox theme rows only if config allows.
  let hybridPicks = picks;
  let foundationEval = null;
  const planConfirmed = typeof isPlanConfirmed === 'function' && isPlanConfirmed(livePlan);
  if (_hybridModeOn()) {
    try {
      foundationEval = _evaluateDeckFoundation(deck, ctx);
      if (foundationEval && typeof rankFoundationAddPicks === 'function') {
        hybridPicks = rankFoundationAddPicks(hybridPicks, foundationEval);
        if (typeof attachFoundationSwapNotes === 'function' && typeof _suggestCardsToCut === 'function') {
          try {
            const cuts = _suggestCardsToCut(deck);
            hybridPicks = attachFoundationSwapNotes(hybridPicks, cuts, foundationEval);
          } catch (_) { /* optional swap notes */ }
        }
      }
    } catch (_) { /* keep classic ranking */ }
    const wantSandbox = typeof FOUNDATION_CONFIG !== 'undefined' && FOUNDATION_CONFIG.includeSandboxThemeRows;
    if (wantSandbox && planConfirmed) {
      try {
        const wizardAdds = await _fetchWizardThemeAdds(deck, livePlan);
        if (token !== _addSuggestToken) return;
        if (wizardAdds && wizardAdds.length) {
          hybridPicks = _mergeHybridAddPicks(hybridPicks, wizardAdds, ctx);
        }
      } catch (_) { /* Foundation list only */ }
    }
  }

  if (!hybridPicks.length) {
    if (token !== _addSuggestToken) return;
    const hint = (isAllCards || usedCatalogFallback)
      ? 'No suggestions — role targets may be met, or no catalog cards cleared the score / keyword gate.'
      : 'No suggestions in your collection. Switch to All Cards, or raise role targets with ⚙.';
    body.innerHTML = planBanner + `<div class="deck-tab-muted" style="padding:.75rem 1rem">${hint}</div>`;
    return;
  }

  if (token !== _addSuggestToken) return;

  // With Adds & Cuts on, suggestions land in the planned-adds section instead of the deck.
  const swapsOn = _deckSwapsEnabled(deck);
  // Badge = raw score only (Prompt 24) — no /10 display remap.
  const strengthStrip = _renderPrimaryRoleStrengthStrip(ctx);
  const foundationHtml = (_hybridModeOn() && foundationEval && typeof compactFoundationReadoutHtml === 'function')
    ? compactFoundationReadoutHtml(foundationEval, escapeHtml)
    : '';
  body.innerHTML = planBanner + foundationHtml + strengthStrip + hybridPicks.map(({ card, owned, s }) => {
    const id = (card.id || card.scryfallId || card.uid || '').replace(/'/g, "\\'");
    const name = card.name || '';
    const safeName = name.replace(/'/g, "\\'");
    const displayName = escapeHtml(name);
    const scoreLabel = (Number(s.score) || 0).toFixed(1);
    let whyLines = _buildAddWhyLines(s, ctx);
    if (s.foundationWhy) {
      whyLines.unshift({ text: escapeHtml(s.foundationWhy), val: '' });
    }
    if (s.source === 'sandbox' && Array.isArray(s.breakdown) && s.breakdown.length) {
      whyLines = s.breakdown.map(b => ({ text: escapeHtml(b.text || ''), val: escapeHtml(b.val || '') }));
    } else if (s.source === 'sandbox' && Array.isArray(s.reasons) && s.reasons.length) {
      whyLines = s.reasons.map(r => ({ text: escapeHtml(r), val: '' }));
    }
    if ((s.planMatch || 0) > 0 && s.source !== 'sandbox') {
      whyLines.push({ text: `Matches your declared plan`, val: _fmtWhyVal(s.planMatch) });
    }
    const sourceTag = s.source === 'sandbox' ? '<span class="sugg-meta">theme</span>' : '';
    const footer = s.source === 'sandbox'
      ? `Semantic theme fit · ${owned ? 'In your collection' : 'Not in your collection'}`
      : `Role tags: ${s.roles && s.roles.length ? escapeHtml(s.roles.join(', ')) : '—'} · ${owned ? 'In your collection' : 'Not in your collection'}`;
    const why = _suggestWhyDetailHtml('Why suggested', scoreLabel, whyLines, footer);
    const _priceVal = (s.price != null) ? s.price : (s.card && s.card.priceTCG);
    const ownTag = _suggMetaHtml(owned, (_priceVal != null && Number(_priceVal) > 0) ? _priceVal : null);
    const addTitle = swapsOn ? ' title="Add to planned adds — use → Main or apply all swaps when ready"' : '';
    const addBtn = owned
      ? `<button class="btn btn-outline btn-sm"${addTitle} onclick="${swapsOn ? `addOwnedRecommendationToAdds('${safeName}')` : `addOwnedRecommendation('${safeName}')`}">+ Add</button>`
      : `<button class="btn btn-outline btn-sm"${addTitle} onclick="${swapsOn ? `addScryfallCardToAdds('${id}')` : `addScryfallCardToDeck('${id}')`}">+ Add</button>`;
    return `<div class="suggest-item">
      <div class="cut-candidate-row">
        <button type="button" class="cut-score-badge add-score-badge cut-why-toggle" aria-expanded="false" aria-label="Why suggested · score ${scoreLabel}" onclick="_toggleSuggestWhy(this)">${scoreLabel}</button>
        <span class="cut-card-name" onclick="openCardDetail('${id}','deck')">${displayName}</span>
        ${sourceTag}${ownTag}
        ${addBtn}
      </div>
      ${why}
    </div>`;
  }).join('');
}

function _toggleAddPanel() {
  const body = document.getElementById('deckAddSuggestionsBody');
  const btn = document.getElementById('deckAddCollapseBtn');
  if (!body) return;
  const collapsed = body.style.display === 'none';
  body.style.display = collapsed ? '' : 'none';
  // Arrow points right (rotated) while collapsed — matches toggleDeckListCollapse.
  if (btn) btn.classList.toggle('is-rotated', !collapsed);
}

// ── Collapsible info panels below the deck list ───────────────────────────────
// Every info box below the deck list carries the same collapse arrow as the
// Suggested Adds/Cuts headers. Default collapsed; each panel's choice persists
// user-wide in localStorage.
function _deckInfoCollapsed(key) {
  try { return localStorage.getItem('mtg_deck_info_open_' + key) !== '1'; } catch (_) { return true; }
}

function toggleDeckInfoPanel(key) {
  const opening = _deckInfoCollapsed(key);
  try { localStorage.setItem('mtg_deck_info_open_' + key, opening ? '1' : '0'); } catch (_) { /* private mode */ }
  _applyDeckInfoCollapsed();
}

function _applyDeckInfoCollapsed() {
  // Folder tabs replaced per-section collapsing: sections on a tab page always
  // render expanded (the arrows are hidden via CSS; stored prefs are ignored).
  document.querySelectorAll('#tab-decks .deck-info-collapse-btn[data-info-key]').forEach(btn => {
    const panel = btn.closest('.panel');
    if (panel) panel.classList.remove('info-collapsed');
    btn.classList.remove('is-rotated');
  });
}

// ── Deck builder folder tabs ──────────────────────────────────────────────────
// File-folder tabs above the deck detail that page between section groups.
// Panes only hide/show — every section keeps rendering into its usual DOM.
// Choice persists user-wide, not per deck.
// 'design' is the Analytics tab now — the old analytics pane was merged into it,
// so a stored 'analytics' preference maps forward instead of falling back to list.
const _DECK_BUILDER_TABS = ['list', 'design', 'suggestions', 'history'];

function _deckBuilderTab() {
  try {
    const t = localStorage.getItem('mtg_deck_builder_tab');
    if (t === 'analytics') return 'design';
    if (t === 'share') return 'list'; // Share lives in the deck options menu now
    return _DECK_BUILDER_TABS.includes(t) ? t : 'list';
  } catch (_) { return 'list'; }
}

function setDeckBuilderTab(key) {
  if (key === 'analytics') key = 'design';
  if (key === 'share') key = 'list';
  if (!_DECK_BUILDER_TABS.includes(key)) key = 'list';
  try { localStorage.setItem('mtg_deck_builder_tab', key); } catch (_) { /* private mode */ }
  _applyDeckBuilderTab();
}

function _applyDeckBuilderTab() {
  // Suggestions holds Suggested Cuts + Suggested Adds; hide the tab only when
  // both panels hide themselves (adds: empty deck; cuts: deck at or under 100).
  const suggestionsHidden =
    document.getElementById('deckAddSuggestionsPanel')?.style.display === 'none'
    && document.getElementById('deckCutSuggestionsPanel')?.style.display === 'none';
  const suggestionsBtn = document.getElementById('deckFtab-suggestions');
  if (suggestionsBtn) suggestionsBtn.style.display = suggestionsHidden ? 'none' : '';

  let active = _deckBuilderTab();
  if (active === 'suggestions' && suggestionsHidden) active = 'list';

  for (const key of _DECK_BUILDER_TABS) {
    const on = key === active;
    const btn = document.getElementById('deckFtab-' + key);
    const pane = document.getElementById('deckTabPane-' + key);
    if (btn) { btn.classList.toggle('active', on); btn.setAttribute('aria-selected', on ? 'true' : 'false'); }
    if (pane) pane.classList.toggle('active', on);
  }

  // History lives in its own tab: entering it fetches + renders, leaving it
  // just clears the flag (event logging checks it before re-rendering).
  const historyOn = active === 'history';
  if (historyOn !== _deckHistoryVisible) {
    _deckHistoryVisible = historyOn;
    if (historyOn && activeDeckId) {
      // A deck opened from Browse or a share link: its history belongs to the
      // owner and the endpoint refuses, rightly. Show the tab empty rather than
      // firing a request that can only 403.
      if (typeof activeDeckIsPublicView === 'function' && activeDeckIsPublicView()) {
        _deckHistory = [];
        renderDeckHistory();
      } else {
        apiFetch('/deck-history/' + activeDeckId)
          .then(h => { _deckHistory = h; })
          .catch(() => { _deckHistory = []; })
          .then(() => { if (_deckHistoryVisible) renderDeckHistory(); });
      }
    }
  }

  if (active === 'design') {
    // Chart.js canvases created while their pane was display:none have zero
    // size — nudge them once the pane is visible.
    requestAnimationFrame(() => {
      [_probChartInst, _openingHandChartInst, _landCoverageChartInst, _cardDrawAccelChartInst]
        .forEach(inst => { try { inst?.resize(); } catch (_) { /* destroyed */ } });
    });
  } else if (active === 'list' && _deckListRenderedHidden) {
    // Stack layout measures the list container; a render that ran while the
    // pane was display:none measured width 0 — redraw now that it has size.
    _deckListRenderedHidden = false;
    const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    if (deck) renderDeckList(deck);
  }
}

let _deckListRenderedHidden = false;

// ─────────────────────────────────────────────────────────────────────────────

function renderDeckList(deck) {
  const el = document.getElementById('deckCardList');
  if (!el) return;
  // Rendering into the hidden Deck List folder tab measures zero widths; note
  // it so switching back to the tab redraws with real dimensions.
  const _listPane = document.getElementById('deckTabPane-list');
  if (_listPane && !_listPane.classList.contains('active')) _deckListRenderedHidden = true;
  _glassSelectEnsure();
  _bindDeckStackPeek(el);
  _prioritizeVisibleDeckArt(el);
  // innerHTML rebuilds wipe scrollTop; keep the list where the user left it so
  // inspector tag refresh / ownership redraws don't jump to top and re-lazy-load.
  const prevScroll = el.scrollTop;
  const restoreScroll = () => {
    el.scrollTop = prevScroll;
    requestAnimationFrame(() => { el.scrollTop = prevScroll; });
  };
  _renderCutSuggestions(deck);
  _renderAddSuggestions(deck);
  if (typeof renderDeckThemesPanel === 'function') {
    try { renderDeckThemesPanel(deck); } catch (err) { console.error('Deck themes failed:', err); }
  }
  _bindDeckTagGroupHoverLinking(el, false);
  _bindSwapZoneHoverLinking(el, false);
  _bindArchListHoverPreview(el, deck, false);
  _bindArchCardDrag(el, false);
  const filteredCards = _applyDeckListFilter(deck.cards || [], { reportCount: true });
  // One classification per render, shared by the Architecture view's panels and
  // Group By → Architecture (list / visual / nested band skip).
  const archOn = (deckListView === 'architecture' || deckGroupBy === 'architecture');
  const archModel = archOn ? _archModelOrNull(deck, filteredCards) : null;
  _setArchGroupModel(deckGroupBy === 'architecture' ? archModel : null);
  // The semantic goal names the Strategy sections. It is fetched for Suggestions,
  // so on a cold load Architecture renders from themes first — kick the analyze
  // off and repaint once when the goal arrives.
  if (archOn) _ensureArchGoals(deck);

  const maybeboard = _deckMaybeBoard(deck);
  const matchSideboard = _deckMatchSideboardEnabled(deck) ? _deckMatchSideboard(deck) : [];
  const swapsOn = _deckSwapsEnabled(deck);
  const plannedAdds = swapsOn ? _deckPlannedAdds(deck) : [];
  const plannedCuts = swapsOn ? _effectivePlannedCuts(deck) : [];
  // Ghost copies of planned adds — shown in their deck-list groups but never counted
  const addGhosts = swapsOn
    ? _applyDeckListFilter(plannedAdds).map(c => ({ ...c, isCommander: false, _plannedAdd: true }))
    : [];
  const hasExtra = maybeboard.length > 0 || matchSideboard.length > 0 || plannedAdds.length > 0 || plannedCuts.length > 0;
  const validationErrorNames = _deckValidationErrorNameSet(deck);
  const poolHints = {
    mb: maybeboard,
    sb: matchSideboard,
    sbEnabled: _deckMatchSideboardEnabled(deck),
    cuts: plannedCuts,
    swapsEnabled: swapsOn,
    validationErrorNames,
  };
  const applySwapsHtml = swapsOn && !activeDeckIsShared && (plannedAdds.length || plannedCuts.length)
    ? `<button type="button" class="deck-swaps-apply-btn" onclick="applyDeckSwaps()" title="Apply every planned add and cut at once (optional — you can also move cards one at a time)">Apply all swaps</button>`
    : '';
  const mergeAddGhostGroups = groups => {
    if (!addGhosts.length) return groups;
    for (const [g, arr] of Object.entries(_buildDeckGroups(addGhosts, deckGroupBy))) {
      if (!arr.length) continue;
      if (groups[g]) groups[g].push(...arr);
      else groups[g] = arr;
    }
    return groups;
  };
  // Per-group "→ N after swaps" (same pattern as the deck-size indicator above):
  // group total + its ADD ghosts − planned cuts of its mainboard cards. Empty
  // when the group has no planned swaps.
  const groupProjectedHtml = (cards, total) => {
    if (!swapsOn) return '';
    const addQty = cards.reduce((s, c) => s + (c._plannedAdd ? (c.qty || 1) : 0), 0);
    let cutQty = 0;
    if (plannedCuts.length) {
      const seen = new Set();
      for (const c of cards) {
        if (c._plannedAdd) continue;
        const key = getCardInventoryKey(c);
        if (seen.has(key)) continue;
        seen.add(key);
        cutQty += _plannedCutQtyForDeckSlot(plannedCuts, key, c);
      }
    }
    if (!addQty && !cutQty) return '';
    return _deckSwapsProjectedHtml(total + addQty - cutQty, 'Cards in this group if all planned adds and cuts were applied');
  };

  if (!deck.cards.length && !hasExtra) {
    el.innerHTML = '<div class="deck-list-muted-center">No cards yet — search for cards above to add them</div>';
    el.onclick = null;
    _scheduleDeckTokensRefresh(deck);
    restoreScroll();
    return;
  }
  if (!filteredCards.length && !hasExtra) {
    el.innerHTML = '<div class="deck-list-muted-center">No matching cards in this deck list</div>';
    el.onclick = null;
    _scheduleDeckTokensRefresh(deck);
    restoreScroll();
    return;
  }

  if (deckListView === 'architecture') {
    _detachVertStackObserver();
    _detachArchStackObserver();
    if (isDeckOwnershipEnabled()) _rebuildOwnershipMaps();
    const listZoneInner = _renderDeckExtraZoneList(deck, 'mb', 'Maybe board', maybeboard, 'No maybe board cards — click → MB on any card above to add it', validationErrorNames) +
      (_deckMatchSideboardEnabled(deck)
        ? _renderDeckExtraZoneList(deck, 'sb', 'Sideboard', matchSideboard, 'No sideboard cards — click → SB on any card above to add it', validationErrorNames)
        : '') +
      (swapsOn
        ? _renderDeckExtraZoneList(deck, 'add', 'Adds', plannedAdds, 'No planned adds — drag cards here from search or the maybe board', validationErrorNames) +
          _renderDeckExtraZoneList(deck, 'cut', 'Cuts', plannedCuts, 'No planned cuts — drag deck cards here to mark them', validationErrorNames)
        : '');
    const extraListHtml = _deckExtraZonesWrapOpenHtml(deck, listZoneInner + applySwapsHtml, 'deck-extra-zones-wrap--list');
    const model = archModel;
    if (!model) {
      el.innerHTML = '<div class="deck-list-muted-center">Could not build the Architecture view.</div>' + extraListHtml;
      restoreScroll();
      return;
    }
    const canEdit = typeof canEditActiveDeck !== 'function' || canEditActiveDeck();
    _archForceMobileDefaults();
    const stackedLayout = archPanelLayout === 'vertical';
    const stackedVisual = stackedLayout && archCardMode === 'visual';
    if (stackedLayout) {
      const maxN = typeof architectureMaxSubCount === 'function'
        ? architectureMaxSubCount(model)
        : 4;
      _archApplyFitFromWidth(_archStackContainerWidth(el), true, maxN);
    }
    const html = architectureViewHtml(model, {
      canEdit: canEdit && !activeDeckIsShared,
      // Phones used to get the compact readout — per-category chips, five
      // representative cards, and the rest behind "Show all cards". The full
      // list is wanted on mobile too, so nothing collapses now. The compact
      // path stays in architectureViewHtml (and under test) for reuse.
      compact: false,
      panelLayout: archPanelLayout,
      cardMode: archCardMode,
      stackContainerWidth: stackedVisual ? Math.max(0, _archFitWidth) : 0,
      archCardSize: stackedVisual ? _archFitCardSize : 0,
      visualStackCols: stackedVisual ? Math.max(1, _archFitStacks) : 0,
      badgeHtml: (c, badgeOpts) => (typeof _defaultTagBadgeHtml === 'function' ? _defaultTagBadgeHtml(c, badgeOpts) : ''),
      manaHtml: (c) => _archManaCostHtml(c),
      cardHtml: (row, o) => (archCardMode === 'visual' ? _archVisualTile(row, o) : null),
      sortRows: _archSortRows,
      groupRows: _archGroupRows,
    });
    el.innerHTML = html + extraListHtml;
    el.onclick = e => {
      if (_archSuppressClick) {
        _archSuppressClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (_handleDeckExtraZoneToggleClick(e)) return;
      const panelMenuBtn = e.target.closest('[data-arch-panel-menu]');
      if (panelMenuBtn) {
        e.preventDefault();
        e.stopPropagation();
        _openArchitectureSectionMenu(
          panelMenuBtn.getAttribute('data-arch-cat'),
          panelMenuBtn,
          model,
        );
        return;
      }
      const promoteBtn = e.target.closest('[data-arch-promote-strategy]');
      if (promoteBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof architecturePromoteDetectedTheme === 'function') {
          architecturePromoteDetectedTheme(promoteBtn.getAttribute('data-arch-promote-strategy'));
        }
        return;
      }
      const subMenuBtn = e.target.closest('[data-arch-sub-menu]');
      if (subMenuBtn) {
        e.preventDefault();
        e.stopPropagation();
        _openArchitectureSubsectionMenu(
          subMenuBtn.getAttribute('data-arch-cat'),
          subMenuBtn.getAttribute('data-arch-sub'),
          subMenuBtn,
        );
        return;
      }
      const menuBtn = e.target.closest('[data-arch-menu]');
      const card = e.target.closest(ARCH_CARD_SEL);
      const gesture = _archCardGesture(_isTouchPrimaryUi() ? 'touch' : 'mouse', {
        onMenuBtn: !!menuBtn,
        hasMenu: !!card?.querySelector('[data-arch-menu]'),
        actionsOpen: !!card?.classList.contains('arch-card--actions-open'),
      });
      if (gesture === 'menu') {
        e.preventDefault();
        e.stopPropagation();
        _openArchitectureMenu(menuBtn.getAttribute('data-arch-menu'), menuBtn, model);
        return;
      }
      if (!card || !card.dataset.uid) {
        _closeArchCardActions();
        return;
      }
      if (gesture === 'reveal-actions') {
        _closeArchCardActions(card);
        card.classList.add('arch-card--actions-open');
        return;
      }
      _closeArchCardActions();
      _hideCardHoverPreview();
      openCardDetail(card.dataset.uid, 'deck');
    };
    _bindDeckTagGroupHoverLinking(el, true);
    _bindSwapZoneHoverLinking(el, swapsOn);
    _bindArchListHoverPreview(el, deck, archCardMode !== 'visual');
    _bindArchCardDrag(el, canEdit && !activeDeckIsShared && !_deckIsPhone());
    if (stackedLayout) {
      const view = document.getElementById('deckArchitectureView');
      if (view) {
        if (stackedVisual) view.style.setProperty('--deck-card-w', _archFitCardSize + 'px');
        else view.style.setProperty('--arch-text-col-w', _archFitCardSize + 'px');
      }
      _syncArchStackedSizeSlider();
      _attachArchStackObserver(el, deck);
    } else {
      _detachArchStackObserver();
      _syncArchStackedSizeSlider();
    }
    _syncDeckStackLayoutResetBtn(deck);
    _scheduleDeckTokensRefresh(deck);
    restoreScroll();
    return;
  }

  if (deckListView === 'grid') {
    _detachArchStackObserver();
    if (isDeckOwnershipEnabled()) _rebuildOwnershipMaps();
    const groups = mergeAddGhostGroups(_buildDeckGroups(_mergeBasicLandFinishes(filteredCards), deckGroupBy));
    const entries = Object.entries(groups).filter(([, v]) => v.length > 0);
    const isVertical = deckStackOrient === 'vertical';
    const orientClass = isVertical ? ' vertical' : '';

    function _renderGroup([grp, cards], opts = {}) {
      const total = _deckGroupCardCount(cards);
      const sorted = _deckStackSortCards(cards);
      const cardsCls = opts.cardsOnly ? ' deck-stack-group--cards' : '';
      const grpAttr = _deckStackGroupAttr(grp);
      return `
        <div class="deck-stack-group${cardsCls}" data-stack-group="${grpAttr}">
          <div class="deck-stack-group-label deck-stack-group-label--drag" title="Drag onto another group to swap positions" onpointerdown="_deckStackGroupPointerDown(event)">${escapeHtml(grp)} <span class="deck-stack-group-count">(${total})</span>${groupProjectedHtml(cards, total)}</div>
          <div class="deck-stack-cards${orientClass}">${sorted.map(c => _stackTile(c, c._plannedAdd ? 'add' : 'main', poolHints)).join('')}</div>
        </div>`;
    }

    const zoneInner = _renderDeckExtraZoneGrid(deck, 'mb', 'Maybe board', maybeboard, ' vertical', 'No maybe board cards — click → MB on any card to add it', poolHints) +
      (_deckMatchSideboardEnabled(deck)
        ? _renderDeckExtraZoneGrid(deck, 'sb', 'Sideboard', matchSideboard, ' vertical', 'No sideboard cards — click → SB on any card to add it', poolHints)
        : '') +
      (swapsOn
        ? _renderDeckExtraZoneGrid(deck, 'add', 'Adds', plannedAdds, ' vertical', 'No planned adds — drag cards here from search or the maybe board', poolHints) +
          _renderDeckExtraZoneGrid(deck, 'cut', 'Cuts', plannedCuts, ' vertical', 'No planned cuts — drag deck cards here to mark them', poolHints)
        : '');
    const extraZonesHtml = _deckExtraZonesWrapOpenHtml(deck, zoneInner + applySwapsHtml);
    const layout = _deckStackZoneLayout(el, deck, isVertical);

    if (isVertical) {
      const cols = _assignGroupsToColumns(entries, layout.numCols, deck.id, deckGroupBy);
      if (layout.zonesBeside) {
        const backplatesHtml = cols
          .map(colGroups => `<div class="deck-stack-column">${colGroups.map(_renderStackGroupBackplate).join('')}</div>`)
          .join('');
        const cardsHtml = cols
          .map(colGroups => `<div class="deck-stack-column">${colGroups.map(g => _renderGroup(g, { cardsOnly: true })).join('')}</div>`)
          .join('');
        el.innerHTML = `<div class="deck-stack-view vertical-orient${layout.layoutClass}" style="${layout.stackStyle}">` +
          `<div class="deck-stack-layers">` +
          `<div class="deck-stack-backplates vertical-orient">${backplatesHtml}</div>` +
          `<div class="deck-mainboard-area vertical-orient deck-mainboard-area--cards">${cardsHtml}</div>` +
          `</div>` +
          extraZonesHtml +
          `</div>`;
        _scheduleDeckStackBackplateSync(el);
      } else {
        const mainboardHtml = cols
          .map(colGroups => `<div class="deck-stack-column">${colGroups.map(_renderGroup).join('')}</div>`)
          .join('');
        el.innerHTML = `<div class="deck-stack-view vertical-orient${layout.layoutClass}" style="${layout.stackStyle}">` +
          `<div class="deck-mainboard-area vertical-orient">${mainboardHtml}</div>` +
          extraZonesHtml + `</div>`;
      }
      _attachVertStackObserver(el, deck);
    } else {
      _detachVertStackObserver();
      _detachArchStackObserver();
      el.innerHTML = `<div class="deck-stack-view${layout.layoutClass}" style="${layout.stackStyle}">` +
        `<div class="deck-mainboard-area">${entries.map(_renderGroup).join('')}</div>` +
        extraZonesHtml + `</div>`;
    }

    el.onclick = e => {
      if (_deckConsumeSuppressClick()) return;
      if (_handleDeckExtraZoneToggleClick(e)) return;
      // Read-only deck: collapsing a zone and opening a card still work; nothing
      // that writes does, however the click arrived.
      const canEditHere = typeof canEditActiveDeck !== 'function' || canEditActiveDeck();
      if (!canEditHere) {
        const tileRO = e.target.closest('.deck-stack-card');
        if (tileRO) openCardDetail(tileRO.dataset.uid || tileRO.dataset.sid, 'deck');
        return;
      }
      const removeBtn = e.target.closest('.stack-remove');
      if (removeBtn) {
        const z = removeBtn.dataset.zone;
        if (z === 'mb') removeFromSideboard(removeBtn.dataset.uid);
        else if (z === 'sb') removeFromMatchSideboard(removeBtn.dataset.uid);
        else if (z === 'add') removeFromPlannedAdds(removeBtn.dataset.uid);
        else if (z === 'cut') removeFromPlannedCuts(removeBtn.dataset.uid);
        else removeFromDeck(removeBtn.dataset.uid);
        return;
      }
      const swapBtn = e.target.closest('.stack-swap');
      if (swapBtn) {
        const uid = swapBtn.dataset.uid;
        const fromZone = swapBtn.dataset.swapZone;
        const tileZone = swapBtn.closest('.deck-stack-card')?.dataset?.zone;
        if (tileZone === 'add') commitPlannedAdd(uid);
        else if (tileZone === 'cut') {
          if (swapBtn.dataset.swapAction === 'commit') commitPlannedCut(uid);
          else unmarkPlannedCut(uid);
        }
        else if (tileZone && tileZone !== 'main') moveToMainboard(uid, tileZone);
        else if (fromZone === 'sb') moveToMatchSideboard(uid);
        else moveToSideboard(uid);
        return;
      }
      const versionBtn = e.target.closest('.stack-version');
      if (versionBtn) {
        const tile = versionBtn.closest('.deck-stack-card');
        openVersionPicker(activeDeckId, tile.dataset.uid, tile.dataset.name);
        return;
      }
      const tile = e.target.closest('.deck-stack-card');
      if (tile) openCardDetail(tile.dataset.uid || tile.dataset.sid, 'deck');
    };

    _attachDeckDragHandlers(el);
    _bindDeckTagGroupHoverLinking(el, _isTagGroupByMode(deckGroupBy));
    _bindSwapZoneHoverLinking(el, swapsOn);
    _bindDeckStackPeek(el);
    _prioritizeVisibleDeckArt(el);
    _syncDeckStackLayoutResetBtn(deck);
    _scheduleDeckTokensRefresh(deck);
    restoreScroll();
    return;
  }

  _detachVertStackObserver();
  _detachArchStackObserver();
  if (isDeckOwnershipEnabled()) _rebuildOwnershipMaps();

  // List view — grouped by selected mode
  const groups = mergeAddGhostGroups(_buildDeckGroups(filteredCards, deckGroupBy || 'type'));
  const listZoneInner = _renderDeckExtraZoneList(deck, 'mb', 'Maybe board', maybeboard, 'No maybe board cards — click → MB on any card above to add it', validationErrorNames) +
    (_deckMatchSideboardEnabled(deck)
      ? _renderDeckExtraZoneList(deck, 'sb', 'Sideboard', matchSideboard, 'No sideboard cards — click → SB on any card above to add it', validationErrorNames)
      : '') +
    (swapsOn
      ? _renderDeckExtraZoneList(deck, 'add', 'Adds', plannedAdds, 'No planned adds — drag cards here from search or the maybe board', validationErrorNames) +
        _renderDeckExtraZoneList(deck, 'cut', 'Cuts', plannedCuts, 'No planned cuts — drag deck cards here to mark them', validationErrorNames)
      : '');
  const extraListHtml = _deckExtraZonesWrapOpenHtml(deck, listZoneInner + applySwapsHtml, 'deck-extra-zones-wrap--list');
  el.onclick = e => {
    if (_deckConsumeSuppressClick()) return;
    if (_handleDeckExtraZoneToggleClick(e)) return;
  };
  const mainListHtml = (Object.entries(groups).filter(([, v]) => v.length > 0).map(([grp, cards]) => {
    const groupTotal = _deckGroupCardCount(cards);
    return `
    <div class="deck-list-group-head deck-list-group-head--main" data-stack-group="${_deckStackGroupAttr(grp)}">${escapeHtml(grp)} (${groupTotal})${groupProjectedHtml(cards, groupTotal)}</div>
    ${_deckStackSortCards(cards).map(c => {
      if (c._plannedAdd) {
        const dkAdd = _deckCardDragKey(c).replace(/'/g, "\\'");
        const ownAdd = _deckCardOwnership(c);
        return `
      <div class="deck-card-row deck-zone-draggable is-planned-add${ownAdd.notOwned ? ' not-owned' : ''}" data-uid="${_deckCardDragKey(c)}" data-zone="add" data-card-key="${getCardInventoryKey(c)}" data-card-name-key="${String(c.name || '').trim().toLowerCase().replace(/"/g, '&quot;')}" onpointerdown="_deckZoneCardPointerDown(event)" onclick="openCardDetail('${c.uid || c.scryfallId}','deck')">
        <span class="deck-card-name">${escapeHtml(c.name)}</span><span class="deck-row-add-flag" title="Planned add — not counted in the deck">ADD</span>${_deckRowOwnershipChipHtml(ownAdd)}
        <span style="display:flex;gap:5px;align-items:center">${sortColorsWUBRG(c.colors).map(col => `<img src="https://svgs.scryfall.io/card-symbols/${col}.svg" class="mana-pip" alt="${col}" title="${col}">`).join('')}</span>
        <button class="btn btn-ghost btn-sm" title="Move into the deck now" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();commitPlannedAdd('${dkAdd}')">→ Main</button>
        <div style="display:flex;align-items:center;gap:5px;margin-left:auto" onclick="event.stopPropagation()">
          <button class="btn btn-ghost btn-sm btn-icon" title="Remove one" onclick="adjustPlannedAddQtyByUid('${dkAdd}',-1)">−</button>
          <span class="deck-list-qty">${c.qty||1}</span>
          <button class="btn btn-ghost btn-sm btn-icon" title="Add one" onclick="adjustPlannedAddQtyByUid('${dkAdd}',1)">+</button>
        </div>
      </div>`;
      }
      const mbRow = _maybeBoardQtyForDeckSlot(maybeboard, getCardInventoryKey(c));
      const sbRow = _matchSideboardQtyForDeckSlot(matchSideboard, getCardInventoryKey(c));
      const cutRow = swapsOn ? _plannedCutQtyForDeckSlot(plannedCuts, getCardInventoryKey(c), c) : 0;
      const mbRowHtml = mbRow > 0
        ? `<span class="deck-row-mb-pool" title="Same printing on maybe board">MB ×${mbRow}</span>`
        : '';
      const sbRowHtml = sbRow > 0
        ? `<span class="deck-row-sb-pool" title="Same printing on sideboard">SB ×${sbRow}</span>`
        : '';
      const cutRowHtml = cutRow > 0
        ? `<span class="deck-row-cut-flag" title="Planned cut — still in the deck">CUT${(c.qty || 1) > 1 ? ` ×${cutRow}` : ''}</span>`
        : '';
      const rowTags = typeof _getGlobalCustomTagsForCard === 'function'
        ? _getGlobalCustomTagsForCard(c)
        : _sortUserTagsForDisplay((c.customTags || []).filter(Boolean));
      const rowTagHtml = rowTags.length
        ? `<span class="deck-row-tags" onclick="event.stopPropagation()">${rowTags.map(t => _deckTagChipHtml(t, { deck, interactive: true, size: '0.62rem' })).join('')}</span>`
        : '';
      const rowIsGc = typeof isGameChangerCard === 'function' && isGameChangerCard(c);
      const gcRowHtml = rowIsGc
        ? `<span class="deck-gc-chip" title="Commander game changer">GC</span>`
        : '';
      const rowOwn = _deckCardOwnership(c);
      const ownChipHtml = _deckRowOwnershipChipHtml(rowOwn);
      return `
      <div class="deck-card-row deck-zone-draggable${rowOwn.notOwned ? ' not-owned' : ''}${rowIsGc ? ' is-game-changer' : ''}${cutRow > 0 ? ' is-planned-cut' : ''}${_deckCardValidationClass(c, validationErrorNames)}" data-uid="${_deckCardDragKey(c)}" data-zone="main" data-card-key="${getCardInventoryKey(c)}" data-card-name-key="${String(c.name || '').trim().toLowerCase().replace(/"/g, '&quot;')}" onpointerdown="_deckZoneCardPointerDown(event)" onclick="openCardDetail('${c.uid || c.scryfallId}','deck')">
        <span class="deck-card-name">${escapeHtml(c.name)}</span>${gcRowHtml}${ownChipHtml}${rowTagHtml}
        ${_defaultTagBadgeHtml(c)}<span style="display:flex;gap:5px;align-items:center">${sortColorsWUBRG(c.colors).map(col => `<img src="https://svgs.scryfall.io/card-symbols/${col}.svg" class="mana-pip" alt="${col}" title="${col}">`).join('')}</span>
        ${mbRowHtml}${sbRowHtml}${cutRowHtml}
        <button class="btn btn-ghost btn-sm btn-icon deck-row-secondary" title="Edit My Tags" aria-label="Edit My Tags" onclick="event.stopPropagation();openGlobalTagPickerForCard('${c.uid || c.scryfallId || ''}')"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:13px;height:13px"><path d="M8.7 2.2H13a.8.8 0 0 1 .8.8v4.3a1 1 0 0 1-.3.7l-5.5 5.5a1 1 0 0 1-1.4 0L2.5 9.4a1 1 0 0 1 0-1.4L8 2.5a1 1 0 0 1 .7-.3z"/><circle cx="10.8" cy="5.2" r="0.9" fill="currentColor" stroke="none"/></svg></button>
        <button class="btn btn-ghost btn-sm btn-icon deck-row-secondary" title="Change printing" aria-label="Change printing" onclick="event.stopPropagation();openVersionPicker('${activeDeckId}','${c.uid || c.scryfallId || ''}','${(c.name || '').replace(/'/g, "\\'")}')"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:13px;height:13px"><path d="M13 8a5 5 0 0 1-8.6 3.5"/><path d="M3 8a5 5 0 0 1 8.6-3.5"/><path d="M11.6 1.8v2.7H8.9"/><path d="M4.4 14.2v-2.7h2.7"/></svg></button>
        <button class="btn btn-ghost btn-sm deck-row-secondary" title="Move to maybe board" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();moveToSideboard('${c.uid || ''}')">→ MB</button>
        ${_deckMatchSideboardEnabled(deck) ? `<button class="btn btn-ghost btn-sm deck-row-secondary" title="Move to sideboard" style="font-size:0.65rem;padding:1px 6px" onclick="event.stopPropagation();moveToMatchSideboard('${c.uid || ''}')">→ SB</button>` : ''}
        <div style="display:flex;align-items:center;gap:5px;margin-left:auto" onclick="event.stopPropagation()">
          <button class="btn btn-ghost btn-sm btn-icon" title="Remove one" onclick="adjustDeckCardQtyByUid('${c.uid || ''}',-1)">−</button>
          <span class="deck-list-qty">${c.qty||1}</span>
          <button class="btn btn-ghost btn-sm btn-icon" title="Add one" onclick="adjustDeckCardQtyByUid('${c.uid || ''}',1)">+</button>
        </div>
      </div>`;
    }).join('')}
  `; }).join('') || '<div class="deck-list-muted-center">No cards yet</div>');
  el.innerHTML = `<div class="deck-mainboard-area deck-mainboard-area--list">${mainListHtml}</div>` + extraListHtml;

  _attachDeckDragHandlers(el);
  _bindDeckTagGroupHoverLinking(el, _isTagGroupByMode(deckGroupBy));
  _bindSwapZoneHoverLinking(el, swapsOn);
  _syncDeckStackLayoutResetBtn(deck);
  _scheduleDeckTokensRefresh(deck);
  restoreScroll();
}

/** CMC-bucket (0–7+) non-land mana curve targets by format — normalized in caller. */
const _IDEAL_MANA_BASE_BY_FORMAT = {
  Commander:   [0.06, 0.13, 0.20, 0.20, 0.16, 0.12, 0.08, 0.05],
  Brawl:       [0.06, 0.15, 0.22, 0.22, 0.15, 0.10, 0.06, 0.04],
  Oathbreaker: [0.06, 0.15, 0.22, 0.22, 0.15, 0.10, 0.06, 0.04],
  Standard:    [0.05, 0.14, 0.22, 0.22, 0.18, 0.12, 0.05, 0.02],
  Pioneer:     [0.05, 0.14, 0.22, 0.22, 0.18, 0.12, 0.05, 0.02],
  Modern:      [0.05, 0.14, 0.22, 0.22, 0.18, 0.12, 0.05, 0.02],
  Legacy:      [0.05, 0.13, 0.21, 0.22, 0.18, 0.13, 0.06, 0.02],
  Vintage:     [0.05, 0.13, 0.21, 0.22, 0.18, 0.13, 0.06, 0.02],
  Pauper:      [0.06, 0.16, 0.24, 0.22, 0.14, 0.10, 0.06, 0.02],
  Draft:       [0.08, 0.18, 0.24, 0.20, 0.14, 0.10, 0.04, 0.02],
  Sealed:      [0.08, 0.18, 0.24, 0.20, 0.14, 0.10, 0.04, 0.02],
};

function _idealManaBaseForFormat(format) {
  const f = String(format || '');
  if (_IDEAL_MANA_BASE_BY_FORMAT[f]) return _IDEAL_MANA_BASE_BY_FORMAT[f].slice();
  return _IDEAL_MANA_BASE_BY_FORMAT.Commander.slice();
}

function _normalizePositive(arr) {
  const s = arr.reduce((a, v) => a + Math.max(0, v), 0);
  if (s <= 0) return arr.map(() => 1 / arr.length);
  return arr.map(v => Math.max(0, v) / s);
}

function _deckLandQtyForManaIdeal(deck) {
  return (deck.cards || []).reduce((s, c) => {
    if (_isLandDeckCard(c)) return s + (c.qty || 1);
    return s;
  }, 0);
}

function _deckRampScoreForManaIdeal(deck) {
  let score = 0;
  (deck.cards || []).forEach(c => {
    if (_isLandDeckCard(c)) return;
    const txt = String(c.oracleText || '').toLowerCase();
    const t = String(c.type || '').toLowerCase();
    const q = c.qty || 1;
    if (txt.includes('create a treasure')) score += 0.65 * q;
    if (/\badd\s+\{/.test(txt) || txt.includes('add one mana') || txt.includes('add two mana') || txt.includes('add three mana')) {
      score += t.includes('creature') || t.includes('artifact') ? 0.85 * q : 0.35 * q;
    }
    if (txt.includes('search your library') && (txt.includes('land') || txt.includes('basic'))) score += 0.45 * q;
    const tags = [...(c.customTags || [])].map(x => String(x).toLowerCase());
    if (tags.includes('ramp')) score += 0.5 * q;
  });
  return score;
}

function _commanderCardForManaIdeal(deck) {
  if (!deck || !_isCommanderFormatName(deck.format || '')) return null;
  let c = (deck.cards || []).find(x => x.isCommander);
  if (!c && deck.commander) {
    const want = _normalizeCommanderNameKey(deck.commander);
    c = (deck.cards || []).find(x => _normalizeCommanderNameKey(x.name) === want);
  }
  return c || null;
}

function _computeIdealManaSpeed(deck, landQty, spellQty) {
  const mode = String(deck.manaIdealArchetype || 'auto').toLowerCase();
  const fixed = { aggro: 14, balanced: 48, mid: 62, control: 88 };
  if (fixed[mode] != null) return { speed: fixed[mode], auto: false };

  let speed = 50;
  const spellN = Math.max(1, spellQty);
  const mainTotal = landQty + spellN;
  const landPct = mainTotal > 0 ? landQty / mainTotal : 0.36;

  if (landPct > 0.38) speed += Math.min(24, (landPct - 0.38) * 140);
  if (landPct < 0.32) speed -= Math.min(22, (0.32 - landPct) * 120);

  const ramp = _deckRampScoreForManaIdeal(deck);
  speed += Math.min(20, ramp * 2.1);

  if (_isCommanderFormatName(deck.format || '')) {
    const cmd = _commanderCardForManaIdeal(deck);
    const cc = Number(cmd?.cmc);
    if (Number.isFinite(cc)) speed += (cc - 4) * 5.5;
  }

  return { speed: Math.max(0, Math.min(100, speed)), auto: true };
}

function _shapeIdealManaWeights(base, speed01) {
  const s = Math.max(0, Math.min(1, speed01));
  const peakIdx = 2.05 + s * 2.95;
  const sigma = 1.42;
  const gauss = [0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.exp(-0.5 * Math.pow((i - peakIdx) / sigma, 2)));
  const gSum = gauss.reduce((a, b) => a + b, 0) || 1;
  const gn = gauss.map(x => x / gSum);
  const t = 0.26 + 0.52 * s;
  const mix = base.map((b, i) => (1 - t) * b + t * gn[i]);
  return _normalizePositive(mix);
}

function _computeIdealManaCurveContext(deck, counts) {
  const nonlandTotal = counts.reduce((s, n) => s + n, 0);
  const landQty = _deckLandQtyForManaIdeal(deck);
  const base = _idealManaBaseForFormat(deck.format);
  const { speed, auto } = _computeIdealManaSpeed(deck, landQty, nonlandTotal);
  const idealWeights = _shapeIdealManaWeights(base, speed / 100);
  const ideal = idealWeights.map(w => nonlandTotal * w);
  const parts = [];
  parts.push(`${deck.format || 'Deck'} baseline`);
  parts.push(auto ? `auto speed ${Math.round(speed)}` : `${deck.manaIdealArchetype} (${Math.round(speed)})`);
  if (landQty) parts.push(`${landQty} lands`);
  const ramp = _deckRampScoreForManaIdeal(deck);
  if (ramp > 0.4) parts.push(`ramp score ${ramp.toFixed(1)}`);
  const cmd = _commanderCardForManaIdeal(deck);
  if (cmd && Number.isFinite(Number(cmd.cmc))) parts.push(`cmd MV ${cmd.cmc}`);
  return {
    idealWeights,
    ideal,
    nonlandTotal,
    speed,
    auto,
    summary: parts.join(' · '),
  };
}

let _manaCurveFilter = 'all';
function setManaCurveFilter(f) {
  _manaCurveFilter = f;
  const deck = getActiveDeck();
  if (deck) renderManaCurve(deck);
}

function _manaCurveFilterFn(card) {
  const f = _manaCurveFilter;
  if (!f || f === 'all') return true;
  const type = (card.type || '').toLowerCase();
  if (f === 'creature')    return type.includes('creature');
  if (f === 'instant')     return type.includes('instant');
  if (f === 'sorcery')     return type.includes('sorcery');
  if (f === 'enchantment') return type.includes('enchantment');
  if (f === 'artifact')    return type.includes('artifact');
  if (f === 'planeswalker') return type.includes('planeswalker');
  return _probTagsOnCard(card).includes(f);
}

function _renderManaIdealControls(deck) {
  const wrap = document.getElementById('manaIdealControls');
  if (!wrap) return;
  if (!deck) {
    wrap.innerHTML = '';
    wrap.style.display = 'none';
    return;
  }
  wrap.style.display = '';
  const mode = String(deck.manaIdealArchetype || 'auto');
  const landQty = _deckLandQtyForManaIdeal(deck);
  const spellQty = (deck.cards || []).reduce((s, c) => (s + (_isLandDeckCard(c) ? 0 : (c.qty || 1))), 0);
  const { speed, auto } = _computeIdealManaSpeed(deck, landQty, spellQty);
  const hint = auto
    ? `Ideal curve uses format, lands (${landQty}), ramp, and commander mana value. Speed ≈ ${Math.round(speed)}/100.`
    : `Fixed “${mode}” curve (${Math.round(speed)}/100). Pick Auto to derive from this deck.`;
  const sharedNote = activeDeckIsShared ? ' <span class="mana-ideal-shared-note">(shared — view only)</span>' : '';
  const disabled = activeDeckIsShared ? ' disabled' : '';
  const onchg = activeDeckIsShared ? '' : ' onchange="onManaIdealArchetypeChange(this.value)"';
  wrap.innerHTML = `
    <label for="manaIdealArchetypeSelect">Ideal curve</label>
    <select id="manaIdealArchetypeSelect" data-glass-label=""${onchg}${disabled}>
      <option value="auto" ${mode === 'auto' ? 'selected' : ''}>Auto</option>
      <option value="aggro" ${mode === 'aggro' ? 'selected' : ''}>Aggro</option>
      <option value="balanced" ${mode === 'balanced' ? 'selected' : ''}>Balanced</option>
      <option value="mid" ${mode === 'mid' ? 'selected' : ''}>Mid</option>
      <option value="control" ${mode === 'control' ? 'selected' : ''}>Control</option>
    </select>
    <span class="mana-ideal-hint" title="${String(hint).replace(/"/g, '&quot;')}">${hint}${sharedNote}</span>`;
  _glassSelectEnsure(); // this render recreated the select
}

function onManaIdealArchetypeChange(val) {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  const v = String(val || 'auto').toLowerCase();
  const ok = new Set(['auto', 'aggro', 'balanced', 'mid', 'control']);
  deck.manaIdealArchetype = ok.has(v) ? v : 'auto';
  saveActiveDeck(deck);
  renderManaCurve(deck);
}

function renderManaCurve(deck) {
  _renderManaIdealControls(deck);
  const el = document.getElementById('manaCurve');
  if (!el || !deck) return;
  const isFiltered = _manaCurveFilter !== 'all';
  const buckets = [0,1,2,3,4,5,6,7];

  // Filtered card set for the curve
  const nonlandCards = (deck.cards || []).filter(c => !_isLandDeckCard(c));
  const filteredCards = isFiltered ? nonlandCards.filter(_manaCurveFilterFn) : nonlandCards;
  const counts = buckets.map(cmc =>
    filteredCards.filter(c => Math.round(_effectiveCmc(c)) === cmc).reduce((s,c) => s+c.qty, 0)
  );

  // Average CMC (weighted by qty, capped at 7 for display)
  let totalCmcSum = 0, totalQty = 0;
  filteredCards.forEach(c => { const q = c.qty || 1; totalCmcSum += Math.min(_effectiveCmc(c), 7) * q; totalQty += q; });
  const avgCMC = totalQty > 0 ? totalCmcSum / totalQty : 0;

  // Fit score only meaningful for full (unfiltered) deck
  const { idealWeights, ideal, nonlandTotal, summary } = _computeIdealManaCurveContext(deck,
    isFiltered ? buckets.map(cmc => nonlandCards.filter(c => Math.round(_effectiveCmc(c)) === cmc).reduce((s,c)=>s+c.qty,0)) : counts
  );
  const actualNorm = nonlandTotal > 0 ? counts.map(n => n / nonlandTotal) : counts.map(() => 0);
  const l1 = actualNorm.reduce((sum, n, i) => sum + Math.abs(n - idealWeights[i]), 0);
  const fit = Math.max(0, Math.min(1, 1 - (l1 / 2)));
  const fitPct = Math.round(fit * 100);
  // Fit grade on the liquid-glass scale: blue = tight fit, purple = poor fit.
  // Fits below 50% are all "bad" — clamp so the scale spreads over 50-100.
  const fitColor = _lgxVerdictColor((fitPct - 50) / 50);
  const labels = buckets.map(cmc => (cmc === 7 ? '7+' : String(cmc)));
  const dataMax = Math.max(...counts, ...(isFiltered ? [] : ideal), 0);
  // Cubic smoothing overshoots peaks and can dip below zero between points.
  const yMin = -0.5;
  const yMax = Math.max(1, Math.ceil(dataMax * 1.18 + (dataMax >= 8 ? 2 : 1)));
  const yRange = yMax - yMin;
  const w = 760;
  const h = 224;
  const pad = { l: 24, r: 16, t: 10, b: 34 };
  const drawW = w - pad.l - pad.r;
  const drawH = h - pad.t - pad.b;
  const xAt = i => pad.l + ((drawW * i) / Math.max(1, labels.length - 1));
  const yAt = v => pad.t + drawH - (((v - yMin) / yRange) * drawH);
  const plotClipId = 'manaCurvePlotClip';
  const smoothPath = arr => {
    const pts = arr.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
    if (!pts.length) return '';
    if (pts.length === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    return d;
  };
  const actualPath = smoothPath(counts);
  const idealPath = isFiltered ? '' : smoothPath(ideal);

  // Average CMC vertical line
  const avgX = xAt(avgCMC).toFixed(2);
  const avgLabel = avgCMC.toFixed(1);
  const avgLineEl = totalQty > 0 ? `
    <line x1="${avgX}" y1="${pad.t}" x2="${avgX}" y2="${h - pad.b}" class="mc-avg-line"></line>
    <text x="${+avgX + 4}" y="${pad.t + 12}" class="mc-avg-label">avg ${avgLabel}</text>
  ` : '';

  const points = counts.map((v, i) => `
    <circle class="hist-line-point" cx="${xAt(i)}" cy="${yAt(v)}" r="3.2"></circle>
  `).join('');
  const values = counts.map((v, i) => `
    <text class="hist-line-value" x="${xAt(i)}" y="${Math.max(10, yAt(v) - 8)}">${v || ''}</text>
  `).join('');
  // X-axis labels inside the SVG so they always align with data points
  const xLabels = labels.map((lab, i) => `
    <text class="hist-line-xlabel" x="${xAt(i)}" y="${h - pad.b + 14}">${lab}</text>
  `).join('');
  const yTickFracs = [0, 0.25, 0.5, 0.75, 1];
  const yAxis = yTickFracs.map(fr => {
    const val = yMax * fr;
    const y = yAt(val);
    return `
      <line x1="${pad.l - 4}" y1="${y}" x2="${pad.l}" y2="${y}" class="hist-axis-tick"></line>
      <text x="${pad.l - 8}" y="${y + 4}" class="hist-axis-label">${Math.round(val)}</text>
    `;
  }).join('');
  const grid = [0.25, 0.5, 0.75].map(fr => {
    const y = yAt(yMax * fr);
    return `<line x1="${pad.l}" y1="${y}" x2="${w - pad.r}" y2="${y}" class="hist-line-grid"></line>`;
  }).join('');

  const mcBtn = (f, label) => `<button class="mc-filter-btn${_manaCurveFilter === f ? ' active' : ''}" onclick="setManaCurveFilter('${f}')">${label}</button>`;
  const filterRow = `
    <div class="mc-filter-row">
      ${mcBtn('all','All')}
      <span class="mc-filter-sep">│</span>
      ${mcBtn('creature','Creatures')}${mcBtn('instant','Instants')}${mcBtn('sorcery','Sorceries')}${mcBtn('enchantment','Enchantments')}${mcBtn('artifact','Artifacts')}${mcBtn('planeswalker','Planeswalkers')}
      <span class="mc-filter-sep">│</span>
      ${mcBtn('Ramp','Ramp')}${mcBtn('Removal','Removal')}${mcBtn('Board Wipe','Board Wipes')}${mcBtn('Counterspell','Counterspells')}
    </div>`;

  el.innerHTML = `
    <div class="hist-line-wrap" style="--curve-color:${fitColor}">
      ${filterRow}
      <div class="hist-line-meta">
        ${!isFiltered ? `<span class="hist-fit-label" title="${String(summary || '').replace(/"/g, '&quot;')}">Fit</span>
        <span class="hist-fit-value" title="${String(summary || '').replace(/"/g, '&quot;')}">${fitPct}%</span>` : ''}
        <span class="mc-avg-stat">avg MV <strong>${avgLabel}</strong></span>
      </div>
      <svg class="hist-line-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="Mana curve">
        <defs>
          <clipPath id="${plotClipId}">
            <rect x="${pad.l}" y="${pad.t}" width="${drawW}" height="${drawH}"></rect>
          </clipPath>
          <linearGradient id="mcStrokeGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" class="mc-grad-stop1"></stop>
            <stop offset="1" class="mc-grad-stop2"></stop>
          </linearGradient>
          <linearGradient id="mcFillGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="mc-grad-stop1" stop-opacity="0.26"></stop>
            <stop offset="1" class="mc-grad-stop2" stop-opacity="0"></stop>
          </linearGradient>
        </defs>
        <line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${h - pad.b}" class="hist-axis-line"></line>
        ${yAxis}
        ${grid}
        <g clip-path="url(#${plotClipId})">
          ${totalQty > 0 ? `<path class="hist-line-area" d="${actualPath} L ${xAt(labels.length - 1).toFixed(2)} ${yAt(0).toFixed(2)} L ${xAt(0).toFixed(2)} ${yAt(0).toFixed(2)} Z"></path>` : ''}
          ${idealPath ? `<path class="hist-line-ideal" d="${idealPath}"></path>` : ''}
          <path class="hist-line-main" d="${actualPath}"></path>
          ${points}
        </g>
        ${avgLineEl}
        ${values}
        ${xLabels}
      </svg>
    </div>
  `;
}

function _parseManaSymbols(manaCost) {
  const counts = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const symbols = String(manaCost || '').match(/\{[^}]+\}/g) || [];
  symbols.forEach(sym => {
    const raw = sym.replace(/[{}]/g, '').toUpperCase();
    if (counts[raw] != null) counts[raw] += 1;
    else if (raw.includes('/')) {
      const parts = raw.split('/');
      parts.forEach(p => { if (counts[p] != null) counts[p] += 0.5; });
    }
  });
  return counts;
}

function _activeDeckColors(deck) {
  const fromCommander = sortColorsWUBRG(deck?.commanderColorIdentity || []);
  if (fromCommander.length) return fromCommander;
  const set = new Set();
  (deck?.cards || []).forEach(c => (c.colorIdentity || c.colors || []).forEach(col => set.add(col)));
  return sortColorsWUBRG([...set]);
}

let _manaCostChartInst = null;
let _manaGenChartInst = null;

function _renderManaPie(containerId, chartRefName, counts, emptyText, breakdown) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const order = ['W', 'U', 'B', 'R', 'G', 'C'];
  const names = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
  const pieColors = {
    W: '#e8e0b0',
    U: '#2589d0',
    B: '#2b1f1a',
    R: '#d23030',
    G: '#1a9e50',
    C: '#999999',
  };
  const present = order.filter(c => +(counts[c] || 0) > 0);
  const values = present.map(c => +(counts[c] || 0));
  const total = values.reduce((s, v) => s + v, 0);
  if (total <= 0) {
    el.innerHTML = `<div class="mana-pie-empty">${emptyText}</div>`;
    if (chartRefName === 'cost' && _manaCostChartInst) { _manaCostChartInst.destroy(); _manaCostChartInst = null; }
    if (chartRefName === 'gen' && _manaGenChartInst) { _manaGenChartInst.destroy(); _manaGenChartInst = null; }
    return;
  }

  const canvasId = `${containerId}Canvas`;
  const legendHtml = present.map((c, i) => {
    const n = values[i];
    const pct = (n / total) * 100;
    return `
      <div class="mana-pie-legend-row" data-pie-col="${c}">
        <img src="https://svgs.scryfall.io/card-symbols/${c}.svg" class="mana-pie-legend-symbol" alt="${c}" title="${names[c]}">
        <span class="mana-pie-legend-label">${names[c]}</span>
        <span class="mana-pie-legend-stat mana-pie-stat-hover">${n.toFixed(1).replace('.0','')} · ${pct.toFixed(0)}%</span>
      </div>`;
  }).join('');

  el.innerHTML = `
    <div class="mana-pie-layout">
      <div class="mana-pie-chart-wrap">
        <div class="mana-pie-chart-cell"><canvas id="${canvasId}"></canvas></div>
      </div>
      <div class="mana-pie-legend">${legendHtml}</div>
    </div>
  `;

  const existing = chartRefName === 'cost' ? _manaCostChartInst : _manaGenChartInst;
  if (existing) existing.destroy();
  const ctx = document.getElementById(canvasId)?.getContext('2d');
  if (!ctx) return;
  const inst = new Chart(ctx, {
    type: 'pie',
    data: {
      labels: present.map(c => names[c]),
      datasets: [{
        data: values,
        // Same lit-from-above sheen as the role-tag badges: a white highlight at
        // the top fading out by mid-height, with a slight darken at the bottom.
        // Canvas can't layer gradients, so the badge's overlay stops are blended
        // into the hue numerically.
        backgroundColor: (context) => {
          const hex = pieColors[present[context.dataIndex]] || '#888888';
          const area = context.chart && context.chart.chartArea;
          if (!area) return hex;
          const g = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
          g.addColorStop(0, _badgeStop(hex, 255, 0.34));
          g.addColorStop(0.55, _badgeStop(hex, 255, 0.06));
          g.addColorStop(1, _badgeStop(hex, 0, 0.12));
          return g;
        },
        borderWidth: 0,
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const v = Number(ctx.parsed || 0);
              const pct = total > 0 ? (v / total) * 100 : 0;
              return ` ${ctx.label}: ${v.toFixed(1).replace('.0','')} (${pct.toFixed(1)}%)`;
            },
          },
        },
      },
    },
  });
  if (chartRefName === 'cost') _manaCostChartInst = inst;
  else _manaGenChartInst = inst;

  if (breakdown) {
    el.querySelectorAll('.mana-pie-legend-row[data-pie-col]').forEach((row) => {
      const col = row.dataset.pieCol;
      const entries = breakdown[col];
      if (!entries || !entries.length) return;
      const statEl = row.querySelector('.mana-pie-stat-hover');
      if (!statEl) return;
      statEl.style.cursor = 'help';
      statEl.style.borderBottom = '1px dashed var(--text3,#888)';
      statEl.addEventListener('mouseenter', () =>
        _showManaGenTooltip(statEl, names[col], entries, counts[col] || 0),
      );
      statEl.addEventListener('mouseleave', _hideManaGenTooltip);
    });
  }
}

function renderManaCostProfile(deck) {
  const demand = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  (deck.cards || []).forEach(c => {
    if ((c.type || '').toLowerCase().includes('land')) return;
    const parsed = _parseManaSymbols(c.mana || '');
    const qty = c.qty || 1;
    Object.keys(demand).forEach(col => { demand[col] += (parsed[col] || 0) * qty; });
  });
  _renderManaPie('manaCostProfile', 'cost', demand, 'No colored mana symbols in current deck.');
}

const _BASIC_LAND_TYPE_COLORS = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };

/**
 * Colors a land taps for because of the basic land types printed on it.
 * Duals, shocks, triomes, snow duals and Dryad Arbor spell their production out only in
 * reminder text (or not at all) — the type line is the reliable statement of it.
 */
function _basicLandTypeColors(typeLine) {
  const out = new Set();
  String(typeLine || '').split('//').forEach(seg => {
    if (!/\bland\b/i.test(seg)) return;
    const sub = seg.includes('—') ? seg.split('—')[1] : '';
    Object.keys(_BASIC_LAND_TYPE_COLORS).forEach(t => {
      if (new RegExp(`\\b${t}\\b`, 'i').test(sub)) out.add(_BASIC_LAND_TYPE_COLORS[t]);
    });
  });
  return out;
}

/**
 * Colors a fetch land reaches. Only counts searches that put the land onto the battlefield
 * for YOU — "reveal it, put it into your hand" (Ash Barrens' landcycling) and an opponent's
 * forced search (Demolition Field's first clause) are not mana the deck can tap.
 */
function _fetchedLandColors(txt) {
  const colors = new Set();
  let anyBasic = false;
  (txt.match(/search your library[^.;]*/g) || []).forEach(clause => {
    if (!clause.includes('onto the battlefield')) return;
    let named = false;
    Object.keys(_BASIC_LAND_TYPE_COLORS).forEach(t => {
      if (new RegExp(`\\b${t}\\b`).test(clause)) { colors.add(_BASIC_LAND_TYPE_COLORS[t]); named = true; }
    });
    if (!named && /\bbasic land\b/.test(clause)) anyBasic = true;
  });
  return { colors, anyBasic };
}

/**
 * Which mana an "add …" clause makes. Scoped to the clause so activation costs
 * ({1}{U}, {T}: …) are never read as production, and de-duplicated per color: a filter
 * land reading "Add {U}{U}, {U}{R}, or {R}{R}" is one blue source and one red source.
 */
function _addedManaColors(txt) {
  const colors = new Set();
  let colorless = false;
  let anyColor = false;
  (txt.match(/\badds?\b[^.;\n]*/g) || []).forEach(clause => {
    let sym = false;
    (clause.match(/\{[wubrgc](?:\/[wubrgc])?\}/g) || []).forEach(s => {
      sym = true;
      s.replace(/[{}]/g, '').split('/').forEach(p => {
        if (p === 'c') colorless = true;
        else if (p) colors.add(p.toUpperCase());
      });
    });
    // "any color", "any one color", "any type that a land you control could produce",
    // "the chosen color", "two mana of different colors" — all colorful, none of them symbols.
    if (/any colou?rs?|any one colou?r|any type|combination of colou?rs|chosen colou?r|that colou?r|different colou?rs|circled colou?rs/.test(clause)) anyColor = true;
    else if (!sym && /\bmana\b/.test(clause) && /\bcolou?rs?\b|\btype\b/.test(clause)) anyColor = true;
  });
  return { colors, colorless, anyColor };
}

/**
 * Colors this card can produce. sourceMode=true answers "is this a source of color X?" —
 * one per copy, never more, which is what the generation pie and the hypergeometric
 * color-screw math both count. sourceMode=false spreads an any-color producer across its
 * colors so the card totals 1.
 */
function _estimateManaSources(card, allowedColors = null, sourceMode = false) {
  const sources = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const allowed = Array.isArray(allowedColors) && allowedColors.length
    ? new Set(allowedColors)
    : null;
  const isLand = String(card.type || '').toLowerCase().includes('land');
  // Reminder text is stripped: the Treasure reminder ("{T}, Sacrifice this token: Add one
  // mana of any color") would otherwise make every Treasure maker a five-color source, and
  // a token you have to build first is not a color source the deck taps.
  const txt = String(card.oracleText || '').toLowerCase().replace(/\([^)]*\)/g, ' ');
  const colors = new Set();
  let colorless = false;
  let anyColor = false;
  if (isLand) {
    _basicLandTypeColors(card.type).forEach(c => colors.add(c));
    if (card.name === 'Wastes') colorless = true;
    const fetched = _fetchedLandColors(txt);
    fetched.colors.forEach(c => colors.add(c));
    // A land that fetches any basic finds the color you are missing.
    if (fetched.anyBasic) anyColor = true;
  }
  const added = _addedManaColors(txt);
  added.colors.forEach(c => colors.add(c));
  if (added.colorless) colorless = true;
  if (added.anyColor) anyColor = true;
  colors.forEach(c => { if (!allowed || allowed.has(c)) sources[c] = 1; });
  if (anyColor) {
    const spread = allowed ? [...allowed] : ['W', 'U', 'B', 'R', 'G'];
    const perColor = spread.length ? (sourceMode ? 1 : 1 / spread.length) : 0;
    spread.forEach(c => { if (sources[c] != null) sources[c] = Math.max(sources[c], perColor); });
  }
  if (colorless) sources.C = 1;
  return sources;
}

function renderManaGenerationProfile(deck) {
  const activeColors = _activeDeckColors(deck);
  const generation = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const breakdown = { W: [], U: [], B: [], R: [], G: [], C: [] };
  (deck.cards || []).forEach((c) => {
    const src = _estimateManaSources(c, activeColors, true);
    const qty = c.qty || 1;
    Object.keys(generation).forEach((col) => {
      const perCopy = src[col] || 0;
      const total = perCopy * qty;
      if (total > 0) {
        generation[col] += total;
        breakdown[col].push({ name: c.name, qty, perCopy, total });
      }
    });
  });
  // Decks store each basic as its own 1-qty entry, so the hover breakdown listed
  // "Forest" a dozen times. Merge same-named entries into a single counted row.
  Object.keys(breakdown).forEach((col) => {
    const merged = new Map();
    for (const e of breakdown[col]) {
      const prev = merged.get(e.name);
      if (prev) { prev.qty += e.qty; prev.total += e.total; }
      else merged.set(e.name, { ...e });
    }
    breakdown[col] = [...merged.values()].sort((a, b) => b.total - a.total);
  });
  _renderManaPie(
    'manaGenerationProfile',
    'gen',
    generation,
    'No colored mana generation detected.',
    breakdown,
  );
}

// ── Draw Probability Chart ────────────────────────────────────────────────────

let _probHandSize    = 7;
/** Keys the user turned off; everything else is shown. New types/tags default on without fighting the old "active set" merge logic. */
let _probInactiveKeys = new Set();
let _probLastDeckId  = null;
let _probChartInst   = null;
let _probFilterDelegationBound = false;

const _PROB_TYPE_COLORS = {
  'Land':         '#3db85a',
  'Creature':     '#4a8fd4',
  'Instant':      '#3db8a0',
  'Sorcery':      '#d45a4a',
  'Enchantment':  '#8a6cd4',
  'Artifact':     '#888278',
  'Planeswalker': '#c8a84a',
  'Other':        '#504e48',
};
const _PROB_TYPE_ORDER = Object.keys(_PROB_TYPE_COLORS);
const _PROB_BUILTIN_LC = new Set(_PROB_TYPE_ORDER.map(t => t.toLowerCase()));

function _logFact(n) {
  let r = 0;
  for (let i = 2; i <= n; i++) r += Math.log(i);
  return r;
}
function _logComb(n, k) {
  if (k < 0 || k > n) return -Infinity;
  if (k === 0 || k === n) return 0;
  k = Math.min(k, n - k);
  return _logFact(n) - _logFact(k) - _logFact(n - k);
}
function _hyper(N, K, n, k) {
  if (k < 0 || k > Math.min(K, n) || (n - k) > (N - K) || (n - k) < 0) return 0;
  return Math.exp(_logComb(K, k) + _logComb(N - K, n - k) - _logComb(N, n));
}
function _probAtLeast(N, K, n, minK) {
  let sum = 0;
  for (let k = 0; k < minK; k++) sum += _hyper(N, K, n, k);
  return Math.max(0, 1 - sum);
}

function _probCardType(typeLine) {
  if (/\bLand\b/.test(typeLine))         return 'Land';
  if (/\bCreature\b/.test(typeLine))     return 'Creature';
  if (/\bPlaneswalker\b/.test(typeLine)) return 'Planeswalker';
  if (/\bInstant\b/.test(typeLine))      return 'Instant';
  if (/\bSorcery\b/.test(typeLine))      return 'Sorcery';
  if (/\bEnchantment\b/.test(typeLine))  return 'Enchantment';
  if (/\bArtifact\b/.test(typeLine))     return 'Artifact';
  return 'Other';
}

/** Union of saved tags and role/Scryfall tags so shared decks (no tag sync) and pre-hydration cards still get full tag chips. */
function _probTagsOnCard(card, deck) {
  const deckRef = deck || (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  const out = new Set();
  (card.customTags || []).forEach(raw => {
    const t = String(raw || '').trim();
    if (t) out.add(t);
  });
  const fromOracle = _roleTagsForCard(card);
  fromOracle.forEach(t => {
    if (t) out.add(t);
  });
  // Server-synced role tags (collection rows carry role_tags_json) as a fallback when the
  // client-side oracle-tag cache hasn't loaded this card — common for collection-wide scans
  // like the Suggested Adds owned pool, where cache misses made every card look roleless.
  if (Array.isArray(card.roleTags) && !fromOracle.some(t => t !== 'Land' && t !== 'Commander')) {
    card.roleTags.forEach(t => { if (t) out.add(String(t)); });
  }
  const list = (typeof demoteRampTutorLabels === 'function')
    ? demoteRampTutorLabels([...out])
    : [...out];
  return list.filter(t => !_isDeckTagDisabled(deckRef, t));
}

function _ensureProbChartFilterDelegation() {
  const el = document.getElementById('probChartFilters');
  if (!el || _probFilterDelegationBound) return;
  el.addEventListener('click', e => {
    const btn = e.target.closest('.prob-type-chip');
    if (!btn || !el.contains(btn)) return;
    e.preventDefault();
    const key = btn.dataset.probKey;
    if (key) toggleProbType(key);
  });
  _probFilterDelegationBound = true;
}

function _appendProbChip(container, key, label, count, col) {
  const active = !_probInactiveKeys.has(key);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'prob-type-chip' + (active ? ' is-active' : '');
  btn.dataset.probKey = key;
  // The series colour lives in a dot rather than recolouring the whole control —
  // a dozen differently-tinted pills was the bulk of the colour noise here.
  const dot = document.createElement('span');
  dot.className = 'prob-chip-dot';
  dot.style.background = col;
  btn.append(dot);
  btn.append(document.createTextNode(`${label} `));
  const countSpan = document.createElement('span');
  countSpan.className = 'prob-chip-count';
  countSpan.textContent = String(count);
  btn.append(countSpan);
  container.appendChild(btn);
}

// Matches the Commander Gameplan cast-turn stepper: non-editable value, − / +.
function _probHandSizeStep(delta) {
  const el = document.getElementById('probHandSize');
  const cur = el ? (parseInt(el.textContent, 10) || 7) : _probHandSize;
  const next = Math.max(1, Math.min(20, cur + delta));
  if (next === cur) return;
  if (el) el.textContent = String(next);
  onProbHandSizeChange(next);
}

function onProbHandSizeChange(val) {
  _probHandSize = Math.max(1, Math.min(20, parseInt(val) || 7));
  const el = document.getElementById('probHandSize');
  if (el && el.tagName !== 'INPUT') el.textContent = String(_probHandSize);
  const deck = getActiveDeck();
  if (deck) renderProbabilityChart(deck);
}

function toggleProbType(type) {
  if (_probInactiveKeys.has(type)) _probInactiveKeys.delete(type);
  else _probInactiveKeys.add(type);
  const deck = getActiveDeck();
  if (deck) renderProbabilityChart(deck);
}

function renderProbabilityChart(deck) {
  const filterEl = document.getElementById('probChartFilters');
  const canvas   = document.getElementById('probChart');
  if (!filterEl || !canvas) return;

  const cards = deck.cards || [];
  const N = cards.reduce((s, c) => s + (c.qty || 1), 0);
  if (N === 0) {
    filterEl.replaceChildren();
    if (_probChartInst) {
      _probChartInst.destroy();
      _probChartInst = null;
    }
    return;
  }

  _ensureProbChartFilterDelegation();

  // Group by card type
  const typeGroups = {};
  cards.forEach(c => {
    const t = _probCardType(c.type || '');
    typeGroups[t] = (typeGroups[t] || 0) + (c.qty || 1);
  });

  // Group by deck tag — each tag is its own category (hypergeometric “marked” subset).
  // Use customTags ∪ role/Scryfall tags so shared decks and cards before tag sync still match the deck list.
  // Skip names that match card-type buckets (Land, Creature, …); those use type-line counts only.
  const tagGroups = {};
  cards.forEach(c => {
    const qty = c.qty || 1;
    _probTagsOnCard(c).forEach(tag => {
      if (_PROB_BUILTIN_LC.has(tag.toLowerCase())) return;
      tagGroups[tag] = (tagGroups[tag] || 0) + qty;
    });
  });

  // Assign a stable color to each tag by cycling through a palette
  const TAG_PALETTE = ['#e88c3a','#e84a8c','#3ae8c8','#e8d43a','#a03ae8','#3ae84a','#e83a3a','#3a8ce8'];
  const tagKeys = Object.keys(tagGroups).sort();
  const tagColors = {};
  tagKeys.forEach((tag, i) => { tagColors[tag] = TAG_PALETTE[i % TAG_PALETTE.length]; });

  // All category keys prefixed so type keys and tag keys can't collide
  const allGroups = {};
  Object.entries(typeGroups).forEach(([t, n]) => { allGroups['type:' + t] = { label: t, count: n, color: _PROB_TYPE_COLORS[t] || '#888', isTag: false }; });
  tagKeys.forEach(tag => {
    allGroups['tag:' + tag] = {
      label: tag,
      count: tagGroups[tag],
      color: tagColors[tag],
      isTag: true,
    };
  });

  if (_probLastDeckId !== deck.id) {
    _probInactiveKeys = new Set();
    _probLastDeckId = deck.id;
  }
  [..._probInactiveKeys].forEach(k => { if (!allGroups[k]) _probInactiveKeys.delete(k); });

  // Filter chips — types first, then tags separated by a divider
  filterEl.replaceChildren();
  _PROB_TYPE_ORDER.forEach(t => {
    if (!typeGroups[t]) return;
    _appendProbChip(filterEl, `type:${t}`, t, typeGroups[t], _PROB_TYPE_COLORS[t] || '#888');
  });
  if (tagKeys.length) {
    const div = document.createElement('span');
    div.className = 'prob-chip-divider';
    div.setAttribute('aria-hidden', 'true');
    filterEl.appendChild(div);
    tagKeys.forEach(tag => {
      _appendProbChip(filterEl, `tag:${tag}`, tag, tagGroups[tag], tagColors[tag]);
    });
  }

  void filterEl.offsetHeight;

  // Build datasets
  const MAX_K = Math.min(6, _probHandSize);
  const xLabels = Array.from({length: MAX_K}, (_, i) => `≥${i + 1}`);

  const datasets = Object.entries(allGroups)
    .filter(([key]) => !_probInactiveKeys.has(key))
    .sort((a, b) => (a[1].isTag ? 1 : 0) - (b[1].isTag ? 1 : 0)) // types first
    .map(([, { label, count: K, color: col }]) => {
      const data = Array.from({length: MAX_K}, (_, i) =>
        +(_probAtLeast(N, K, _probHandSize, i + 1) * 100).toFixed(1)
      );
      return {
        label,
        data,
        borderColor: col,
        backgroundColor: col + '26',
        fill: true,
        tension: 0.4,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: col,
        pointBorderColor: 'rgba(255,255,255,0.85)',
        pointBorderWidth: 1,
        borderWidth: 2.5,
      };
    });

  if (_probChartInst) { _probChartInst.destroy(); _probChartInst = null; }

  const isDark = document.documentElement.dataset.theme !== 'light';
  const gridCol  = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
  const tickCol  = isDark ? '#504e48' : '#9a9288';

  const filtersRow = filterEl.closest('.prob-chart-filters-row');
  void filterEl.offsetHeight;
  if (filtersRow) void filtersRow.offsetHeight;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    _probChartInst = new Chart(ctx, {
      type: 'line',
      data: { labels: xLabels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: isDark ? '#12141e' : '#ebe7e0',
            titleColor: isDark ? '#d8d4ca' : '#1e1c18',
            bodyColor:  isDark ? '#888278' : '#5a5448',
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%`,
            },
          },
        },
        scales: {
          y: {
            min: 0, max: 100,
            ticks: { callback: v => v + '%', color: tickCol, font: { size: 13 }, stepSize: 25 },
            grid: { color: gridCol },
          },
          x: {
            ticks: { color: tickCol, font: { size: 13 } },
            grid: { color: gridCol },
          },
        },
      },
    });
  }

  requestAnimationFrame(() => {
    void filterEl.offsetHeight;
    _probChartInst?.resize();
    requestAnimationFrame(() => _probChartInst?.resize());
  });
}

// ── Hypergeometric helpers (land probability charts) ─────────────────────────

function _comb(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
}

function _hypergeoProb(N, K, n, k) {
  if (k < 0 || k > Math.min(K, n) || n - k > N - K) return 0;
  return _comb(K, k) * _comb(N - K, n - k) / _comb(N, n);
}

function _hypergeoAtLeast(N, K, n, minK) {
  let p = 0;
  const cap = Math.min(n, K);
  for (let k = Math.max(0, minK); k <= cap; k++) p += _hypergeoProb(N, K, n, k);
  return Math.min(1, Math.max(0, p));
}

// ── Opening hand land distribution ───────────────────────────────────────────

let _openingHandChartInst = null;

/** Verdict rgb triplet ("r,g,b") on the glass scale: 1 = azure (good) → 0 = orchid (bad). */
function _lgxVerdictRgb(t) {
  const cs = getComputedStyle(document.documentElement);
  const good = (cs.getPropertyValue('--lgx-good') || '86,196,255').trim().split(',').map(Number);
  const bad = (cs.getPropertyValue('--lgx-bad') || '205,94,245').trim().split(',').map(Number);
  const k = Math.max(0, Math.min(1, Number(t) || 0));
  return bad.map((v, i) => Math.round(v + (good[i] - v) * k)).join(',');
}

/** Blend a flat overlay (255 = white, 0 = black) at alpha `a` over #rrggbb. */
function _badgeStop(hex, over, a) {
  const h = String(hex || '').replace('#', '');
  const n = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
  const num = parseInt(n, 16);
  if (!Number.isFinite(num)) return '#888888';
  const ch = sh => Math.round((((num >> sh) & 255) * (1 - a)) + (over * a));
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** #rrggbb -> rgba() at the given alpha, for canvas gradient stops. */
function _hexA(hex, a) {
  const h = String(hex || '').replace('#', '');
  const n = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
  const num = parseInt(n, 16);
  if (!Number.isFinite(num)) return `rgba(136,136,136,${a})`;
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${a})`;
}

function _lgxVerdictColor(t) {
  return `rgb(${_lgxVerdictRgb(t)})`;
}

/** Verdict-colored glassy bar fill (vertical alpha fade in the verdict hue). */
function _lgxVerdictBarGradient(context, t) {
  const col = _lgxVerdictRgb(t);
  const { ctx, chartArea } = context.chart;
  if (!chartArea) return `rgba(${col},0.7)`;
  const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  g.addColorStop(0, `rgba(${col},0.92)`);
  g.addColorStop(1, `rgba(${col},0.35)`);
  return g;
}

const _GLASS_TICK = '#8a90a4';
const _GLASS_TICK_DIM = '#6d7488';
const _GLASS_GRID = 'rgba(255,255,255,0.05)';

function renderOpeningHandChart(deck) {
  const el = document.getElementById('openingHandChart');
  if (!el) return;
  if (_openingHandChartInst) { _openingHandChartInst.destroy(); _openingHandChartInst = null; }

  const cards = (deck?.cards || []).filter(c => !c.sideboard && !c.maybeboard);
  const N = cards.reduce((s, c) => s + (c.qty || 1), 0);
  const K = cards.filter(c => _isLandDeckCard(c)).reduce((s, c) => s + (c.qty || 1), 0);
  const empty = N < 7 || K === 0;

  const buckets = [0,1,2,3,4,5,6,7];
  const data = buckets.map(k => empty ? 0 : Math.round(_hypergeoProb(N, K, 7, k) * 1000) / 10);
  const avg = empty ? '' : (K / N * 7).toFixed(1);

  _openingHandChartInst = new Chart(el.getContext('2d'), {
    type: 'bar',
    data: {
      labels: buckets.map(String),
      datasets: [{
        data,
        // Verdict scale by bucket: 3 lands ideal (azure), extremes poor (orchid)
        backgroundColor: ctx => {
          const k = ctx.dataIndex;
          const t = k === 3 ? 1 : (k === 2 || k === 4) ? 0.65 : (k === 1 || k === 5) ? 0.3 : 0;
          return _lgxVerdictBarGradient(ctx, t);
        },
        borderColor: 'rgba(255,255,255,0.30)',
        borderWidth: 1, borderRadius: 6,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ctx.parsed.y.toFixed(1) + '%' } },
        title: {
          display: !empty,
          text: `Avg ${avg} lands  ·  ${K} lands / ${N} cards`,
          color: _GLASS_TICK, font: { size: 12 }, padding: { bottom: 4 },
        },
      },
      scales: {
        y: { beginAtZero: true, ticks: { color: _GLASS_TICK_DIM, callback: v => v + '%', font: { size: 13 } }, grid: { color: _GLASS_GRID } },
        x: { title: { display: true, text: 'Lands in opening hand', color: _GLASS_TICK_DIM, font: { size: 12 } }, ticks: { color: _GLASS_TICK, font: { size: 13 } }, grid: { display: false } },
      },
    },
  });
}

// ── Land drop coverage by turn ────────────────────────────────────────────────

let _landCoverageChartInst = null;

function renderLandCoverageChart(deck) {
  const el = document.getElementById('landCoverageChart');
  if (!el) return;
  if (_landCoverageChartInst) { _landCoverageChartInst.destroy(); _landCoverageChartInst = null; }

  const cards = (deck?.cards || []).filter(c => !c.sideboard && !c.maybeboard);
  const N = cards.reduce((s, c) => s + (c.qty || 1), 0);
  const K = cards.filter(c => _isLandDeckCard(c)).reduce((s, c) => s + (c.qty || 1), 0);
  const empty = N < 7 || K === 0;

  // Turn t: opening hand (7) + (t-1) draws = 6+t cards seen; need ≥ t lands
  const turns = [1,2,3,4,5,6,7,8];
  const data = turns.map(t => empty ? 0 : Math.round(_hypergeoAtLeast(N, K, 6 + t, t) * 1000) / 10);

  _landCoverageChartInst = new Chart(el.getContext('2d'), {
    type: 'bar',
    data: {
      labels: turns.map(t => `T${t}`),
      datasets: [{
        data,
        // Verdict scale by coverage: ≥100% azure, ≤40% orchid
        backgroundColor: ctx => _lgxVerdictBarGradient(ctx, ((ctx.parsed?.y ?? 0) - 40) / 60),
        borderColor: 'rgba(255,255,255,0.30)',
        borderWidth: 1, borderRadius: 6,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => ctx.parsed.y.toFixed(1) + '% to make land drop' } },
      },
      scales: {
        y: { min: 0, max: 100, ticks: { color: _GLASS_TICK_DIM, callback: v => v + '%', font: { size: 13 } }, grid: { color: _GLASS_GRID } },
        x: { title: { display: true, text: 'Turn', color: _GLASS_TICK_DIM, font: { size: 12 } }, ticks: { color: _GLASS_TICK, font: { size: 13 } }, grid: { display: false } },
      },
    },
  });
}

// ── Card Draw Acceleration ────────────────────────────────────────────────────

function _drawWordToNum(word) {
  const map = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  return map[String(word).toLowerCase()] || parseInt(word) || 1;
}

function _parseCardDrawInfo(card) {
  const textParts = [String(card.oracleText || '')];
  const faces = Array.isArray(card.cardFaces) ? card.cardFaces : (Array.isArray(card.card_faces) ? card.card_faces : []);
  faces.forEach(f => { if (f?.oracle_text) textParts.push(String(f.oracle_text)); else if (f?.oracleText) textParts.push(String(f.oracleText)); });
  const txt = textParts.join('\n').toLowerCase();
  const typeLine = String(card.type || card.typeLine || card.type_line || '').toLowerCase();

  if (typeLine.includes('land')) return null;

  const isImpulse = txt.includes('exile the top') &&
    (txt.includes('you may play') || txt.includes('you may cast')) &&
    !txt.includes('draw a card') && !txt.includes('draw two') && !txt.includes('draw three');

  const drawMatch = txt.match(/draw (a|an|one|two|three|four|five|six|seven|\d+) cards?/);
  const hasDraw = !!drawMatch || txt.includes('draw cards');

  if (!isImpulse && !hasDraw) return null;

  let drawAmount;
  if (isImpulse) {
    const m = txt.match(/exile the top (\w+) cards?/);
    drawAmount = m ? _drawWordToNum(m[1]) : 1;
  } else if (drawMatch) {
    drawAmount = _drawWordToNum(drawMatch[1]);
  } else {
    drawAmount = 2; // "draw cards" without specified count
  }

  if (!drawAmount || drawAmount <= 0) return null;

  const isPermanent = /creature|enchantment|artifact|planeswalker/.test(typeLine);
  const isOngoing = isPermanent && /(at the beginning of your upkeep|at the beginning of each upkeep|whenever you (cast|attack|deal|gain)|whenever an opponent|whenever a (player|creature|opponent)|whenever another)/.test(txt);

  return {
    name: card.name,
    cmc: card.cmc || 0,
    turn: Math.max(1, Math.ceil(card.cmc || 1)),
    drawAmount,
    isImpulse,
    isOngoing,
    qty: card.qty || 1,
  };
}

let _cardDrawAccelChartInst = null;
let _drawChartMode = localStorage.getItem('mtg_draw_chart_mode') || 'area';
let _drawInactiveCards = new Set();
let _drawAccelLastDeckId = null;
let _drawAccelFilterBound = false;

function setDrawChartMode(mode) {
  _drawChartMode = mode;
  localStorage.setItem('mtg_draw_chart_mode', mode);
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (deck) renderCardDrawAccelChart(deck);
}

function _ensureDrawAccelFilterDelegation() {
  const el = document.getElementById('drawAccelFilters');
  if (!el || _drawAccelFilterBound) return;
  el.addEventListener('click', e => {
    const chip = e.target.closest('.draw-accel-chip');
    if (!chip || !el.contains(chip)) return;
    e.preventDefault();
    const name = chip.dataset.cardName;
    if (!name) return;
    if (_drawInactiveCards.has(name)) _drawInactiveCards.delete(name);
    else _drawInactiveCards.add(name);
    const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    if (deck) renderCardDrawAccelChart(deck);
  });
  _drawAccelFilterBound = true;
}

function _renderDrawAccelChips(filterEl, drawMap) {
  filterEl.replaceChildren();
  const TYPE_COL = {
    impulse: 'rgba(220,140,55,1)',
    ongoing: 'rgba(60,160,90,1)',
    spell:   'rgba(90,140,210,1)',
  };
  for (const [name, info] of [...drawMap].sort((a, b) => a[1].turn - b[1].turn || a[0].localeCompare(b[0]))) {
    const active = !_drawInactiveCards.has(name);
    const col = TYPE_COL[info.isImpulse ? 'impulse' : info.isOngoing ? 'ongoing' : 'spell'];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prob-type-chip draw-accel-chip' + (active ? ' is-active' : '');
    btn.dataset.cardName = name;
    if (active) {
      btn.style.borderColor = col;
      btn.style.background = col.replace('1)', '0.13)');
      btn.style.color = col;
    }
    const tag = info.isImpulse ? 'imp' : info.isOngoing ? 'eng' : '';
    btn.textContent = name + (tag ? ` · ${tag}` : '');
    filterEl.appendChild(btn);
  }
}

function renderCardDrawAccelChart(deck) {
  const el = document.getElementById('cardDrawAccelChart');
  const panel = document.querySelector('.deck-draw-accel-panel');
  const filterEl = document.getElementById('drawAccelFilters');
  if (!el) return;
  if (_cardDrawAccelChartInst) { _cardDrawAccelChartInst.destroy(); _cardDrawAccelChartInst = null; }

  document.querySelectorAll('.draw-mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === _drawChartMode);
  });

  _ensureDrawAccelFilterDelegation();

  const cards = (deck?.cards || []).filter(c => !c.sideboard && !c.maybeboard);
  const turns = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  const drawMap = new Map();
  for (const card of cards) {
    if (drawMap.has(card.name)) continue;
    const info = _parseCardDrawInfo(card);
    if (info) drawMap.set(card.name, info);
  }

  if (panel) panel.style.display = 'none';
  if (drawMap.size === 0) {
    if (filterEl) filterEl.replaceChildren();
    return;
  }

  // Reset filter state when switching decks
  if (_drawAccelLastDeckId !== deck.id) {
    _drawInactiveCards = new Set();
    _drawAccelLastDeckId = deck.id;
  }
  // Drop any stale inactive names that are no longer in the deck
  for (const name of _drawInactiveCards) { if (!drawMap.has(name)) _drawInactiveCards.delete(name); }

  if (filterEl) _renderDrawAccelChips(filterEl, drawMap);

  // Engines draw at upkeep — first trigger fires the turn AFTER casting.
  // One-shots/impulse/ETB draw immediately on cast turn, then stay flat.
  const cumDrawAt = (info, t) => {
    if (t < info.turn) return 0;
    if (info.isOngoing) return (t - info.turn) * info.drawAmount;
    return info.drawAmount;
  };

  // Semantic colors for area mode; distinct palette for lines mode.
  const TYPE_COLORS = {
    impulse: { border: 'rgba(220,140,55,1)',  bg: 'rgba(220,140,55,0.38)' },
    ongoing: { border: 'rgba(60,160,90,1)',   bg: 'rgba(60,160,90,0.38)'  },
    spell:   { border: 'rgba(90,140,210,1)',  bg: 'rgba(90,140,210,0.38)' },
  };
  const LINE_PALETTE = [
    '#5a8cd2','#3ca05a','#dc8c37','#b050b0','#c84646',
    '#50bebe','#c8b432','#8c64b4','#dc7864','#64b482','#dc5078','#7890c8',
  ];

  const typeKey = info => info.isImpulse ? 'impulse' : info.isOngoing ? 'ongoing' : 'spell';
  const sorted = [...drawMap]
    .filter(([name]) => !_drawInactiveCards.has(name))
    .sort((a, b) => a[1].turn - b[1].turn || a[0].localeCompare(b[0]));
  const isArea = _drawChartMode === 'area';

  const datasets = [];
  sorted.forEach(([name, info], idx) => {
    const data = turns.map(t => cumDrawAt(info, t));
    if (data.every(v => v === 0)) return;

    if (isArea) {
      const col = TYPE_COLORS[typeKey(info)];
      datasets.push({
        label: name, data,
        fill: true, tension: 0.05,
        pointRadius: 0, borderWidth: 1.5,
        borderColor: col.border, backgroundColor: col.bg,
      });
    } else {
      const color = LINE_PALETTE[idx % LINE_PALETTE.length];
      // Mark the first non-zero point (when the card is cast / first fires)
      const pointRadius = data.map((v, i) => v > 0 && (i === 0 || data[i - 1] === 0) ? 5 : 0);
      datasets.push({
        label: name, data,
        fill: false, tension: 0,
        pointRadius, pointHoverRadius: 6,
        borderWidth: info.isOngoing ? 2.5 : 1.8,
        borderDash: info.isImpulse ? [5, 3] : [],
        borderColor: color, backgroundColor: color, pointBackgroundColor: color,
      });
    }
  });

  if (!datasets.length) { if (panel) panel.style.display = 'none'; return; }

  const legendEl = document.querySelector('.draw-accel-legend');
  if (legendEl) legendEl.style.display = isArea ? '' : 'none';

  const tooltipCallbacks = {
    title: ctx => `By end of turn ${ctx[0].label.slice(1)}`,
    label: ctx => {
      const info = drawMap.get(ctx.dataset.label);
      if (!info || ctx.parsed.y === 0) return null;
      const tag = info.isImpulse ? ' (impulse)' : info.isOngoing ? ' (engine)' : '';
      return `${ctx.dataset.label}${tag}: ${ctx.parsed.y} card${ctx.parsed.y !== 1 ? 's' : ''}`;
    },
    footer: items => {
      const total = items.reduce((s, i) => s + (i.parsed.y || 0), 0);
      return total > 0 ? `Total drawn: ${total} card${total !== 1 ? 's' : ''}` : null;
    },
  };

  _cardDrawAccelChartInst = new Chart(el.getContext('2d'), {
    type: 'line',
    data: { labels: turns.map(t => `T${t}`), datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: !isArea,
          position: 'bottom',
          labels: { color: '#9a9488', font: { size: 11 }, boxWidth: 14, padding: 10, usePointStyle: true },
        },
        tooltip: {
          mode: 'index',
          filter: item => item.parsed.y > 0,
          callbacks: tooltipCallbacks,
        },
      },
      scales: {
        x: {
          stacked: isArea,
          ticks: { color: '#9a9488', font: { size: 13 } },
          grid: { display: false },
          title: { display: true, text: 'Game turn', color: '#6a6560', font: { size: 12 } },
        },
        y: {
          stacked: isArea,
          beginAtZero: true,
          ticks: { color: '#6a6560', font: { size: 13 }, precision: 0 },
          grid: { color: 'rgba(255,255,255,0.04)' },
          title: { display: true, text: 'Cumulative cards drawn', color: '#6a6560', font: { size: 12 } },
        },
      },
    },
  });
}

// ── Commander Gameplan Probability Calculator ─────────────────────────────────

let _cmdFreeMulligan = localStorage.getItem('mtg_cmd_free_mulligan') !== 'false';
const _cmdGpEdhrecCache = new Map();

// Custom gameplan requirements — persisted per deck.
// Each entry is a group: { id, parts: [{ type, value, label }] }
// Within a group = OR logic. Between groups = AND logic.
function _getCmdCustomReqs(deckId) {
  try {
    const raw = JSON.parse(localStorage.getItem(`mtg_cgp_reqs_${deckId}`) || '[]');
    // Migrate old flat format { type, value, label } → new group format { parts: [...] }
    return raw.map(r => r.parts ? r : { id: r.id, parts: [{ type: r.type, value: r.value, label: r.label }] });
  } catch { return []; }
}
function _setCmdCustomReqs(deckId, reqs) {
  localStorage.setItem(`mtg_cgp_reqs_${deckId}`, JSON.stringify(reqs));
}

/** Combine duplicate card names (e.g. multiple Plains printings) for counts and tooltips. */
function _mergeEntriesByCardName(entries, opts = {}) {
  const map = new Map();
  for (const e of entries || []) {
    const key = String(e.name || '').trim().toLowerCase();
    if (!key) continue;
    const qty = e.qty ?? 1;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...e, name: e.name, qty });
    } else {
      prev.qty = (prev.qty ?? 1) + qty;
      if (opts.sumContribution) prev.contribution = (prev.contribution || 0) + (e.contribution || 0);
    }
  }
  return [...map.values()];
}

// Union of all deck cards matching any part in a requirement group
function _customReqCards(deck, group) {
  const seen = new Map(); // name → card (dedup across OR parts and printings)
  (group.parts || []).forEach(part => {
    (deck.cards || []).forEach(c => {
      let matches = false;
      if (part.type === 'tag') matches = _probTagsOnCard(c).includes(part.value);
      if (part.type === 'card') matches = c.scryfallId === part.cardId || c.name === part.cardName;
      if (!matches) return;
      const key = String(c.name || '').trim().toLowerCase();
      if (!key) return;
      const prev = seen.get(key);
      if (prev) prev.qty = (prev.qty || 1) + (c.qty || 1);
      else seen.set(key, { name: c.name, cmc: c.cmc, qty: c.qty || 1 });
    });
  });
  const cards = [...seen.values()];
  let K = 0, cmcSum = 0;
  cards.forEach(c => { const q = c.qty || 1; K += q; cmcSum += (c.cmc || 0) * q; });
  const avgCMC = K > 0 ? cmcSum / K : 0;
  return { cards, K, avgCMC };
}
let _cmdCustomEditorOpen = false;
let _cmdOrPickerGroup = null; // group id whose "+ or" picker is currently open
/** Custom gameplan pill filter: all | default | primary | secondary */
let _cmdCustomTagFilter = 'all';

// ─── Gameplan Custom dynamic tag pills + tier filter ─────────────────────────
// Kill switch: set to false (and rebuild bundle) to restore the pre-feature
// hardcoded pill list and hide the All/Default/Primary/Secondary filter.
const CMD_GP_DYNAMIC_TAG_PILLS = true;

/** Pre-feature hardcoded requirement pills (used when kill switch is off). */
const _CMD_GP_LEGACY_TAG_PILLS = [
  ['Protection', 'Protection'],
  ['Counterspell', 'Counterspell'],
  ['Removal', 'Removal'],
  ['Tutor', 'Tutor'],
  ['Card Draw', 'Card Draw'],
  ['Ramp', 'Ramp'],
  ['Board Wipe', 'Board Wipe'],
  ['Recursion', 'Recursion'],
  ['Land', 'Land in hand'],
];

function setCmdCustomTagFilter(val) {
  if (!CMD_GP_DYNAMIC_TAG_PILLS) return;
  const allowed = new Set(['all', 'default', 'primary', 'secondary']);
  _cmdCustomTagFilter = allowed.has(val) ? val : 'all';
  const deck = getActiveDeck();
  if (deck) { renderCommanderGameplan(deck); _glassSelectEnsure(); }
}

/** Display label for a custom-req tag pill. Land keeps its special "Land in hand" wording. */
function _cmdCustomReqTagLabel(tag) {
  if (tag === 'Land') return 'Land in hand';
  return String(tag || '');
}

/**
 * Tags available as Custom gameplan requirement pills for this deck + filter.
 * Reflects tags actually present on deck cards (not a hardcoded subset).
 * Filter modes mirror deck Group-by: All / Default / Primary / Secondary.
 * When CMD_GP_DYNAMIC_TAG_PILLS is false, returns the legacy hardcoded list.
 */
function _cmdCustomReqTagOptions(deck, filter) {
  if (!CMD_GP_DYNAMIC_TAG_PILLS) {
    const out = [];
    for (const [tag, label] of _CMD_GP_LEGACY_TAG_PILLS) {
      const { K } = _customReqCards(deck, { id: '_', parts: [{ type: 'tag', value: tag }] });
      if (!K) continue;
      out.push({ tag, label, K });
    }
    return out;
  }
  const mode = filter || 'all';
  const groupTier = mode === 'default' ? 'tag_default'
    : mode === 'primary' ? 'tag_primary'
    : mode === 'secondary' ? 'tag_secondary'
    : 'tag_all';
  const seen = new Map(); // lower key → { tag, label }
  for (const c of (deck.cards || [])) {
    let tags;
    if (mode === 'all') {
      // Match requirement scoring (_probTagsOnCard) so every usable tag can be picked.
      tags = _probTagsOnCard(c, deck);
    } else if (typeof _tagsOnCardForGroupTier === 'function') {
      tags = _tagsOnCardForGroupTier(c, groupTier);
    } else {
      tags = _probTagsOnCard(c, deck);
    }
    for (const raw of tags || []) {
      const tag = String(raw || '').trim();
      if (!tag || tag === 'Commander') continue;
      const key = tag.toLowerCase();
      if (!seen.has(key)) seen.set(key, { tag, label: _cmdCustomReqTagLabel(tag) });
    }
  }
  const out = [];
  for (const { tag, label } of seen.values()) {
    const { K } = _customReqCards(deck, { id: '_', parts: [{ type: 'tag', value: tag }] });
    if (!K) continue;
    out.push({ tag, label, K });
  }
  out.sort((a, b) => a.label.localeCompare(b.label));
  return out;
}
// ─── End Gameplan Custom dynamic tag pills ───────────────────────────────────

function toggleCmdCustomEditor() {
  _cmdCustomEditorOpen = !_cmdCustomEditorOpen;
  _cmdOrPickerGroup = null;
  // Full re-render: recalculates probabilities with or without custom reqs
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}
function toggleCmdOrPicker(groupId) {
  _cmdOrPickerGroup = _cmdOrPickerGroup === groupId ? null : groupId;
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}
// Add a new AND group with a single part
function addCmdCustomReq(deckId, type, value, label) {
  const reqs = _getCmdCustomReqs(deckId);
  if (reqs.some(g => g.parts.some(p => p.type === type && p.value === value))) return; // dedup
  reqs.push({ id: Date.now() + Math.random(), parts: [{ type, value, label }] });
  _setCmdCustomReqs(deckId, reqs);
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}
// Add an OR alternative to an existing group
function addCmdCustomReqOr(deckId, groupId, type, value, label) {
  const reqs = _getCmdCustomReqs(deckId);
  const group = reqs.find(g => String(g.id) === String(groupId));
  if (!group) return;
  if (group.parts.some(p => p.type === type && p.value === value)) return;
  group.parts.push({ type, value, label });
  _cmdOrPickerGroup = null;
  _setCmdCustomReqs(deckId, reqs);
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}
// Remove one part from a group; removes the whole group if it becomes empty
function removeCmdCustomReqPart(deckId, groupId, value) {
  let reqs = _getCmdCustomReqs(deckId);
  const group = reqs.find(g => String(g.id) === String(groupId));
  if (!group) return;
  group.parts = group.parts.filter(p => p.value !== value);
  if (!group.parts.length) reqs = reqs.filter(g => String(g.id) !== String(groupId));
  _setCmdCustomReqs(deckId, reqs);
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}
function removeCmdCustomReq(deckId, id) {
  const reqs = _getCmdCustomReqs(deckId).filter(g => String(g.id) !== String(id));
  _setCmdCustomReqs(deckId, reqs);
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}

function toggleCmdFreeMulligan(checked) {
  _cmdFreeMulligan = !!checked;
  localStorage.setItem('mtg_cmd_free_mulligan', String(_cmdFreeMulligan));
  const deck = getActiveDeck();
  if (deck) renderCommanderGameplan(deck);
}

/** CP-Q14: Gameplan ↔ wizard synced cast turn. */
function setCmdPlanCastTurn(deckId, value) {
  const deck = (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  if (!deck || String(deck.id) !== String(deckId)) return;
  const n = parseInt(value, 10);
  deck.plan = typeof normalizeDeckPlan === 'function'
    ? normalizeDeckPlan(deck.plan || {})
    : (deck.plan || {});
  deck.plan.targetCastTurn = Number.isFinite(n) ? Math.max(1, Math.min(12, n)) : null;
  // Recompute L*/R* when T changes (keep user L* if previously edited? re-solve both when T changes)
  const cmdCard = (deck.cards || []).find(c => c.isCommander)
    || (deck.cards || []).find(c => deck.commander && c.name === deck.commander);
  const cmc = Math.round(cmdCard?.cmc || 0);
  const T = typeof effectiveCastTurn === 'function' ? effectiveCastTurn(deck.plan, cmc) : (deck.plan.targetCastTurn || cmc || 4);
  const avgMV = typeof avgNonLandMv === 'function' ? avgNonLandMv(deck) : 3.2;
  if (typeof solveLandAndEarlyRampIdeals === 'function') {
    const solved = solveLandAndEarlyRampIdeals({
      avgMV, T, consistencyPct: deck.plan.consistencyPct || 85, R_est: 8,
    });
    deck.plan.landIdeal = solved.landIdeal;
    deck.plan.earlyRampIdeal = solved.earlyRampIdeal;
  }
  if (typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  else if (typeof save === 'function') save('decks');
  renderCommanderGameplan(deck);
  if (typeof _renderAddSuggestions === 'function') _renderAddSuggestions(deck);
}

function setCmdPlanLandIdeal(deckId, value) {
  const deck = (typeof getActiveDeck === 'function' ? getActiveDeck() : null);
  if (!deck || String(deck.id) !== String(deckId)) return;
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return;
  deck.plan = typeof normalizeDeckPlan === 'function'
    ? normalizeDeckPlan(deck.plan || {})
    : (deck.plan || {});
  deck.plan.landIdeal = Math.max(30, Math.min(45, n));
  const cmdCard = (deck.cards || []).find(c => c.isCommander)
    || (deck.cards || []).find(c => deck.commander && c.name === deck.commander);
  const cmc = Math.round(cmdCard?.cmc || 0);
  const T = typeof effectiveCastTurn === 'function' ? effectiveCastTurn(deck.plan, cmc) : (deck.plan.targetCastTurn || cmc || 4);
  const pct = (deck.plan.consistencyPct || 85) / 100;
  const L = deck.plan.landIdeal;
  let R = 0;
  if (typeof castConsistency === 'function') {
    for (let cand = 0; cand <= 18; cand++) {
      if (castConsistency(100, L, cand, T, true) + 1e-9 >= pct) { R = cand; break; }
      R = cand;
    }
  }
  deck.plan.earlyRampIdeal = R;
  if (typeof saveActiveDeck === 'function') saveActiveDeck(deck);
  else if (typeof save === 'function') save('decks');
  renderCommanderGameplan(deck);
}

async function openCardDetailByName(name) {
  const norm = String(name || '').trim();
  if (!norm) return;
  const sc = await fetchCardByName(norm, { preferUpstream: true }).catch(() => null);
  if (sc?.id || sc?.name) {
    await _openCardDetailFromScryfallSearch(sc, norm);
    return;
  }
  const key = norm.toLowerCase();
  const pools = [
    ...(typeof collection !== 'undefined' ? collection : []),
    ...(typeof wishlist !== 'undefined' ? wishlist : []),
    ...(decks || []).flatMap(d => d.cards || []),
  ];
  const found = pools.find(c => (c.name || '').toLowerCase() === key);
  if (found) openCardDetail(found.uid || found.scryfallId);
}

async function _openCardDetailFromScryfallSearch(sc, nameHint) {
  const entry = cardToEntry(sc, 1);
  entry.scryfallId = sc.id || entry.scryfallId;
  const noPrice = typeof getUnitMarketMaxUsd === 'function'
    ? getUnitMarketMaxUsd(entry) <= 0
    : ((entry.priceTCG || 0) <= 0 && (entry.priceTCGFoil || 0) <= 0);
  if (noPrice && entry.scryfallId) {
    try {
      const fresh = await fetchCardById(entry.scryfallId);
      if (fresh && typeof _mergeFetchedCardIntoDetailCard === 'function') {
        const refreshed = cardToEntry(fresh, 1);
        _mergeFetchedCardIntoDetailCard(entry, refreshed);
        if ((entry.priceTCG || 0) <= 0 && (entry.priceCK || 0) <= 0) {
          const usd = _parseScryfallPriceField(fresh.prices?.usd);
          const foil = _parseScryfallPriceField(fresh.prices?.usd_foil);
          if (usd > 0) entry.priceTCG = usd;
          if (foil > 0) entry.priceTCGFoil = foil;
          const ck = _parseScryfallPriceField(fresh.prices?.usd_ck);
          const ckF = _parseScryfallPriceField(fresh.prices?.usd_ck_foil);
          if (ck > 0) entry.priceCK = ck;
          if (ckF > 0) entry.priceCKFoil = ckF;
        }
      }
    } catch (_) {}
  }
  const key = String(nameHint || sc.name || '').trim().toLowerCase();
  const pools = [
    ...(typeof collection !== 'undefined' ? collection : []),
    ...(typeof wishlist !== 'undefined' ? wishlist : []),
    ...(decks || []).flatMap(d => d.cards || []),
  ];
  const found = pools.find(c =>
    (c.name || '').toLowerCase() === key
    || (sc.id && c.scryfallId === sc.id)
  );
  if (found) {
    entry.uid = found.uid || entry.uid;
    entry.qty = found.qty ?? entry.qty;
    entry.foil = !!found.foil;
    if (found.customCmc != null) entry.customCmc = found.customCmc;
    if (Array.isArray(found.deckTags)) entry.deckTags = found.deckTags.slice();
  }
  const openUid = entry.scryfallId || entry.uid;
  if (!openUid) return;
  await openCardDetail(openUid, undefined, { prefetchedEntry: entry, skipPriceHydrate: true });
}

function openCardDetailFromSimChip(el) {
  const chip = el?.closest?.('[data-card-name]');
  const name = chip?.getAttribute('data-card-name');
  if (name) openCardDetailByName(name);
}


function _countColorSources(deck, color, cmdColors, cmdCMC = Infinity) {
  let total = 0;
  (deck.cards || []).forEach(c => {
    // Non-land mana sources with CMC >= commander's CMC can't be cast before the commander turn,
    // so they don't count as available color sources for casting on curve.
    // Lands are exempt from this filter (played one per turn regardless of CMC).
    if (!_isLandDeckCard(c) && _effectiveCmc(c) >= cmdCMC) return;
    // sourceMode=true: "any color" sources count as a full 1.0 source of each commander color
    const src = _estimateManaSources(c, cmdColors || null, true);
    total += (src[color] || 0) * (c.qty || 1);
  });
  return total;
}

function _rampIsRelevant(card, cmdColors, hasGenericCost) {
  const txt = String(card.oracleText || '').toLowerCase();
  // Land ramp always helps with mana development regardless of color
  if (txt.includes('search your library') && (txt.includes(' land') || txt.includes('basic'))) return true;
  if (txt.includes('put') && txt.includes(' land') && txt.includes('onto the battlefield')) return true;
  // Any-color producers: Birds of Paradise, Arcane Signet, Commander's Sphere, etc.
  // "Chosen color" (Utopia Sprawl, Caged Sun) counts too — the color is picked on ETB.
  if (txt.includes('mana of any color') || txt.includes('any one color') ||
      txt.includes("commander's color identity") || txt.includes('any combination of colors') ||
      txt.includes('mana of the chosen color')) return true;
  // Colorless mana (Sol Ring, etc.) only helps if commander has generic mana in cost
  if (hasGenericCost && (txt.includes('{c}') || (txt.includes('colorless') && txt.includes('add')))) return true;
  // Does this card produce a pip color the commander actually needs?
  const src = _estimateManaSources(card, null);
  if (cmdColors.some(col => (src[col] || 0) > 0)) return true;
  return false;
}

/** Gameplan early-ramp band: ramp with MV ≤ commander MV − 2 (Prompt 10). */
function _earlyRampCmcCap(commanderCmc) {
  const cmc = Math.round(Number(commanderCmc) || 0);
  // Early ramp is cast the turn before the commander, using that turn's lands:
  // for a 3-MV commander that is T2, so MV<=2 ramp qualifies. The old cmc-2 also
  // assumed a missed land drop, which wrongly excluded 2-MV rocks at 3 MV — and
  // excluded ramp entirely (cap 0) for any 2-MV commander.
  return Math.max(1, cmc - 1);
}

function _countEarlyRamp(deck, cmdColors, hasGenericCost, maxInclusiveCmc) {
  const cap = Math.max(0, Math.round(Number(maxInclusiveCmc) || 0));
  return (deck.cards || []).reduce((s, c) => {
    if (_isLandDeckCard(c)) return s;
    if (!_probTagsOnCard(c).includes('Ramp')) return s;
    if (_effectiveCmc(c) > cap) return s;
    if (cmdColors && !_rampIsRelevant(c, cmdColors, hasGenericCost)) return s;
    return s + (c.qty || 1);
  }, 0);
}

// Lives here because _cmdGameplanProbs below is its only caller. It previously
// sat in the skeleton deck builder, and went out with it — leaving the gameplan
// render throwing a ReferenceError on any deck with lands.
function _isEtbTappedLand(card) {
  const txt = String(card?.oracleText || '').toLowerCase();
  // Standard ETB-tapped lands (shock lands, tap lands, etc.)
  if (txt.includes('enters the battlefield tapped') || txt.includes('enters tapped')) return true;
  // Fetch lands that put the found land in tapped (Evolving Wilds, Terramorphic Expanse, etc.)
  // Real fetch lands (Flooded Strand) put the card in untapped, so they don't match this.
  if (txt.includes('search your library') && txt.includes('onto the battlefield tapped')) return true;
  return false;
}

// Cast-turn stepper — mirrors the inspector / Add Cards quantity buttons.
function _cmdCastTurnStep(deckId, delta) {
  const el = document.getElementById('cmdGpCastTurn');
  if (!el) return;
  const cur = parseInt(el.textContent, 10) || 1;
  const next = Math.max(1, Math.min(12, cur + delta));
  if (next === cur) return;
  el.textContent = String(next);
  if (typeof setCmdPlanCastTurn === 'function') setCmdPlanCastTurn(deckId, next);
}

function _cmdGameplanProbs(deck, cmdCard, customReqs = []) {
  const _COLOR_FULL = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
  const cards = deck.cards || [];
  const N = Math.max(1, cards.reduce((s, c) => s + (c.qty || 1), 0));

  // Compute colors first — needed for conditional-tapped classification
  const cmdCMC = Math.round(cmdCard?.cmc || 0);
  const cmdManaPips = _parseManaSymbols(cmdCard?.mana || '');
  const cmdColors = ['W','U','B','R','G'].filter(c => (cmdManaPips[c] || 0) > 0);
  const cmdColorSet = new Set(cmdColors);

  const L = cards.filter(c => _isLandDeckCard(c)).reduce((s, c) => s + (c.qty || 1), 0);
  // Count untapped lands — shock lands (pay 2 life) and check lands (unless you control X)
  // in the right color identity are treated as functionally untapped
  const _FETCH_TYPE_COLOR = { forest: 'G', plains: 'W', island: 'U', swamp: 'B', mountain: 'R' };
  const L_ut = cards.filter(c => {
    if (!_isLandDeckCard(c)) return false;
    if (!_isEtbTappedLand(c)) return true;
    const txt = String(c.oracleText || '').toLowerCase();
    if (txt.includes('pay 2 life')) return true; // shock lands
    if (txt.includes('unless you control')) {
      for (const [type, col] of Object.entries(_FETCH_TYPE_COLOR)) {
        if (txt.includes(type) && cmdColorSet.has(col)) return true;
      }
    }
    return false;
  }).reduce((s, c) => s + (c.qty || 1), 0);

  const coloredPips = ['W','U','B','R','G'].reduce((s, c) => s + (cmdManaPips[c] || 0), 0);
  const hasGenericCost = cmdCMC > coloredPips;

  // Compute custom requirement turn shift first — it affects what counts as "early" ramp
  const _customDataRaw = customReqs.map(group => {
    const { avgCMC } = _customReqCards(deck, group);
    return avgCMC;
  });
  const extraTurns = Math.round(_customDataRaw.reduce((s, v) => s + v, 0));
  const adjustedCMC = cmdCMC + extraTurns;

  const earlyRampCap = _earlyRampCmcCap(cmdCMC);
  const R = _countEarlyRamp(deck, cmdColors, hasGenericCost, earlyRampCap);
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // Mulligan adjustment: P(success) = 1 - P(fail original hand) × P(fail mulligan hand)
  // Mulligan hand starts with 6 cards (bottom 1 after free redraw) + same turn draws = seen-1 total
  const mulP = (K, seen, minK) => {
    const Ki = Math.round(K); // hypergeometric requires integer K; source counts can be floats (0.8 fetches, 0.7 treasures)
    const p = clamp01(_hypergeoAtLeast(N, Ki, seen, minK));
    if (!_cmdFreeMulligan) return p;
    const p2 = clamp01(_hypergeoAtLeast(N, Ki, Math.max(minK, seen - 1), minK));
    return clamp01(1 - (1 - p) * (1 - p2));
  };

  const colorSources = {};
  cmdColors.forEach(col => { colorSources[col] = _countColorSources(deck, col, cmdColors, cmdCMC); });

  // Per-card color masks — used for joint probability via inclusion-exclusion.
  // Multiplying independent per-color probabilities underestimates when dual/tri lands
  // satisfy multiple requirements simultaneously (e.g. Command Tower for WUBRG).
  const _cardColorMasks = (deck.cards || []).map(c => {
    const src = _estimateManaSources(c, cmdColors, true);
    return { qty: c.qty || 1, set: new Set(cmdColors.filter(col => (src[col] || 0) > 0)) };
  });
  // # cards (weighted by qty) that can produce AT LEAST ONE color in 'subset'
  const _unionSize = subset => _cardColorMasks.reduce(
    (s, {qty, set}) => s + (subset.some(col => set.has(col)) ? qty : 0), 0);
  // P(≥1 of EACH color in 'colors' drawn within 'seen' cards)
  // Uses inclusion-exclusion so dual lands that cover multiple pips don't get under-credited
  const pColorsJoint = (colors, seen) => {
    if (!colors.length) return 1;
    const n = colors.length;
    let pFail = 0;
    for (let mask = 1; mask < (1 << n); mask++) {
      const subset = colors.filter((_, i) => mask & (1 << i));
      const sign = subset.length % 2 === 1 ? 1 : -1;
      pFail += sign * _hyper(N, Math.min(N, _unionSize(subset)), seen, 0);
    }
    return clamp01(1 - pFail);
  };
  // Same but with free-mulligan adjustment applied to the joint probability
  const pColorsJointMul = (colors, seen) => {
    const p = pColorsJoint(colors, seen);
    if (!_cmdFreeMulligan) return p;
    return clamp01(1 - (1 - p) * (1 - pColorsJoint(colors, Math.max(1, seen - 1))));
  };

  // customGroups populated after customData is built below; placeholder here so meta reference is stable
  const customGroups = [];
  let planCastTurn = null;
  let landIdeal = null;
  let earlyRampIdeal = null;
  try {
    const plan = typeof getDeckPlan === 'function' ? getDeckPlan(deck) : null;
    if (plan) {
      if (plan.targetCastTurn != null && typeof effectiveCastTurn === 'function') {
        planCastTurn = effectiveCastTurn(plan, cmdCMC);
      }
      if (plan.landIdeal != null) landIdeal = plan.landIdeal;
      if (plan.earlyRampIdeal != null) earlyRampIdeal = plan.earlyRampIdeal;
    }
  } catch (_) { /* optional plan */ }
  const results = {
    onCurve: null,
    preCurve: null,
    meta: {
      N, L, L_ut, R, cmdCMC, adjustedCMC, extraTurns, cmdColors, colorSources, hasGenericCost, customGroups,
      planCastTurn, landIdeal, earlyRampIdeal, earlyRampCap,
    },
  };

  // Build sorted card-name list for a given color — used in tooltip detail strings
  const colorSourceCards = col => {
    const raw = [];
    (deck.cards || []).forEach(c => {
      const src = _estimateManaSources(c, cmdColors, true);
      const contribution = (src[col] || 0) * (c.qty || 1);
      if (contribution > 0) raw.push({ name: c.name, qty: c.qty || 1, contribution });
    });
    const contributors = _mergeEntriesByCardName(raw, { sumContribution: true });
    contributors.sort((a, b) => b.contribution - a.contribution || a.name.localeCompare(b.name));
    return contributors;
  };
  const colorSourceDetail = col => {
    const S = colorSources[col] || 0;
    const cards = colorSourceCards(col);
    const cardList = cards.map(c => c.qty > 1 ? `${c.name} ×${c.qty}` : c.name).join('\n');
    return `${Math.round(S)} sources\n${cardList}`;
  };

  const rampDetail = (maxInclusiveCmc = earlyRampCap) => {
    const cap = Math.max(0, Math.round(Number(maxInclusiveCmc) || 0));
    const rampRaw = (deck.cards || []).filter(c => {
      if (_isLandDeckCard(c)) return false;
      if (!_probTagsOnCard(c).includes('Ramp')) return false;
      if (_effectiveCmc(c) > cap) return false;
      return true;
    }).map(c => ({ name: c.name, qty: c.qty || 1 }));
    const rampCards = _mergeEntriesByCardName(rampRaw)
      .sort((a, b) => a.name.localeCompare(b.name));
    const count = rampCards.reduce((s, c) => s + (c.qty || 1), 0);
    const cardList = rampCards.map(c => c.qty > 1 ? `${c.name} ×${c.qty}` : c.name).join('\n');
    return `${count} ramp pieces (MV≤${cap})\n${cardList}`;
  };



  // "Land in hand" reqs are folded into the main land minK rather than shown as a separate row.
  // Each Land req adds 1 to the required lands (you must draw turn+N lands, not just turn).
  const extraLandsInHand = customReqs.filter(g => g.parts.every(p => p.value === 'Land')).length;
  // Custom requirements — draw probability; avg CMC shifts the target curve turn (extraTurns already computed above)
  const customData = customReqs
    .filter(g => !g.parts.every(p => p.value === 'Land'))
    .map(group => {
      const { cards, K, avgCMC } = _customReqCards(deck, group);
      const groupLabel = group.parts.map(p => p.label).join(' or ');
      const cardList = cards.sort((a,b) => (a.cmc||0)-(b.cmc||0) || a.name.localeCompare(b.name))
        .map(c => c.qty > 1 ? `${c.name} (MV ${c.cmc||0}) ×${c.qty}` : `${c.name} (MV ${c.cmc||0})`).join('\n');
      return { group, groupLabel, K, avgCMC, detail: `${K} cards (avg MV ${avgCMC.toFixed(1)})\n${cardList || '(none in deck)'}` };
    });
  customGroups.push(...customData.map(d => ({ groupLabel: d.groupLabel, avgCMC: d.avgCMC })));
  const customReqRows = (sceneSeen) => customData.map(d => ({
    label: `Drew ${d.groupLabel}`,
    p: mulP(d.K, sceneSeen, 1),
    detail: d.detail,
  }));
  const customReqMul = (sceneSeen) => customData.reduce((s, d) => s * mulP(d.K, sceneSeen, 1), 1);

  if (cmdCMC >= 1) {
    // Shift the target turn by the total avg CMC of custom requirements.
    // CP-Q14/Q16: when plan sets targetCastTurn, use that as the base (synced with wizard).
    const turnBase = (results.meta.planCastTurn != null) ? results.meta.planCastTurn : cmdCMC;
    const turn = turnBase + extraTurns;
    const seen = 7 + (turn - 1);
    // Ramp has until T(turn-1) to show up — cards seen by that turn
    const rampSeen = 7 + Math.max(0, turn - 2);
    // Ramp is cast on T(turn-1) with that turn's lands, so the cap follows the
    // scenario's turn — same derivation preCurve already uses for R_pre. Without
    // this, changing Cast turn left the cap stuck at the commander's own MV.
    const onCurveRampCap = Math.max(1, turn - 1);
    const R_on = _countEarlyRamp(deck, cmdColors, hasGenericCost, onCurveRampCap);
    const p_ramp_0    = clamp01(1 - mulP(R_on, rampSeen, 1));
    const p_ramp_1    = clamp01(mulP(R_on, rampSeen, 1) - mulP(R_on, rampSeen, 2));
    const p_ramp_2plus = mulP(R_on, rampSeen, 2);
    // If user requires lands in hand, they need turn+N lands total (N played + N held)
    const landMinK = turn + extraLandsInHand;
    const p_land_natural = mulP(L, seen, landMinK);
    const p_land_1ramp   = landMinK > 1 ? mulP(L, seen, landMinK - 1) : p_land_natural;
    const p_land_2ramp   = landMinK > 2 ? mulP(L, seen, landMinK - 2) : p_land_1ramp;
    const p_mana = clamp01(
      p_ramp_0     * p_land_natural +
      p_ramp_1     * p_land_1ramp   +
      p_ramp_2plus * p_land_2ramp
    );
    const p_ramp_any = mulP(R_on, rampSeen, 1);
    const colorReqs = cmdColors.map(col => {
      const S = colorSources[col] || 0;
      return { label: `${_COLOR_FULL[col]} source`, p: mulP(S, seen, 1), detail: colorSourceDetail(col) };
    });
    const landLabel = extraLandsInHand > 0
      ? `≥${landMinK} lands by T${turn} (${extraLandsInHand} in hand)`
      : `≥${turn} lands by T${turn}`;
    const p_overall = clamp01(p_mana * pColorsJointMul(cmdColors, seen) * customReqMul(seen));
    results.onCurve = {
      turn, p: p_overall, rampCmcCap: onCurveRampCap,
      requirements: [
        { label: landLabel, p: p_land_natural, detail: `${L} lands` },
        { label: `Early ramp by T${Math.max(1, turn - 1)} (saves land drops)`, p: p_ramp_any, detail: rampDetail(onCurveRampCap), bonus: true },
        ...colorReqs.map(r => ({ label: r.label, p: r.p, detail: r.detail })),
        ...customReqRows(seen),
      ],
    };
  }

  if (adjustedCMC >= 3 || (results.meta.planCastTurn != null && results.meta.planCastTurn >= 3)) {
    const turnBase = (results.meta.planCastTurn != null) ? results.meta.planCastTurn : cmdCMC;
    const turn = turnBase + extraTurns - 1;
    const seen = 7 + (turn - 1);
    const preLandMinK = turn + extraLandsInHand;
    const p_lands = mulP(L, seen, preLandMinK);
    const colorReqs = cmdColors.map(col => {
      const S = colorSources[col] || 0;
      return { label: `${_COLOR_FULL[col]} source`, p: mulP(S, seen, 1), detail: colorSourceDetail(col) };
    });
    // Ramp + untapped land needed by T(turn-1) to accelerate into pre-curve.
    // Pre-curve ramp must be castable BEFORE the target turn, so CMC < turn (one stricter than on-curve).
    // e.g. for a CMC 4 commander pre-curving to T3: only CMC 0-2 ramp helps (CMC 3 played on T3 = same turn, useless).
    const R_pre = _countEarlyRamp(deck, cmdColors, hasGenericCost, Math.max(0, turn - 1));
    const preCurveRampSeen = 7 + Math.max(0, turn - 2);
    const _incEx = (seenN) => {
      const pu = clamp01(_hypergeoAtLeast(N, L_ut, seenN, 1));
      const pr = clamp01(_hypergeoAtLeast(N, R_pre, seenN, 1));
      const pn = _hyper(N, Math.min(N, L_ut + R_pre), seenN, 0);
      return clamp01(pu + pr - 1 + pn);
    };
    const p_ramp_ut_orig = _incEx(preCurveRampSeen);
    const p_ramp_ut = _cmdFreeMulligan
      ? clamp01(1 - (1 - p_ramp_ut_orig) * (1 - _incEx(preCurveRampSeen - 1)))
      : p_ramp_ut_orig;
    const p_overall = clamp01(p_lands * p_ramp_ut * pColorsJointMul(cmdColors, seen) * customReqMul(seen));
    const rampTurnLabel = Math.max(1, turn - 1);
    const preLandLabel = extraLandsInHand > 0
      ? `≥${preLandMinK} lands by T${turn} (${extraLandsInHand} in hand)`
      : `≥${turn} lands by T${turn}`;
    results.preCurve = {
      turn, p: p_overall, rampCmcCap: Math.max(0, turn - 1),
      requirements: [
        { label: preLandLabel, p: p_lands, detail: `${L} lands` },
        { label: `Untapped land + ramp by T${rampTurnLabel}`, p: p_ramp_ut, detail: rampDetail(Math.max(0, turn - 1)) + `\n${L_ut} untapped lands` },
        ...colorReqs.map(r => ({ label: r.label, p: r.p, detail: r.detail })),
        ...customReqRows(seen),
      ],
    };
  }

  return results;
}

function renderCommanderGameplan(deck) {
  const el = document.getElementById('commanderGameplan');
  if (!el) return;
  // Gameplan treats planned adds as mainboard and planned cuts as not in the deck.
  const gpDeck = typeof _gameplanDeckView === 'function' ? _gameplanDeckView(deck) : deck;
  const afterSwaps = !!(gpDeck && gpDeck._gameplanAfterSwaps);
  const cmdCard = (gpDeck.cards || []).find(c => c.isCommander)
    || (deck.cards || []).find(c => c.isCommander);
  if (!cmdCard || !deck.commander) {
    el.innerHTML = '';
    el.style.display = 'none';
    return;
  }
  el.style.display = '';

  const cmdCMC = Math.round(cmdCard.cmc || 0);
  const savedReqs = _getCmdCustomReqs(deck.id);
  // Only apply custom requirements when the Custom toggle is active
  const customReqs = _cmdCustomEditorOpen ? savedReqs : [];
  const probs = _cmdGameplanProbs(gpDeck, cmdCard, customReqs);
  const { meta } = probs;

  const THRESHOLD = 0.85;
  const pColor = p => _lgxVerdictColor(p); // blue = likely, purple = unlikely
  const pBar = p => {
    const pct = Math.round(p * 100);
    return `<div class="cmdr-gp-bar"><div class="cmdr-gp-bar-fill" style="width:${pct}%;background:${pColor(p)}"></div></div>`;
  };
  const reqRow = req => {
    const pct = req.p >= 1 ? 100 : Math.min(99, Math.round(req.p * 100));
    // Bonus rows (ramp on on-curve): helpful but not a hard requirement
    if (req.bonus) {
      return `
        <div class="cmdr-gp-req-row cmdr-gp-req-row--bonus">
          <span class="cmdr-gp-req-dot" style="background:${pColor(req.p)};opacity:0.7"></span>
          <span class="cmdr-gp-req-label">${escapeHtml(req.label)}</span>
          <span class="cmdr-gp-req-pct" style="color:${pColor(req.p)}" data-tooltip="${escapeHtml(req.detail)}">${pct}%</span>
        </div>`;
    }
    return `
      <div class="cmdr-gp-req-row">
        <span class="cmdr-gp-req-dot" style="background:${pColor(req.p)}"></span>
        <span class="cmdr-gp-req-label">${escapeHtml(req.label)}</span>
        <span class="cmdr-gp-req-pct" style="color:${pColor(req.p)}" data-tooltip="${escapeHtml(req.detail)}">${pct}%</span>
      </div>`;
  };

  const cards = gpDeck.cards || [];
  const { cmdColors, hasGenericCost, adjustedCMC } = meta;
  const existingRamp = (maxInclusiveCmc = meta.earlyRampCap ?? _earlyRampCmcCap(cmdCMC)) => cards.filter(c => !_isLandDeckCard(c) && _probTagsOnCard(c).includes('Ramp') && _effectiveCmc(c) <= maxInclusiveCmc && _rampIsRelevant(c, cmdColors, hasGenericCost))
    .sort((a, b) => _effectiveCmc(a) - _effectiveCmc(b)).slice(0, 4).map(c => c.name);
  const existingColorCards = col => cards.filter(c => (_estimateManaSources(c, null)[col] || 0) > 0)
    .slice(0, 3).map(c => c.name);

  // Ramp suggestions — always computed, shown regardless of probability threshold

  const scenarioHtml = (scenario, label, isPrimary) => {
    if (!scenario) return '';
    const pct = scenario.p >= 1 ? 100 : Math.min(99, Math.round(scenario.p * 100));
    const reqs = scenario.requirements.map(reqRow).join('');
    const recs = scenario.requirements.filter(r => r.p < THRESHOLD).map(r => {
      const lc = r.label.toLowerCase();
      if (lc.includes('ramp')) {
        const cap = scenario.rampCmcCap || adjustedCMC;
        const have = existingRamp(cap);
        const haveStr = have.length ? `have: ${escapeHtml(have.join(', '))}` : '';
        return `<div class="cmdr-gp-rec">→ Add more MV≤${cap} ramp${haveStr ? ` — ${haveStr}` : ''}</div>`;
      }
      if (lc.includes('lands')) return meta.L >= 36 ? '' : `<div class="cmdr-gp-rec">→ Add more lands (target ≥36-38 for Commander)</div>`;
      for (const [col, name] of [['W','white'],['U','blue'],['B','black'],['R','red'],['G','green']]) {
        if (lc.startsWith(name)) {
          const have = existingColorCards(col);
          const haveStr = have.length ? ` (have: ${escapeHtml(have.join(', '))})` : '';
          return `<div class="cmdr-gp-rec">→ Add more ${escapeHtml(r.label.toLowerCase())}${haveStr}</div>`;
        }
      }
      return `<div class="cmdr-gp-rec">→ Improve: ${escapeHtml(r.label)}</div>`;
    }).join('');

    // On the primary scenario only: suggest lowering avg CMC of custom groups that are meaningfully shifting the curve
    const cmcRecs = isPrimary ? (meta.customGroups || []).filter(g => g.avgCMC >= 1.5).map(g => {
      const otherAvg = (meta.customGroups || []).filter(x => x !== g).reduce((s, x) => s + x.avgCMC, 0);
      const potentialTurn = meta.cmdCMC + Math.round(otherAvg + Math.max(0, g.avgCMC - 1));
      const saving = scenario.turn - potentialTurn;
      if (saving <= 0) return '';
      return `<div class="cmdr-gp-rec">→ Lower avg MV of ${g.groupLabel} (currently ${g.avgCMC.toFixed(1)}) — cheaper options could shift your curve to T${potentialTurn}</div>`;
    }).join('') : '';

    return `
      <div class="cmdr-gp-scenario${isPrimary ? ' cmdr-gp-scenario--primary' : ''}">
        <div class="cmdr-gp-scenario-header">
          <span class="cmdr-gp-scenario-label">${label} <span class="cmdr-gp-scenario-turn">T${scenario.turn}</span></span>
          ${pBar(scenario.p)}
          <span class="cmdr-gp-scenario-pct" style="color:${pColor(scenario.p)}" data-tooltip="Probability all requirements fire at once. Requirements multiply: 90% lands x 85% color = 77% combined. Aim for 85%+.">${pct}%</span>
        </div>
        <div class="cmdr-gp-reqs">${reqs}</div>
        ${recs}${cmcRecs}
      </div>`;
  };

  el.innerHTML = `
    <div class="panel">
      <div class="panel-header cmdr-gp-panel-header">
        <span class="panel-title">Commander Gameplan</span>
        <div style="flex:1"></div>
        <button class="btn btn-outline btn-sm${_cmdFreeMulligan ? ' active' : ''}" onclick="toggleCmdFreeMulligan(!_cmdFreeMulligan)" title="Commander free mulligan: if your opening hand is bad, you may redraw 7 and bottom 1">Free mulligan</button>
        <button type="button" class="decklist-collapse-btn deck-info-collapse-btn" data-info-key="gameplan" onclick="toggleDeckInfoPanel('gameplan')" title="Toggle">▾</button>
      </div>
      <div class="panel-body cmdr-gp-body">
        <div class="cmdr-gp-plan-sync" style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.35rem 0 .55rem;font-size:.75rem">
          <label for="cmdGpCastTurn" title="Target turn to cast the commander">Cast turn</label>
          <span class="cmdr-gp-castturn card-detail-qty-row" title="Cast turn">
            <button type="button" class="btn btn-outline btn-sm btn-icon" onclick="_cmdCastTurnStep('${String(deck.id).replace(/'/g, "\\'")}', -1)" aria-label="Earlier cast turn">&minus;</button>
            <span class="card-detail-qty-value" id="cmdGpCastTurn">${meta.planCastTurn != null ? meta.planCastTurn : meta.cmdCMC}</span>
            <button type="button" class="btn btn-outline btn-sm btn-icon" onclick="_cmdCastTurnStep('${String(deck.id).replace(/'/g, "\\'")}', 1)" aria-label="Later cast turn">+</button>
          </span>
        </div>
        ${probs.preCurve ? scenarioHtml(probs.preCurve, 'Pre-curve', false) : ''}
        ${probs.onCurve ? scenarioHtml(probs.onCurve, 'On-curve', true) : ''}
        ${!probs.preCurve && !probs.onCurve ? '<div class="cmdr-gp-empty">Set a commander with a mana cost to see gameplan probabilities.</div>' : ''}
      </div>
    </div>
  `;

  // Wire fixed-position JS tooltips — CSS ::after can't escape ancestor overflow:hidden containers
  _initCmdrGpTooltip();
  el.querySelectorAll('[data-tooltip]').forEach(target => {
    target.addEventListener('mouseenter', () => _showCmdrGpTooltip(target, target.dataset.tooltip));
    target.addEventListener('mouseleave', _hideCmdrGpTooltip);
  });
  _applyDeckInfoCollapsed(); // this render rebuilt the panel's collapse button
}

function _initCmdrGpTooltip() {
  if (document.getElementById('cmdr-gp-tooltip-el')) return;
  const tip = document.createElement('div');
  tip.id = 'cmdr-gp-tooltip-el';
  tip.style.cssText = [
    'position:fixed', 'z-index:9999', 'display:none', 'pointer-events:none',
    'max-width:280px', 'background:var(--bg2)', 'border:1px solid var(--border2)',
    'border-radius:6px', 'padding:6px 9px', 'font-size:0.71rem', 'font-family:inherit',
    'color:var(--text2)', 'white-space:pre-wrap', 'line-height:1.5',
    'box-shadow:0 4px 14px rgba(0,0,0,0.35)', 'text-align:left',
  ].join(';');
  document.body.appendChild(tip);
}

function _showCmdrGpTooltip(anchor, text) {
  const tip = document.getElementById('cmdr-gp-tooltip-el');
  if (!tip) return;
  tip.textContent = text;
  tip.style.display = 'block';
  const rect = anchor.getBoundingClientRect();
  const tipW = tip.offsetWidth;
  const tipH = tip.offsetHeight;
  // Prefer above; fall back to below if not enough space
  const top = rect.top - tipH - 6 > 8 ? rect.top - tipH - 6 : rect.bottom + 6;
  const left = Math.max(8, Math.min(rect.right - tipW, window.innerWidth - tipW - 8));
  tip.style.top = top + 'px';
  tip.style.left = left + 'px';
}

function _hideCmdrGpTooltip() {
  const tip = document.getElementById('cmdr-gp-tooltip-el');
  if (tip) tip.style.display = 'none';
}

function renderTypeBreakdown(deck) {
  const el = document.getElementById('typeBreakdown');
  if (!el || !deck) return;
  const types = {};
  (deck.cards || []).forEach(c => {
    const t = (c.type || 'Unknown').split('—')[0].trim().split(' ').pop();
    types[t] = (types[t]||0) + c.qty;
  });
  const total = Object.values(types).reduce((s,v)=>s+v,0) || 1;
  el.innerHTML = `
    <div class="deck-type-break-wrap">
      ${Object.entries(types).sort((a,b)=>b[1]-a[1]).map(([t,n]) => `
      <div class="deck-type-break-row">
        <span class="deck-type-break-label">${escapeHtml(t)}</span>
        <div class="deck-type-break-track">
          <div class="deck-type-break-fill" style="width:${Math.round((n/total)*100)}%"></div>
        </div>
        <span class="deck-type-break-count">${n}</span>
      </div>
      `).join('')}
    </div>
  `;
}

// ── Deck card search: stage 1 autocomplete ───────────────────────────────────

let _deckAcTimer = null;
let _deckAcNames = []; // indexed to avoid apostrophe escaping in onclick

function _positionDeckAc() {
  const input = document.getElementById('deckSearchInput');
  const drop  = document.getElementById('deckSearchAutocomplete');
  if (!input || !drop) return;
  const r = input.getBoundingClientRect();
  drop.style.top   = (r.bottom + 4) + 'px';
  drop.style.left  = r.left + 'px';
  drop.style.width = r.width + 'px';
}

function deckSearchAutocomplete(q) {
  const drop = document.getElementById('deckSearchAutocomplete');
  const resultsEl = document.getElementById('deckSearchResults');
  if (!drop || !resultsEl) return;
  if (!q || q.length < 2) {
    drop.style.display = 'none';
    resultsEl.innerHTML = '';
    clearTimeout(_deckAcTimer);
    clearTimeout(_deckSearchTimer);
    return;
  }
  clearTimeout(_deckAcTimer);
  _deckAcTimer = setTimeout(async () => {
    const qLow = q.toLowerCase();

    // Local collection names first (up to 10)
    const localNames = [...new Set(
      _ownershipCollection().filter(c => c.name.toLowerCase().includes(qLow)).map(c => c.name)
    )].slice(0, 10);
    const localSet = new Set(localNames.map(n => n.toLowerCase()));

    // Local oracle DB autocomplete for the rest (up to 10 more) — no Scryfall round-trip
    let scryNames = [];
    try {
      const res = await fetch(`/api/cards/autocomplete?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      scryNames = (data.data || [])
        .filter(n => !localSet.has(n.toLowerCase()))
        .slice(0, 10);
    } catch(e) { /* offline — just show local */ }

    _deckAcNames = [...localNames, ...scryNames];
    if (!_deckAcNames.length) { drop.style.display = 'none'; return; }

    _positionDeckAc();
    drop.style.display = 'block';
    // Use data-idx so no string escaping needed in onclick
    drop.innerHTML = _deckAcNames.map((name, i) => {
      const inCollection = localSet.has(name.toLowerCase());
      return `<div class="deck-ac-row${inCollection ? ' deck-ac-row--collection' : ''}" data-idx="${i}">
        <span style="width:6px;height:6px;border-radius:50%;flex-shrink:0;
          background:${inCollection ? 'var(--gold)' : 'transparent'}"></span>
        ${escapeHtml(name)}
      </div>`;
    }).join('');

    // Single delegated listener — replace each time we redraw
    drop.onclick = e => {
      const row = e.target.closest('.deck-ac-row');
      if (!row) return;
      const name = _deckAcNames[+row.dataset.idx];
      if (name) pickDeckSearchName(name);
    };
  }, 180);
}

function pickDeckSearchName(name) {
  const input = document.getElementById('deckSearchInput');
  const drop = document.getElementById('deckSearchAutocomplete');
  if (!input) return;
  input.value = name;
  if (drop) drop.style.display = 'none';
  runDeckSearch(name);
}

// Close autocomplete on outside click
document.addEventListener('click', e => {
  const drop = document.getElementById('deckSearchAutocomplete');
  if (drop && !drop.contains(e.target) && e.target.id !== 'deckSearchInput')
    drop.style.display = 'none';
});

// ── Deck card search: stage 2 card grid ──────────────────────────────────────

let _deckSearchAbort  = null;
let _deckSearchLocal  = []; // cached collection results
let _deckSearchApi    = []; // cached Scryfall results
let _deckSearchRoleFilters = new Set();

function toggleDeckSearchRoleFilter(role, btn) {
  if (_deckSearchRoleFilters.has(role)) _deckSearchRoleFilters.delete(role);
  else _deckSearchRoleFilters.add(role);
  if (btn) btn.classList.toggle('active', _deckSearchRoleFilters.has(role));
  _renderDeckSearchGrid();
}

function _matchesDeckSearchRoleFilters(cardLike, isApi = false) {
  if (!_deckSearchRoleFilters.size) return true;
  const roleSource = isApi
    ? { type: cardLike?.type_line || '', oracleText: cardLike?.oracle_text || '', cmc: cardLike?.cmc || 0 }
    : cardLike;
  const tags = _roleTagsForCard(roleSource);
  return [..._deckSearchRoleFilters].every(f => tags.includes(f));
}

function _cardTile(name, img, inDeck, inCollection, inv, addFn, inMaybeBoard = false, mbAddFn = null, mbAlsoOnDeck = 0, inMatchSb = false, matchSbAddFn = null, inAdds = false) {
  const ownershipOn = isDeckOwnershipEnabled();
  const unavailable = ownershipOn && inCollection && (inv?.available || 0) <= 0 && !inDeck;
  const border = inDeck
    ? '2px solid var(--teal)'
    : inAdds ? '2px solid var(--green)'
    : (inMaybeBoard || inMatchSb) ? '2px solid var(--gold)'
    : (ownershipOn && unavailable) ? '2px solid var(--red)'
    : (ownershipOn && inCollection) ? '2px solid var(--gold)' : '1px solid var(--border)';
  const filter = (ownershipOn && ((!inCollection && !inDeck) || unavailable)) ? 'grayscale(60%) opacity(0.65)' : '';
  return `
    <div class="deck-search-tile" data-add="${addFn}" style="cursor:pointer">
      <div class="deck-search-art" style="aspect-ratio:0.715;overflow:hidden;border-radius:6px;border:${border};
        transition:border-color 0.15s;position:relative">
        ${img
          ? `<img src="${escapeHtml(img)}" class="${imgFadeLoadedCls(img)}" style="width:100%;height:100%;object-fit:cover;${filter}" alt="${escapeHtml(name)}" loading="${imgFadeLoadingAttr(img)}" decoding="async" onload="this.classList.add('loaded');imgFadeSeenMark(this)" onerror="this.classList.add('loaded')">`
          : `<div style="width:100%;height:100%;background:var(--bg3);display:flex;align-items:center;
              justify-content:center;font-size:0.6rem;padding:4px;text-align:center;color:var(--text2)">${escapeHtml(name)}</div>`}
        ${inDeck ? `<div style="position:absolute;bottom:2px;right:2px;background:var(--teal);color:#000;
          font-size:0.5rem;font-weight:700;padding:1px 4px;border-radius:3px">IN DECK</div>` : ''}
        ${inAdds && !inDeck ? `<div style="position:absolute;bottom:2px;right:2px;background:var(--green);color:#000;
          font-size:0.5rem;font-weight:700;padding:1px 4px;border-radius:3px">IN ADDS</div>` : ''}
        ${inMaybeBoard && !inDeck && !inAdds ? `<div style="position:absolute;bottom:2px;right:2px;background:var(--gold);color:#000;
          font-size:0.5rem;font-weight:700;padding:1px 4px;border-radius:3px">IN MB</div>` : ''}
        ${inMatchSb && !inDeck && !inMaybeBoard && !inAdds ? `<div style="position:absolute;bottom:2px;right:2px;background:var(--blue);color:#fff;
          font-size:0.5rem;font-weight:700;padding:1px 4px;border-radius:3px">IN SB</div>` : ''}
        ${ownershipOn && unavailable && !inMaybeBoard && !inMatchSb && !inAdds ? `<div style="position:absolute;bottom:2px;right:2px;background:var(--red);color:#fff;
          font-size:0.5rem;font-weight:700;padding:1px 4px;border-radius:3px">IN OTHER DECKS</div>` : ''}
        ${mbAddFn ? `<button class="deck-search-sb-btn deck-search-mb-btn" data-sb-add="${mbAddFn}" title="Add to maybe board">→ MB</button>` : ''}
        ${matchSbAddFn ? `<button class="deck-search-sb-btn deck-search-match-sb-btn" data-match-sb-add="${matchSbAddFn}" title="Add to sideboard">→ SB</button>` : ''}
      </div>
      <div class="deck-search-name">${escapeHtml(name)}</div>
      ${ownershipOn && inCollection ? `<div class="deck-search-meta" style="color:${unavailable ? 'var(--red)' : 'var(--text3)'}">Owned ${inv.owned} · Used ${inv.usedTotal} · Avail ${inv.available}${inDeck && mbAlsoOnDeck > 0 ? ` · MB ×${mbAlsoOnDeck}` : ''}</div>` : ''}
      ${inDeck && mbAlsoOnDeck > 0 && (!ownershipOn || !inCollection) ? `<div class="deck-search-meta" style="color:var(--gold)">Maybe board ×${mbAlsoOnDeck}</div>` : ''}
    </div>`;
}

function _renderDeckSearchGrid() {
  const el = document.getElementById('deckSearchResults');
  if (!el || (!_deckSearchLocal.length && !_deckSearchApi.length)) return;

  const deck = getActiveDeck();
  const inDeckNames = new Set((deck?.cards || []).map(c => c.name.toLowerCase()));
  const inMaybeBoardNames = new Set(_deckMaybeBoard(deck).map(c => c.name.toLowerCase()));
  const inMatchSbNames = new Set(_deckMatchSideboard(deck).map(c => c.name.toLowerCase()));
  const sbEnabled = _deckMatchSideboardEnabled(deck);
  const swapsOn = _deckSwapsEnabled(deck);
  const inAddsNames = swapsOn
    ? new Set(_deckPlannedAdds(deck).map(c => c.name.toLowerCase()))
    : new Set();
  const collectionByScryId = {};
  _ownershipCollection().forEach(c => { if (c.scryfallId) collectionByScryId[c.scryfallId] = c; });

  const localHtml = _deckSearchLocal
    .filter(c => _matchesDeckSearchRoleFilters(c, false))
    .map(c => {
    const inDeck = inDeckNames.has(c.name.toLowerCase());
    const inMb = inMaybeBoardNames.has(c.name.toLowerCase());
    const inSb = sbEnabled && inMatchSbNames.has(c.name.toLowerCase());
    const inv = getInventoryBreakdown(c, deck?.id || null);
    const mbAlso = inDeck ? _maybeBoardQtyForCardName(deck, c.name) : 0;
    const mbAddFn = `addToSideboard:${c.uid}`;
    const matchSbAddFn = sbEnabled ? `addToMatchSideboard:${c.uid}` : null;
    const inAdds = swapsOn && inAddsNames.has(c.name.toLowerCase());
    return _cardTile(c.name, c.image, inDeck, true, inv, `addToDeck:${c.uid}`, inMb, mbAddFn, mbAlso, inSb, matchSbAddFn, inAdds);
  }).join('');

  const apiHtml = _deckSearchApi
    .filter(c => _matchesDeckSearchRoleFilters(c, true))
    .map(c => {
    const img = c.image_uris?.small || c.card_faces?.[0]?.image_uris?.small;
    const inDeck = inDeckNames.has(c.name.toLowerCase());
    const inMb = inMaybeBoardNames.has(c.name.toLowerCase());
    const inSb = sbEnabled && inMatchSbNames.has(c.name.toLowerCase());
    const owned = collectionByScryId[c.id];
    const inv = owned ? getInventoryBreakdown(owned, deck?.id || null) : null;
    const addFn = owned ? `addToDeck:${owned.uid}` : `addScryfall:${c.id}`;
    const mbAddFn = owned ? `addToSideboard:${owned.uid}` : `addScryfallToSideboard:${c.id}`;
    const matchSbAddFn = sbEnabled
      ? (owned ? `addToMatchSideboard:${owned.uid}` : `addScryfallToMatchSideboard:${c.id}`)
      : null;
    const mbAlso = inDeck ? _maybeBoardQtyForCardName(deck, c.name) : 0;
    const inAdds = swapsOn && inAddsNames.has(c.name.toLowerCase());
    return _cardTile(c.name, img, inDeck, !!owned, inv, addFn, inMb, mbAddFn, mbAlso, inSb, matchSbAddFn, inAdds);
  }).join('');

  el.innerHTML = (localHtml + apiHtml) ||
    '<div style="grid-column:1/-1;padding:8px;font-size:0.8rem;color:var(--text3)">No cards found</div>';

  // Delegated click — no string escaping needed
  el.onclick = e => {
    const matchSbBtn = e.target.closest('[data-match-sb-add]');
    if (matchSbBtn) {
      const [type, id] = matchSbBtn.dataset.matchSbAdd.split(':');
      if (type === 'addToMatchSideboard') addToMatchSideboard(id);
      else if (type === 'addScryfallToMatchSideboard') addScryfallCardToMatchSideboard(id);
      return;
    }
    const sbBtn = e.target.closest('[data-sb-add]');
    if (sbBtn) {
      const [type, id] = sbBtn.dataset.sbAdd.split(':');
      if (type === 'addToSideboard') addToSideboard(id);
      else if (type === 'addScryfallToSideboard') addScryfallCardToSideboard(id);
      return;
    }
    const tile = e.target.closest('.deck-search-tile');
    if (!tile) return;
    const [type, id] = tile.dataset.add.split(':');
    if (type === 'addToDeck') addToDeck(id);
    else if (type === 'addScryfall') addScryfallCardToDeck(id);
  };
  el.onpointerdown = _deckSearchTilePointerDown;
}

async function runDeckSearch(q) {
  q = (q || '').trim();
  const el = document.getElementById('deckSearchResults');
  const drop = document.getElementById('deckSearchAutocomplete');
  if (drop) drop.style.display = 'none';
  if (!el) {
    _deckSearchLocal = []; _deckSearchApi = [];
    return;
  }
  if (!q || q.length < 2) {
    _deckSearchLocal = []; _deckSearchApi = [];
    el.innerHTML = ''; return;
  }

  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (_useOwnerCollectionForOwnership() && deck && typeof loadDeckOwnerCollectionLookup === 'function') {
    await loadDeckOwnerCollectionLookup(deck);
  }

  // Cancel stale request
  if (_deckSearchAbort) _deckSearchAbort.abort();
  _deckSearchAbort = new AbortController();
  const signal = _deckSearchAbort.signal;

  el.innerHTML = '<div style="grid-column:1/-1;padding:8px;font-size:0.8rem;color:var(--text3)">Searching…</div>';

  // Collection matches — one entry per unique card name
  const qLow = q.toLowerCase();
  const localByName = {};
  _ownershipCollection().forEach(c => {
    if (c.name.toLowerCase().includes(qLow) && !localByName[c.name])
      localByName[c.name] = c;
  });
  _deckSearchLocal = Object.values(localByName).slice(0, 16);
  const localIds = new Set(_deckSearchLocal.map(c => c.scryfallId));
  _deckSearchApi = [];

  _renderDeckSearchGrid();
  if (!_deckSearchLocal.length)
    el.innerHTML = '<div style="grid-column:1/-1;padding:8px;font-size:0.8rem;color:var(--text3)">Searching…</div>';

  try {
    // Try local DB first (exact name → /api/scryfall/search fast-path, then local oracle search).
    // Only fall back to Scryfall if local DB has no results (e.g. DB not imported yet).
    let apiCards = await searchCards(`!"${q}" -is:extra`, signal);
    if (!apiCards.length) {
      // Local oracle search via the DB-backed endpoint
      const localRes = await fetch(`/api/cards/search?q=${encodeURIComponent(q)}&limit=20`, signal ? { signal } : undefined);
      if (localRes.ok) {
        const localData = await localRes.json();
        apiCards = localData.data || [];
      }
    }
    if (!apiCards.length) apiCards = await searchCards(`${q} -is:extra`, signal);
    _deckSearchApi = apiCards.filter(c => !localIds.has(c.id)).slice(0, 20);
    _renderDeckSearchGrid();
  } catch(e) {
    if (e.name === 'AbortError') return;
  }
}

async function addScryfallCardToDeck(scryfallId) {
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _ownershipCollection();
  let card = window.Ownership?.preferredOwnedPrinting
    ? window.Ownership.preferredOwnedPrinting(pool, scryfallId)
    : (pool.find(c => c.scryfallId === scryfallId && !c.foil) || pool.find(c => c.scryfallId === scryfallId));
  if (!card) {
    const sc = await fetchCardById(scryfallId);
    if (!sc) { showNotif('Failed to fetch card', true); return; }
    card = cardToEntry(sc, 0);
  }
  const existing = findDeckCardSlot(deck, card);
  if (existing) { existing.qty++; recordDeckEvent('qty_change', existing); }
  else { const c = { ...card, uid: getCardInventoryKey(card), qty: 1 }; _applyGlobalCustomTagsToCard(c); deck.cards.push(c); recordDeckEvent('add', c); }
  saveActiveDeck(deck); renderActiveDeck(); _renderDeckSearchGrid(); showNotif('Added ' + card.name + ' to deck');
  scheduleEDHRECRefresh();
}

/**
 * Refuse, and say why, when the open deck is not this account's to change.
 *
 * The buttons are already gone on a read-only deck; this is the floor under
 * them — drag, keyboard, voice and the inspector all reach the same handlers,
 * and a viewer must not be able to get at one by any route.
 */
function _requireDeckEdit() {
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) {
    showNotif('This deck is read-only', true);
    return false;
  }
  return true;
}

function addToDeck(uid) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _ownershipCollection();
  const card = window.Ownership?.findByRef
    ? window.Ownership.findByRef(pool, uid)
    : pool.find(c => c.uid === uid);
  if (!card) return;
  const existing = findDeckCardSlot(deck, card);
  if (existing) { existing.qty++; recordDeckEvent('qty_change', existing); }
  else { const c = { ...card, uid: getCardInventoryKey(card), qty: 1 }; _applyGlobalCustomTagsToCard(c); deck.cards.push(c); recordDeckEvent('add', c); }
  saveActiveDeck(deck); renderActiveDeck(); _renderDeckSearchGrid(); showNotif('Added ' + card.name + ' to deck');
  scheduleEDHRECRefresh();
}

function addToDeckFromDetail(id) {
  addToDeck(id); closeCardDetail();
}

function removeFromDeck(uid) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const c = deck.cards.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!c) return;
  if (c.qty > 1) { c.qty--; recordDeckEvent('qty_change', c); }
  else { recordDeckEvent('remove', c); deck.cards = deck.cards.filter(card => card !== c); }
  _removePlannedCutMarkersForCard(deck, c);
  saveActiveDeck(deck); renderActiveDeck();
  scheduleEDHRECRefresh();
}

async function simAddToMaybe(btn, name) {
  btn.disabled = true;
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _ownershipCollection();
  let card = pool.find(c => c.name.toLowerCase() === name.toLowerCase() && !c.foil)
    || pool.find(c => c.name.toLowerCase() === name.toLowerCase());
  if (!card) {
    const sc = await fetchCardByName(name);
    if (!sc) { showNotif('Failed to fetch card', true); btn.disabled = false; return; }
    card = cardToEntry(sc, 0);
  }
  _addCardToDeckZone(deck, card, 'mb', 'maybe board');
  btn.textContent = '✓';
  btn.style.opacity = '0.5';
}

function simRemoveFromDeck(btn, uid) {
  // With Adds & Cuts on, Spicy "−" plans a cut (card stays in the deck) — same
  // model as Suggested Cuts — instead of removing the mainboard copy.
  if (_deckSwapsEnabled()) {
    const deck = getActiveDeck();
    if (!deck) return;
    const card = (deck.cards || []).find(c => getCardInventoryKey(c) === uid || c.uid === uid);
    if (!card) return;
    const key = getCardInventoryKey(card);
    const beforeQty = _plannedCutQtyForDeckSlot(_deckPlannedCuts(deck), key);
    markPlannedCut(uid);
    const afterQty = _plannedCutQtyForDeckSlot(_deckPlannedCuts(deck), key);
    if (afterQty > beforeQty) btn.closest('.sim-chip')?.remove();
    return;
  }
  removeFromDeck(uid);
  btn.closest('.sim-chip')?.remove();
}

function adjustDeckCardQtyByUid(uid, delta) {
  const deck = getActiveDeck();
  if (!deck) return;
  const card = deck.cards.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  if (delta > 0) {
    card.qty = (card.qty || 0) + delta;
    recordDeckEvent('qty_change', card);
  } else if ((card.qty || 1) > 1) {
    card.qty += delta;
    recordDeckEvent('qty_change', card);
    if (typeof _pruneStalePlannedCuts === 'function') _pruneStalePlannedCuts(deck);
  } else {
    recordDeckEvent('remove', card);
    deck.cards = deck.cards.filter(c => c !== card);
    _removePlannedCutMarkersForCard(deck, card);
  }
  saveActiveDeck(deck);
  renderActiveDeck();
  scheduleEDHRECRefresh();
  if (typeof _patchCardDetailDeckQty === 'function') _patchCardDetailDeckQty(uid);
}

// ── Maybe board (deck.maybeboard) & match sideboard (deck.sideboard) ─────────

function findMaybeBoardCardSlot(deck, card) {
  const key = getCardInventoryKey(card);
  return _deckMaybeBoard(deck).find(c => getCardInventoryKey(c) === key);
}

function findMatchSideboardCardSlot(deck, card) {
  const key = getCardInventoryKey(card);
  return _deckMatchSideboard(deck).find(c => getCardInventoryKey(c) === key);
}

function findSideboardCardSlot(deck, card) {
  return findMaybeBoardCardSlot(deck, card);
}

function _deckZonePool(deck, zone) {
  if (zone === 'sb') return _deckMatchSideboard(deck);
  if (zone === 'mb') return _deckMaybeBoard(deck);
  if (zone === 'add') return _deckPlannedAdds(deck);
  if (zone === 'cut') return _deckPlannedCuts(deck);
  return deck.cards || [];
}

function _findDeckZoneSlot(deck, zone, card) {
  const key = getCardInventoryKey(card);
  return _deckZonePool(deck, zone).find(c => _deckZoneSlotMatches(c, card) || getCardInventoryKey(c) === key);
}

/** When tagging a collection card to a deck (TAG TO DECK), mirror one copy in that deck’s maybe board. */
function syncDeckSideboardForCollectionTag(deckId, collectionCard, tagged) {
  const deck = decks.find(d => d.id === deckId);
  if (!deck || !collectionCard) return;
  _ensureDeckZones(deck);
  const pool = _deckMaybeBoard(deck);
  const key = getCardInventoryKey(collectionCard);
  const slotIdx = pool.findIndex(
    c => getCardInventoryKey(c) === key || c.uid === collectionCard.uid
  );

  if (tagged) {
    if (slotIdx >= 0) pool[slotIdx].qty = (pool[slotIdx].qty || 0) + 1;
    else pool.push({ ...collectionCard, uid: key, qty: 1 });
    recordDeckEvent('add_sb', collectionCard, null, deckId);
  } else {
    if (slotIdx < 0) return;
    const row = pool[slotIdx];
    const snap = { ...row };
    if ((row.qty || 1) > 1) row.qty -= 1;
    else pool.splice(slotIdx, 1);
    recordDeckEvent('remove_sb', snap, null, deckId);
  }
}

function _addCardToDeckZone(deck, card, zone, notifyLabel) {
  const pool = _deckZonePool(deck, zone);
  const planning = _deckZoneIsPlanning(zone); // planning zones don't write deck history
  const existing = _findDeckZoneSlot(deck, zone, card);
  if (existing) { existing.qty++; if (!planning) recordDeckEvent('qty_change_sb', existing); }
  else {
    const c = { ...card, uid: getCardInventoryKey(card), qty: 1 };
    delete c._plannedAdd;
    pool.push(c);
    if (!planning) recordDeckEvent('add_sb', c);
  }
  saveActiveDeck(deck, planning ? { planningOnly: true } : undefined);
  renderActiveDeck();
  showNotif('Added ' + card.name + ' to ' + notifyLabel);
}

function addToSideboard(uid) {
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _ownershipCollection();
  const card = window.Ownership?.findByRef
    ? window.Ownership.findByRef(pool, uid)
    : pool.find(c => c.uid === uid);
  if (!card) return;
  _addCardToDeckZone(deck, card, 'mb', 'maybe board');
}

async function addScryfallCardToSideboard(scryfallId) {
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _ownershipCollection();
  let card = window.Ownership?.preferredOwnedPrinting
    ? window.Ownership.preferredOwnedPrinting(pool, scryfallId)
    : (pool.find(c => c.scryfallId === scryfallId && !c.foil) || pool.find(c => c.scryfallId === scryfallId));
  if (!card) {
    const sc = await fetchCardById(scryfallId);
    if (!sc) { showNotif('Failed to fetch card', true); return; }
    card = cardToEntry(sc, 0);
  }
  _addCardToDeckZone(deck, card, 'mb', 'maybe board');
  _renderDeckSearchGrid();
}

function addToMatchSideboard(uid) {
  const deck = getActiveDeck();
  if (!deck || !_deckMatchSideboardEnabled(deck)) return;
  const pool = _ownershipCollection();
  const card = window.Ownership?.findByRef
    ? window.Ownership.findByRef(pool, uid)
    : pool.find(c => c.uid === uid);
  if (!card) return;
  _addCardToDeckZone(deck, card, 'sb', 'sideboard');
}

async function addScryfallCardToMatchSideboard(scryfallId) {
  const deck = getActiveDeck();
  if (!deck || !_deckMatchSideboardEnabled(deck)) return;
  const pool = _ownershipCollection();
  let card = window.Ownership?.preferredOwnedPrinting
    ? window.Ownership.preferredOwnedPrinting(pool, scryfallId)
    : (pool.find(c => c.scryfallId === scryfallId && !c.foil) || pool.find(c => c.scryfallId === scryfallId));
  if (!card) {
    const sc = await fetchCardById(scryfallId);
    if (!sc) { showNotif('Failed to fetch card', true); return; }
    card = cardToEntry(sc, 0);
  }
  _addCardToDeckZone(deck, card, 'sb', 'sideboard');
  _renderDeckSearchGrid();
}

function toggleDeckCardFoil(uid, zone) {
  const deck = getActiveDeck();
  if (!deck) return;
  const cards = zone === 'sb' ? _deckMatchSideboard(deck) : zone === 'mb' ? _deckMaybeBoard(deck) : deck.cards;
  const card = cards.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  card.foil = !card.foil;
  if (card.scryfallId) card.uid = card.scryfallId + (card.foil ? '_f' : '_n');
  saveActiveDeck(deck);
  renderActiveDeck();
}

function _removeFromDeckZone(deck, uid, zone) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const pool = _deckZonePool(deck, zone);
  const planning = _deckZoneIsPlanning(zone);
  const c = pool.find(card => getCardInventoryKey(card) === uid || card.uid === uid);
  if (!c) return;
  if (c.qty > 1) { c.qty--; if (!planning) recordDeckEvent('qty_change_sb', c); }
  else { if (!planning) recordDeckEvent('remove_sb', c); const i = pool.indexOf(c); if (i >= 0) pool.splice(i, 1); }
  if (planning) _flagClearedPlanningIfEmpty(deck);
  saveActiveDeck(deck, planning ? { planningOnly: true } : undefined);
  renderActiveDeck();
}

function removeFromSideboard(uid) { _removeFromDeckZone(getActiveDeck(), uid, 'mb'); }
function removeFromMatchSideboard(uid) { _removeFromDeckZone(getActiveDeck(), uid, 'sb'); }
function removeFromPlannedAdds(uid) { _removeFromDeckZone(getActiveDeck(), uid, 'add'); }
function removeFromPlannedCuts(uid) { _removeFromDeckZone(getActiveDeck(), uid, 'cut'); }

function _adjustDeckZoneQtyByUid(uid, delta, zone) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _deckZonePool(deck, zone);
  const planning = _deckZoneIsPlanning(zone);
  const card = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  if (delta > 0 && zone === 'cut') {
    // Can't plan to cut more copies than the deck actually holds
    const deckQty = (deck.cards || [])
      .filter(c => getCardInventoryKey(c) === getCardInventoryKey(card))
      .reduce((s, c) => s + (c.qty || 1), 0);
    if ((card.qty || 1) + delta > deckQty) return;
  }
  if (delta > 0) {
    card.qty = (card.qty || 0) + delta;
    if (!planning) recordDeckEvent('qty_change_sb', card);
  } else if ((card.qty || 1) > 1) {
    card.qty += delta;
    if (!planning) recordDeckEvent('qty_change_sb', card);
  } else {
    if (!planning) recordDeckEvent('remove_sb', card);
    const i = pool.indexOf(card);
    if (i >= 0) pool.splice(i, 1);
  }
  if (planning) _flagClearedPlanningIfEmpty(deck);
  saveActiveDeck(deck, planning ? { planningOnly: true } : undefined);
  renderActiveDeck();
  if (typeof _patchCardDetailDeckQty === 'function') _patchCardDetailDeckQty(uid);
}

function adjustSideboardCardQtyByUid(uid, delta) { _adjustDeckZoneQtyByUid(uid, delta, 'mb'); }
function adjustMatchSideboardCardQtyByUid(uid, delta) { _adjustDeckZoneQtyByUid(uid, delta, 'sb'); }
function adjustPlannedAddQtyByUid(uid, delta) { _adjustDeckZoneQtyByUid(uid, delta, 'add'); }
function adjustPlannedCutQtyByUid(uid, delta) { _adjustDeckZoneQtyByUid(uid, delta, 'cut'); }

function _moveMainToDeckZone(uid, zone, label) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  if (zone === 'sb' && !_deckMatchSideboardEnabled(deck)) return;
  if (zone === 'add' && !_deckSwapsEnabled()) return;
  const card = deck.cards.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  if (zone === 'add' && card.isCommander) {
    showNotif("The commander can't be moved to adds", true);
    return;
  }
  const snapshot = { ...card };
  if (card.qty > 1) card.qty--; else deck.cards = deck.cards.filter(c => c !== card);
  if (zone === 'add') {
    const existingAdd = _findDeckZoneSlot(deck, 'add', snapshot);
    if (existingAdd) existingAdd.qty = (Number(existingAdd.qty) || 1) + 1;
    else {
      const c = { ...snapshot, uid: getCardInventoryKey(snapshot), qty: 1 };
      delete c._plannedAdd;
      _deckPlannedAdds(deck).push(c);
    }
    _flagClearedPlanningIfEmpty(deck);
  } else {
    const findSlot = zone === 'sb' ? findMatchSideboardCardSlot : findMaybeBoardCardSlot;
    const existing = findSlot(deck, snapshot);
    if (existing) existing.qty++; else _deckZonePool(deck, zone).push({ ...snapshot, qty: 1 });
  }
  _pruneStalePlannedCuts(deck);
  if (zone === 'mb') _syncDeckTagForZoneMove(deck, snapshot, false);
  recordDeckEvent('to_sb', snapshot, zone); // detail = target zone ('mb', 'sb', or 'add')
  saveActiveDeck(deck);
  renderActiveDeck();
  if (zone === 'add') scheduleEDHRECRefresh();
  showNotif(snapshot.name + ' moved to ' + label);
}

/**
 * Deck tags mirror the maybe-board lifecycle: graduating a tagged card to the
 * mainboard clears its tag for this deck; sending it back to the maybe board
 * re-tags it. Tag data lives on the owned collection card (card.deckTags).
 */
function _syncDeckTagForZoneMove(deck, cardLike, nowInMain) {
  if (!deck || !cardLike || typeof collection === 'undefined') return;
  const col = collection.find(c =>
    (cardLike.scryfallId && c.scryfallId === cardLike.scryfallId && !!c.foil === !!cardLike.foil)
    || (cardLike.uid && c.uid === cardLike.uid));
  if (!col) return;
  const tags = col.deckTags || (col.deckTags = []);
  const has = tags.includes(deck.id);
  if (nowInMain && has) {
    tags.splice(tags.indexOf(deck.id), 1);
    save('collection');
  } else if (!nowInMain && !has) {
    tags.push(deck.id);
    save('collection');
  }
}

function moveToSideboard(uid) { _moveMainToDeckZone(uid, 'mb', 'maybe board'); }
function moveToMatchSideboard(uid) { _moveMainToDeckZone(uid, 'sb', 'sideboard'); }
function moveMainToAdds(uid) { _moveMainToDeckZone(uid, 'add', 'planned adds'); }

function moveToMainboard(uid, fromZone = 'mb') {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _deckZonePool(deck, fromZone);
  const card = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  const snapshot = { ...card };
  if (card.qty > 1) card.qty--; else { const i = pool.indexOf(card); if (i >= 0) pool.splice(i, 1); }
  const existingMain = findDeckCardSlot(deck, snapshot);
  if (existingMain) existingMain.qty++; else deck.cards.push({ ...snapshot, qty: 1 });
  if (fromZone === 'mb') _syncDeckTagForZoneMove(deck, snapshot, true);
  recordDeckEvent('to_main', snapshot, fromZone); // detail = source zone ('mb' or 'sb')
  saveActiveDeck(deck);
  renderActiveDeck();
  showNotif(snapshot.name + ' moved to mainboard');
}

const _DECK_ZONE_LABELS = { mb: 'maybe board', sb: 'sideboard', add: 'planned adds', cut: 'planned cuts' };

function moveBetweenDeckZones(uid, fromZone, toZone) {
  const deck = getActiveDeck();
  if (!deck || fromZone === toZone) return;
  if (toZone === 'sb' && !_deckMatchSideboardEnabled(deck)) return;
  if (fromZone !== 'mb' && fromZone !== 'sb') return;
  if (toZone !== 'mb' && toZone !== 'sb') return;
  const fromPool = _deckZonePool(deck, fromZone);
  const card = fromPool.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  const snapshot = { ...card };
  if (card.qty > 1) card.qty--;
  else {
    const i = fromPool.indexOf(card);
    if (i >= 0) fromPool.splice(i, 1);
  }
  const findSlot = toZone === 'sb' ? findMatchSideboardCardSlot : findMaybeBoardCardSlot;
  const existing = findSlot(deck, snapshot);
  if (existing) existing.qty++;
  else _deckZonePool(deck, toZone).push({ ...snapshot, qty: 1 });
  recordDeckEvent('to_sb', snapshot, fromZone + ':' + toZone); // detail = 'fromZone:toZone'
  saveActiveDeck(deck);
  renderActiveDeck();
  showNotif(snapshot.name + ' moved to ' + (_DECK_ZONE_LABELS[toZone] || toZone));
}

// ── Adds & Cuts planning actions ─────────────────────────────────────────────

function _deckMainboardQtyForKey(deck, key) {
  return (deck.cards || [])
    .filter(c => getCardInventoryKey(c) === key)
    .reduce((s, c) => s + (c.qty || 1), 0);
}

function _plannedCutQtyForDeckSlot(pool, cardKey, card) {
  if (!pool?.length) return 0;
  let sum = 0;
  for (const slot of pool) {
    if (cardKey && getCardInventoryKey(slot) === cardKey) sum += (slot.qty || 1);
    else if (card && _deckCardMatchesSlot(slot, card)) sum += (slot.qty || 1);
  }
  return sum;
}

/** Planned cuts that match a mainboard card — deduped, qty-clamped, uid-aligned. */
function _effectivePlannedCuts(deck) {
  const raw = _deckPlannedCuts(deck);
  if (!raw.length) return [];
  const byKey = new Map();
  for (const slot of raw) {
    const main = (deck.cards || []).find(c => !c.isCommander && _deckCardMatchesSlot(slot, c));
    if (!main) continue;
    const key = getCardInventoryKey(main);
    const mainQty = main.qty || 1;
    const addQty = Math.min(slot.qty || 1, mainQty);
    const prev = byKey.get(key);
    const mergedQty = Math.min(mainQty, (prev?.qty || 0) + addQty);
    byKey.set(key, { ...main, uid: key, qty: mergedQty });
  }
  return [...byKey.values()];
}

/** @deprecated alias — use _effectivePlannedCuts */
function _displayPlannedCuts(deck) {
  return _effectivePlannedCuts(deck);
}

/** Drop orphan/duplicate cut markers; realign uids to current mainboard printings. */
function _pruneStalePlannedCuts(deck) {
  if (!_deckPlannedCuts(deck).length) return false;
  const before = JSON.stringify(_deckPlannedCuts(deck));
  deck.cuts = _effectivePlannedCuts(deck);
  return JSON.stringify(deck.cuts) !== before;
}

/** @deprecated — use _pruneStalePlannedCuts */
function _resyncPlannedCutsToMainboard(deck) {
  return _pruneStalePlannedCuts(deck);
}

/** Cut markers whose mainboard card is gone are omitted; clamp qty and re-point to the current printing. */
function _filterPlannedCuts(deck) {
  return _effectivePlannedCuts(deck);
}

/** Persistable prune — only call before apply swaps or an explicit save. */
function _prunePlannedCuts(deck) {
  deck.cuts = _filterPlannedCuts(deck);
}

/** Remove planned-cut markers when a mainboard copy leaves the deck. */
function _removePlannedCutMarkersForCard(deck, card) {
  if (!deck || !card) return false;
  const pool = _deckPlannedCuts(deck);
  if (!pool.length) return false;
  const before = pool.length;
  deck.cuts = pool.filter(slot => !_deckCardMatchesSlot(slot, card));
  if (deck.cuts.length !== before) _flagClearedPlanningIfEmpty(deck);
  return deck.cuts.length !== before;
}

/** Mark one copy of a mainboard card as a planned cut — the card stays in the deck. */
async function markPlannedCut(uid) {
  const deck = getActiveDeck();
  if (!deck || !_deckSwapsEnabled()) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) {
    showNotif('You have view-only access to this deck', true);
    return;
  }
  const card = deck.cards.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  if (card.isCommander) { showNotif("The commander can't be marked as a cut", true); return; }
  const deckQty = _deckMainboardQtyForKey(deck, getCardInventoryKey(card));
  const existing = _findDeckZoneSlot(deck, 'cut', card);
  if (existing) {
    if ((existing.qty || 1) >= deckQty) { showNotif('All copies of ' + card.name + ' are already marked as cuts'); return; }
    existing.qty = (existing.qty || 1) + 1;
  } else {
    _deckPlannedCuts(deck).push({ ...card, uid: getCardInventoryKey(card), qty: 1 });
  }
  try {
    if (typeof saveDeckPlanningNow === 'function') await saveDeckPlanningNow(deck);
    else saveActiveDeck(deck, { planningOnly: true, planningImmediate: true });
  } catch (e) {
    showNotif('Could not save cut — ' + (e?.message || 'server error'), true);
    return;
  }
  renderActiveDeck();
  showNotif(card.name + ' marked as a cut');
}

async function unmarkPlannedCut(uid) {
  const deck = getActiveDeck();
  if (!deck) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) {
    showNotif('You have view-only access to this deck', true);
    return;
  }
  const pool = _deckPlannedCuts(deck);
  const slot = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid
    || _deckCardMatchesSlot(c, deck.cards.find(x => getCardInventoryKey(x) === uid || x.uid === uid)));
  if (!slot) return;
  if ((slot.qty || 1) > 1) slot.qty--;
  else { const i = pool.indexOf(slot); if (i >= 0) pool.splice(i, 1); }
  _flagClearedPlanningIfEmpty(deck);
  try {
    if (typeof saveDeckPlanningNow === 'function') await saveDeckPlanningNow(deck);
    else saveActiveDeck(deck, { planningOnly: true, planningImmediate: true });
  } catch (e) {
    showNotif('Could not save — ' + (e?.message || 'server error'), true);
    return;
  }
  renderActiveDeck();
  showNotif(slot.name + ' kept — cut marker removed');
}

/** Move one copy of a planned add into the deck for real. */
function commitPlannedAdd(uid) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck) return;
  const pool = _deckPlannedAdds(deck);
  const slot = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!slot) return;
  const snap = { ...slot };
  if ((slot.qty || 1) > 1) slot.qty--;
  else { const i = pool.indexOf(slot); if (i >= 0) pool.splice(i, 1); }
  const existing = findDeckCardSlot(deck, snap);
  if (existing) { existing.qty++; recordDeckEvent('qty_change', existing); }
  else {
    const c = { ...snap, uid: getCardInventoryKey(snap), qty: 1 };
    delete c._plannedAdd;
    deck.cards.push(c);
    recordDeckEvent('add', c);
  }
  _flagClearedPlanningIfEmpty(deck);
  saveActiveDeck(deck);
  renderActiveDeck();
  scheduleEDHRECRefresh();
  showNotif(snap.name + ' added to deck');
}

/** Drop a planned add without ever adding it — the suggested-cuts panel offers this
 * when the engine ranks one of the user's own planned adds weakest in the projected
 * build ("don't add this" rather than "remove this"). */
function discardPlannedAdd(uid) {
  const deck = getActiveDeck();
  if (!deck) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) {
    showNotif('You have view-only access to this deck', true);
    return;
  }
  const pool = _deckPlannedAdds(deck);
  const slot = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid || String(c.name || '') === uid);
  if (!slot) return;
  const name = slot.name;
  if ((slot.qty || 1) > 1) slot.qty--;
  else { const i = pool.indexOf(slot); if (i >= 0) pool.splice(i, 1); }
  _flagClearedPlanningIfEmpty(deck);
  saveActiveDeck(deck, { planningOnly: true });
  renderActiveDeck();
  showNotif(name + ' removed from planned adds');
}

/** Remove one planned cut from the deck for real (mirror of commitPlannedAdd). */
function commitPlannedCut(uid) {
  const deck = getActiveDeck();
  if (!deck) return;
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) {
    showNotif('You have view-only access to this deck', true);
    return;
  }
  const pool = _deckPlannedCuts(deck);
  const mainRef = (deck.cards || []).find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  const slot = pool.find(c => getCardInventoryKey(c) === uid || c.uid === uid
    || (mainRef && _deckCardMatchesSlot(c, mainRef)));
  if (!slot) return;
  const snap = { ...slot };
  const cutQty = slot.qty || 1;
  if ((slot.qty || 1) > 1) slot.qty--;
  else { const i = pool.indexOf(slot); if (i >= 0) pool.splice(i, 1); }
  const main = (deck.cards || []).find(c => !c.isCommander && _deckCardMatchesSlot(snap, c));
  if (main) {
    const remaining = (main.qty || 1) - cutQty;
    if (remaining > 0) { main.qty = remaining; recordDeckEvent('qty_change', main); }
    else { recordDeckEvent('remove', main); deck.cards = deck.cards.filter(c => c !== main); }
  }
  _flagClearedPlanningIfEmpty(deck);
  saveActiveDeck(deck);
  renderActiveDeck();
  scheduleEDHRECRefresh();
  showNotif(snap.name + ' removed from deck');
}

/** Move a card between the planned-adds pool and the maybe board / sideboard (no history — planning only). */
function _movePlanningZoneCard(uid, fromZone, toZone) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck || fromZone === toZone) return;
  if ((fromZone === 'add' || toZone === 'add') && !_deckSwapsEnabled()) return;
  if (toZone === 'sb' && !_deckMatchSideboardEnabled(deck)) return;
  const fromPool = _deckZonePool(deck, fromZone);
  const card = fromPool.find(c => getCardInventoryKey(c) === uid || c.uid === uid);
  if (!card) return;
  const snap = { ...card };
  if (card.qty > 1) card.qty--;
  else { const i = fromPool.indexOf(card); if (i >= 0) fromPool.splice(i, 1); }
  const existing = _findDeckZoneSlot(deck, toZone, snap);
  if (existing) existing.qty++;
  else _deckZonePool(deck, toZone).push({ ...snap, qty: 1 });
  if (fromZone === 'add' || toZone === 'add' || fromZone === 'cut' || toZone === 'cut') {
    _flagClearedPlanningIfEmpty(deck);
  }
  const planningOnly = _deckZoneIsPlanning(fromZone) && _deckZoneIsPlanning(toZone);
  saveActiveDeck(deck, planningOnly ? { planningOnly: true } : undefined);
  renderActiveDeck();
  showNotif(snap.name + ' moved to ' + (_DECK_ZONE_LABELS[toZone] || toZone));
}

function addToAdds(uid) {
  if (typeof _requireDeckEdit === 'function' && !_requireDeckEdit()) return;
  const deck = getActiveDeck();
  if (!deck || !_deckSwapsEnabled()) return;
  const pool = _ownershipCollection();
  const card = window.Ownership?.findByRef
    ? window.Ownership.findByRef(pool, uid)
    : pool.find(c => c.uid === uid);
  if (!card) return;
  _addCardToDeckZone(deck, card, 'add', 'planned adds');
}

async function addScryfallCardToAdds(scryfallId) {
  const deck = getActiveDeck();
  if (!deck || !_deckSwapsEnabled()) return;
  const pool = _ownershipCollection();
  let card = window.Ownership?.preferredOwnedPrinting
    ? window.Ownership.preferredOwnedPrinting(pool, scryfallId)
    : (pool.find(c => c.scryfallId === scryfallId && !c.foil) || pool.find(c => c.scryfallId === scryfallId));
  if (!card) {
    const sc = await fetchCardById(scryfallId);
    if (!sc) { showNotif('Failed to fetch card', true); return; }
    card = cardToEntry(sc, 0);
  }
  _addCardToDeckZone(deck, card, 'add', 'planned adds');
  _renderDeckSearchGrid();
}

/** Commit the whole plan: adds go into the deck, cuts come out, both sections clear. */
async function applyDeckSwaps() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared || !_deckSwapsEnabled(deck)) return;
  _prunePlannedCuts(deck);
  const adds = _deckPlannedAdds(deck).slice();
  const cuts = _deckPlannedCuts(deck).slice();
  if (!adds.length && !cuts.length) return;
  const addQty = adds.reduce((s, c) => s + (c.qty || 1), 0);
  const cutQty = cuts.reduce((s, c) => s + (c.qty || 1), 0);
  const parts = [];
  if (addQty) parts.push(`add ${addQty} card${addQty === 1 ? '' : 's'}`);
  if (cutQty) parts.push(`cut ${cutQty} card${cutQty === 1 ? '' : 's'}`);
  const ok = await showConfirmModal({
    title: 'Apply all swaps',
    body: `This will ${parts.join(' and ')} and clear both sections. Apply now?`,
    okLabel: 'Apply',
  });
  if (!ok) return;
  for (const slot of adds) {
    const existing = findDeckCardSlot(deck, slot);
    if (existing) { existing.qty = (existing.qty || 1) + (slot.qty || 1); recordDeckEvent('qty_change', existing); }
    else {
      const c = { ...slot, uid: getCardInventoryKey(slot), qty: slot.qty || 1 };
      delete c._plannedAdd;
      deck.cards.push(c);
      recordDeckEvent('add', c);
    }
  }
  for (const slot of cuts) {
    const key = getCardInventoryKey(slot);
    const main = deck.cards.find(c => getCardInventoryKey(c) === key)
      || deck.cards.find(c => !c.isCommander && (c.name || '').toLowerCase() === (slot.name || '').toLowerCase());
    if (!main || main.isCommander) continue;
    const remaining = (main.qty || 1) - (slot.qty || 1);
    if (remaining > 0) { main.qty = remaining; recordDeckEvent('qty_change', main); }
    else { recordDeckEvent('remove', main); deck.cards = deck.cards.filter(c => c !== main); }
  }
  deck.adds = [];
  deck.cuts = [];
  deck.clearAddsCuts = true;
  saveActiveDeck(deck);
  renderActiveDeck();
  scheduleEDHRECRefresh();
  showNotif(`Swaps applied — ${addQty} in, ${cutQty} out`);
}
window.applyDeckSwaps = applyDeckSwaps;

// ── Adds & Cuts from the card inspector (the only entry point on phones, where zone drag is off) ──

const _SWAP_CUT_ICON = '<svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="4" cy="4.5" r="1.8"/><circle cx="4" cy="11.5" r="1.8"/><path d="M5.6 5.7 13.5 13"/><path d="M5.6 10.3 13.5 3"/></svg>';
const _SWAP_KEEP_ICON = '<svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 5"/></svg>';
const _SWAP_ADD_ICON = '<svg class="tf-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>';

/** Inspector buttons for mainboard zone moves and Adds & Cuts planning. Rendered by _htmlCardDetailPrimaryActionsInner. */
function _htmlCardDetailSwapActionsInner(ctx) {
  const deck = ctx?.activeDeck;
  if (!deck || !_isDeckBuilderMainTabActive()) return '';
  if (typeof canEditActiveDeck === 'function' && !canEditActiveDeck()) return '';
  const card = ctx.card;
  if (!card) return '';
  // The inspector often resolves to the OWNED copy of a card, whose printing (and
  // therefore inventory key) can differ from the deck slot's — common on imported
  // decks. Match by key first, then by name, and act on the resolved slot's key.
  const key = getCardInventoryKey(card);
  const nameKey = String(card.name || '').trim().toLowerCase();
  const findSlot = pool => (pool || []).find(c => getCardInventoryKey(c) === key)
    || (nameKey ? (pool || []).find(c => String(c.name || '').trim().toLowerCase() === nameKey) : null);
  const ref = slot => String(_deckCardDragKey(slot)).replace(/'/g, "\\'");
  const esc = String(ctx.actionUid || key).replace(/'/g, "\\'");
  const inMainAny = findSlot(deck.cards);
  const inMain = inMainAny && !inMainAny.isCommander ? inMainAny : null;
  const inMb = findSlot(_deckMaybeBoard(deck));
  const inSb = _deckMatchSideboardEnabled(deck) ? findSlot(_deckMatchSideboard(deck)) : null;
  const inAdds = findSlot(_deckPlannedAdds(deck));
  const cutSlot = inMain
    ? _findDeckZoneSlot(deck, 'cut', inMain)
    : findSlot(_deckPlannedCuts(deck));
  const cutQty = cutSlot ? (cutSlot.qty || 1) : 0;
  const swapsOn = _deckSwapsEnabled();
  const btns = [];
  if (inMain) {
    btns.push(`<button class="btn btn-outline btn-sm" title="Move this card from the mainboard to the maybe board" onclick="moveToMaybeboardFromDetail('${ref(inMain)}')">&rarr; MB</button>`);
    // Already marked as a cut: the useful action is making the cut, not moving
    // the card to the adds pile. It leaves the collection alone either way.
    if (swapsOn && cutQty > 0) {
      btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--red);border-color:var(--red)" title="Cut this card from the deck now — your collection is untouched" onclick="commitPlannedCutFromDetail('${ref(cutSlot || inMain)}')">${_SWAP_CUT_ICON} Cut from deck</button>`);
    } else if (swapsOn) {
      btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Move this card from the mainboard to planned adds" onclick="moveMainToAddsFromDetail('${ref(inMain)}')">${_SWAP_ADD_ICON} Adds</button>`);
    }
  }
  if (!swapsOn) return btns.join('\n               ');
  if (inMain) {
    if (cutQty < (inMain.qty || 1)) {
      btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--red);border-color:var(--red)" title="Plan to cut this card — it stays in the deck until you cut it or apply all swaps" onclick="markPlannedCutFromDetail('${ref(inMain)}')">${_SWAP_CUT_ICON} Cut</button>`);
    }
    if (cutQty > 0) {
      // (No "Cut from deck" here — Remove covers taking the card out.)
      btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Remove the cut marker — the card stays in the deck" onclick="unmarkPlannedCutFromDetail('${ref(cutSlot || inMain)}')">${_SWAP_KEEP_ICON} Keep</button>`);
    }
  }
  if (cutSlot && !inMain) {
    btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--red);border-color:var(--red)" title="Remove this cut marker" onclick="unmarkPlannedCutFromDetail('${ref(cutSlot)}')">${_SWAP_KEEP_ICON} Clear cut marker</button>`);
  }
  if (inMb) btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Move from the maybe board to planned adds" onclick="movePoolToAddsFromDetail('${ref(inMb)}','mb')">${_SWAP_ADD_ICON} To Adds</button>`);
  if (inSb) btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Move from the sideboard to planned adds" onclick="movePoolToAddsFromDetail('${ref(inSb)}','sb')">${_SWAP_ADD_ICON} To Adds</button>`);
  if (inAdds) {
    btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Move into the deck now" onclick="commitPlannedAddFromDetail('${ref(inAdds)}')">${_SWAP_ADD_ICON} Adds → Main</button>`);
    // (No "Remove from Adds" — the Remove button covers it.)
  } else if (!inMainAny && !inMb && !inSb) {
    btns.push(`<button class="btn btn-outline btn-sm" style="color:var(--green);border-color:var(--green)" title="Plan to add this card — commit from Adds when ready, or apply all swaps" onclick="addToAddsFromDetail('${esc}')">${_SWAP_ADD_ICON} To Adds</button>`);
  }
  return btns.join('\n               ');
}

/** True when the inspector's card sits in the open deck's planned adds — the
 *  "Adds → Main" button covers adding it, so "+ Add to Deck" is redundant. */
function cardDetailIsPlannedAdd(ctx) {
  const deck = ctx?.activeDeck;
  const card = ctx?.card;
  if (!deck || !card || typeof _deckPlannedAdds !== 'function') return false;
  if (!_isDeckBuilderMainTabActive()) return false;
  const key = getCardInventoryKey(card);
  const nameKey = String(card.name || '').trim().toLowerCase();
  return (_deckPlannedAdds(deck) || []).some(c => getCardInventoryKey(c) === key
    || (nameKey && String(c.name || '').trim().toLowerCase() === nameKey));
}

function _refreshCardDetailAfterSwapAction(uid) {
  if (document.getElementById('cardDetailModal')?.classList.contains('open')) openCardDetail(uid, 'deck');
}

function commitPlannedCutFromDetail(uid) { commitPlannedCut(uid); _refreshCardDetailAfterSwapAction(uid); }
function markPlannedCutFromDetail(uid) { markPlannedCut(uid); _refreshCardDetailAfterSwapAction(uid); }
function unmarkPlannedCutFromDetail(uid) { unmarkPlannedCut(uid); _refreshCardDetailAfterSwapAction(uid); }
function moveToMaybeboardFromDetail(uid) { moveToSideboard(uid); _refreshCardDetailAfterSwapAction(uid); }
function moveMainToAddsFromDetail(uid) { moveMainToAdds(uid); _refreshCardDetailAfterSwapAction(uid); }
function movePoolToAddsFromDetail(uid, fromZone) { _movePlanningZoneCard(uid, fromZone, 'add'); _refreshCardDetailAfterSwapAction(uid); }
function commitPlannedAddFromDetail(uid) { commitPlannedAdd(uid); _refreshCardDetailAfterSwapAction(uid); }

/** "To Adds" for a card that isn't in the deck yet — owned copy preferred, Scryfall fallback. */
async function addToAddsFromDetail(ref) {
  const deck = getActiveDeck();
  if (!deck || !_deckSwapsEnabled()) return;
  const pool = _ownershipCollection();
  let card = window.Ownership?.findByRef
    ? window.Ownership.findByRef(pool, ref)
    : pool.find(c => c.uid === ref);
  if (!card) {
    const sid = String(ref).replace(/_[nf]$/, '');
    const sc = await fetchCardById(sid);
    if (!sc) { showNotif('Failed to fetch card', true); return; }
    card = cardToEntry(sc, 0);
  }
  _addCardToDeckZone(deck, card, 'add', 'planned adds');
  _refreshCardDetailAfterSwapAction(ref);
}

async function deleteDeck() {
  if (activeDeckIsShared) return;
  const ok = await showConfirmModal({
    title: 'Delete Deck',
    body: 'Delete this deck? This cannot be undone.',
    okLabel: 'Delete',
    okClass: 'btn-danger',
  });
  if (!ok) return;
  const deckId = activeDeckId;
  decks = decks.filter(d => d.id !== deckId);
  activeDeckId = null;
  activeDeckIsShared = false;
  localStorage.removeItem('mtg_active_deck_id');
  if (typeof dropDeckShadow === 'function') dropDeckShadow(deckId);
  // Keep the offline cache in step or a cache-first boot resurrects the deck.
  if (typeof cacheSet === 'function') cacheSet('decks', decks).catch(() => {});
  renderDecks();
  // Explicit server delete — deck removal no longer rides on the bulk snapshot
  // PUT, so retry a few times before giving up (a blip used to be retried
  // indefinitely by the dirty-flag machinery).
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await apiDelete('/decks/' + deckId);
      return;
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  showNotif('Could not delete the deck on the server — it may reappear after a reload. (' + (lastErr?.message || 'server error') + ')', true);
}

function changeActiveDeckFormat() {
  openChangeDeckFormatModal();
}

async function renameActiveDeck() {
  if (activeDeckIsShared) return;
  const deck = getActiveDeck();
  if (!deck) return;

  const nextName = await showPromptModal({
    title: 'Rename Deck',
    body: 'Enter a new name for this deck.',
    defaultValue: deck.name || '',
    placeholder: 'Deck name',
    okLabel: 'Save',
  });
  if (nextName === null) return;
  const trimmed = nextName.trim();
  if (!trimmed) {
    showNotif('Deck name cannot be empty', true);
    return;
  }
  if (trimmed === deck.name) return;

  deck.name = trimmed.slice(0, 80);
  saveActiveDeck(deck);
  renderDecks();
  showNotif(`Renamed deck to "${deck.name}"`);
}

function _isWithinColorIdentity(card, commanderCISet) {
  const ci = Array.isArray(card?.colorIdentity) ? card.colorIdentity : [];
  return ci.every(c => commanderCISet.has(c));
}

function _cardRoles(card) {
  const roles = new Set();
  const t = String(card.type || '').toLowerCase();
  const txt = String(card.oracleText || '').toLowerCase();
  if (t.includes('land')) {
    roles.add('land');
    return roles; // Lands should only ever be lands.
  }
  if (
    txt.includes('add {') ||
    txt.includes('create a treasure') ||
    txt.includes('search your library for a basic land') ||
    txt.includes('search your library for a land card') ||
    txt.includes('put a land card from your hand onto the battlefield')
  ) roles.add('ramp');
  if (
    txt.includes('draw a card') ||
    txt.includes('draw two cards') ||
    txt.includes('draw three cards') ||
    txt.includes('whenever you draw') ||
    txt.includes('exile the top card') && txt.includes('you may play')
  ) roles.add('draw');
  if (
    txt.includes('counter target spell') ||
    txt.includes('counter target')
  ) roles.add('counter');
  if (
    txt.includes('destroy target') ||
    txt.includes('exile target') ||
    txt.includes('return target') && txt.includes('to its owner') ||
    txt.includes('target creature gets -') ||
    txt.includes('fight target')
  ) roles.add('removal');
  if (
    txt.includes('destroy all') ||
    txt.includes('exile all') ||
    txt.includes('each creature gets -') ||
    txt.includes('each other creature gets -')
  ) roles.add('wipe');
  if (
    txt.includes('hexproof') ||
    txt.includes('indestructible') ||
    txt.includes('phase out') ||
    txt.includes('protection from')
  ) roles.add('protection');
  if (
    txt.includes('return target') && txt.includes('from your graveyard') ||
    txt.includes('from your graveyard to your hand') ||
    txt.includes('from your graveyard to the battlefield')
  ) roles.add('recursion');
  if (
    txt.includes('search your library for a card') ||
    txt.includes('search your library for an') ||
    txt.includes('search your library for a ')
  ) roles.add('tutor');
  return roles;
}

function _hasMainNonLandRole(roles) {
  return ['ramp', 'draw', 'removal', 'wipe', 'protection', 'recursion', 'tutor', 'counter']
    .some(r => roles.has(r));
}

function _effectiveCmc(card) {
  return (card?.customCmc != null && Number.isFinite(card.customCmc)) ? card.customCmc : (card?.cmc || 0);
}

function _isLandDeckCard(card) {
  const typeLine = String(card?.type || card?.typeLine || card?.type_line || '').toLowerCase();
  if (typeLine.includes('land')) return true;
  const faces = Array.isArray(card?.cardFaces)
    ? card.cardFaces
    : (Array.isArray(card?.card_faces) ? card.card_faces : []);
  return faces.some(f => String(f?.type || f?.type_line || '').toLowerCase().includes('land'));
}

function _roleTagsForCard(card) {
  const tags = [];
  if (_isLandDeckCard(card)) tags.push('Land'); // Always first when present.
  if (card?.isCommander) tags.push('Commander');
  const raw = (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(card) : null)
    || card?.oracleId
    || _scryOracleByPrintId.get(card?.scryfallId || '')
    || '';
  const oracleId = raw && _isUuidLike(String(raw)) ? String(raw).toLowerCase() : '';
  if (oracleId && _scryTagsByOracleId.has(oracleId)) {
    tags.push(...(_scryTagsByOracleId.get(oracleId) || []));
  }
  const demoted = (typeof demoteRampTutorLabels === 'function')
    ? demoteRampTutorLabels([...new Set(tags)])
    : [...new Set(tags)];
  return _applyTagOverrides(oracleId, demoted);
}

function syncDeckCardAutoRoleTags(card) {
  const existing = Array.isArray(card.customTags) ? card.customTags.slice() : [];
  const manual = existing.filter(t => _isUserMyTag(t));
  const same = existing.length === manual.length && existing.every((t, i) => t === manual[i]);
  if (same) return false;
  card.customTags = manual;
  return true;
}

function syncDeckAutoRoleTags(deck) {
  if (!deck || !Array.isArray(deck.cards)) return false;
  let changed = false;
  deck.cards.forEach(card => {
    if (syncDeckCardAutoRoleTags(card)) changed = true;
  });
  return changed;
}

function _cardMetadataLooksComplete(card) {
  if (!card) return false;
  const hasType = !!(card?.type || card?.typeLine || card?.type_line) || _isLandDeckCard(card);
  const oid = typeof resolveCardOracleId === 'function' ? resolveCardOracleId(card) : card?.oracleId;
  if (!oid || !hasType) return false;
  if (_isLandDeckCard(card)) return true;
  const cmc = typeof resolveCardCmc === 'function' ? resolveCardCmc(card) : (card?.cmc || 0);
  return cmc > 0;
}

async function _resolveOracleIdForCard(card) {
  if (!card) return null;
  if (card.oracleId && _isUuidLike(card.oracleId) && _cardMetadataLooksComplete(card)) {
    return card.oracleId;
  }
  if (card.oracleId && !_isUuidLike(card.oracleId)) card.oracleId = null;

  const rawSid = String(card.scryfallId || '').trim().toLowerCase();
  const sidFromUid = String(card.uid || '').trim().toLowerCase().replace(/_(n|f)$/i, '');
  const sidCandidate = [rawSid, sidFromUid].find(v => _isUuidLike(v)) || '';
  const cacheKey = sidCandidate || rawSid || sidFromUid;
  if (cacheKey) {
    const cached = _scryOracleByPrintId.get(cacheKey);
    if (cached !== undefined) return cached || null;
  }
  try {
    let sc = null;
    let byOwnPrinting = false;
    if (sidCandidate) {
      sc = await fetchCardById(sidCandidate);
      byOwnPrinting = !!sc;
    }
    if (!sc && card.set && card.number) {
      sc = await fetchCard(card.set, card.number);
    }
    if (!sc && card.name) {
      sc = await fetchCardByName(card.name);
    }
    const oid = (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(sc) : sc?.oracle_id) || null;
    if (sidCandidate) _scryOracleByPrintId.set(sidCandidate, oid);
    if (cacheKey && cacheKey !== sidCandidate) _scryOracleByPrintId.set(cacheKey, oid);
    if (sc) {
      // This is an ORACLE lookup — we want the text, type and cmc. When the card already knows
      // which printing it is and we asked by that id, the answer must not be allowed to move it
      // to another printing: a card-id lookup can come back carrying a representative printing's
      // art and set, which would swap the art under a printing the user deliberately chose.
      const keepPrinting = (byOwnPrinting && (card.imageLarge || card.image))
        ? { image: card.image, imageLarge: card.imageLarge, set: card.set, setName: card.setName, number: card.number, rarity: card.rarity }
        : null;
      if (typeof applyEntryMetadataToCard === 'function' && typeof cardToEntry === 'function') {
        applyEntryMetadataToCard(card, cardToEntry(sc, card.qty || 1));
        if (keepPrinting) Object.assign(card, keepPrinting);
      } else if (typeof ensureCardMetadata === 'function') {
        ensureCardMetadata({ ...card, ...sc, card_faces: sc?.card_faces, cardFaces: card.cardFaces });
      }
      if (sc.id) {
        card.scryfallId = sc.id;
        if (!card.uid || /^[0-9a-f-]{36}_(n|f)$/i.test(String(card.uid || ''))) {
          card.uid = sc.id + (card.foil ? '_f' : '_n');
        }
      }
    }
    if (oid) card.oracleId = oid;
    return oid || (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(card) : card.oracleId) || null;
  } catch (_) {
    if (cacheKey) _scryOracleByPrintId.set(cacheKey, null);
    if (sidCandidate && sidCandidate !== cacheKey) _scryOracleByPrintId.set(sidCandidate, null);
    return null;
  }
}

/** Live Scryfall o:tag queries — used only when refreshing a deck with `{ liveFallback: true }`. */
async function _fetchScryfallTagsForOracle(oracleId) {
  if (!oracleId) return [];
  if (_scryTagsByOracleId.has(oracleId)) return _scryTagsByOracleId.get(oracleId) || [];
  if (_scryTagInflight.has(oracleId)) {
    try { return await _scryTagInflight.get(oracleId); } catch (_) { return []; }
  }
  const inflight = (async () => {
    const hits = [];
    for (const spec of SCRYFALL_AUTO_TAGS) {
      const label = spec.label;
      try {
        const q = `oracleid:${oracleId} ${spec.query || `otag:${spec.otag}`}`;
        const cards = await searchCards(q);
        if ((cards || []).some(c => c.oracle_id === oracleId)) hits.push(label);
      } catch (_) {}
    }
    _scryTagsByOracleId.set(oracleId, hits);
    return hits;
  })();
  _scryTagInflight.set(oracleId, inflight);
  try {
    return await inflight;
  } finally {
    _scryTagInflight.delete(oracleId);
  }
}

// Batch live fallback: 36 requests total (one per tag) instead of 36 per card.
async function _fetchScryfallTagsBatch(missingOids) {
  if (!missingOids.length) return;
  const tagMap = new Map(missingOids.map(oid => [oid, []]));
  const CHUNK = 50; // keep URLs within safe length limits
  for (let i = 0; i < missingOids.length; i += CHUNK) {
    const chunk = missingOids.slice(i, i + CHUNK);
    const oidFilter = '(' + chunk.map(id => `oracleid:${id}`).join(' or ') + ')';
    for (const spec of SCRYFALL_AUTO_TAGS) {
      try {
        const tagFilter = spec.query || `otag:${spec.otag}`;
        const cards = await searchCards(`${oidFilter} ${tagFilter}`);
        for (const c of cards || []) {
          if (c.oracle_id && tagMap.has(c.oracle_id)) {
            tagMap.get(c.oracle_id).push(spec.label);
          }
        }
      } catch (_) {}
    }
  }
  for (const [oid, tags] of tagMap) {
    _scryTagsByOracleId.set(oid, tags);
  }
}

/**
 * Oracle tags do not change between two looks at the same deck, but every id in
 * the deck went to the server on every refresh — so reopening a deck paid a full
 * round trip for an answer already in hand. Only unknown ids are asked for now;
 * forceRefreshDeckScryfallTags empties the cache first, so it still re-asks.
 */
async function _fetchScryfallTagsForDeckOracleIds(oracleIds) {
  const ids = [...new Set((oracleIds || []).filter(_isUuidLike))];
  const out = new Map();
  if (!ids.length) return out;
  for (const oid of ids) {
    if (_scryTagsByOracleId.has(oid)) out.set(oid, _scryTagsByOracleId.get(oid));
  }
  const missing = ids.filter(oid => !_scryTagsByOracleId.has(oid));
  if (!missing.length) return out;
  try {
    const r = await apiPostJson('/scryfall/tags/batch', {
      oracleIds: missing,
      schemaVersion: _SCRY_TAG_SCHEMA_VERSION,
    });
    const byOid = r?.tagsByOracleId || {};
    missing.forEach(oid => {
      if (!Object.prototype.hasOwnProperty.call(byOid, oid)) return;
      const arr = Array.isArray(byOid[oid]) ? byOid[oid].filter(Boolean) : [];
      out.set(oid, arr);
      _scryTagsByOracleId.set(oid, arr);
    });
  } catch (_) {
    // DB lookup unavailable; keep existing in-memory cache as fallback.
  }
  return out;
}

function _oracleIdFromCardLocal(card) {
  if (!card) return null;
  const resolved = typeof resolveCardOracleId === 'function' ? resolveCardOracleId(card) : null;
  if (resolved && _isUuidLike(String(resolved))) return String(resolved).toLowerCase();
  if (card.oracleId && _isUuidLike(card.oracleId)) return card.oracleId;
  const rawSid = String(card.scryfallId || '').trim().toLowerCase();
  const sidFromUid = String(card.uid || '').trim().toLowerCase().replace(/_(n|f)$/i, '');
  const cacheKey = [rawSid, sidFromUid].find(v => _isUuidLike(v)) || '';
  return cacheKey ? (_scryOracleByPrintId.get(cacheKey) || null) : null;
}

function _deckCardNeedsMetadataHydrate(card) {
  if (!card) return false;
  if (typeof ensureCardMetadata === 'function') ensureCardMetadata(card);
  const oid = typeof resolveCardOracleId === 'function' ? resolveCardOracleId(card) : card.oracleId;
  if (!oid) return !!(card.scryfallId || (card.set && card.number));
  if (_isLandDeckCard(card)) return false;
  const cmc = typeof resolveCardCmc === 'function' ? resolveCardCmc(card) : (card.cmc || 0);
  const mana = typeof resolveCardManaCost === 'function' ? resolveCardManaCost(card) : (card.mana || '');
  return cmc <= 0 || !String(mana || '').trim() || !(Array.isArray(card.cardFaces) && card.cardFaces.length);
}

async function _hydrateDeckCardMetadata(deck) {
  if (!deck || activeDeckIsShared) return false;
  let changed = false;
  const cards = _deckAllZoneCards(deck).filter(_deckCardNeedsMetadataHydrate);
  for (const c of cards) {
    const before = JSON.stringify({
      cmc: c.cmc, mana: c.mana, oracleId: c.oracleId, type: c.type,
    });
    await _resolveOracleIdForCard(c);
    if (typeof ensureCardMetadata === 'function') ensureCardMetadata(c);
    const after = JSON.stringify({
      cmc: c.cmc, mana: c.mana, oracleId: c.oracleId, type: c.type,
    });
    if (before !== after) changed = true;
  }
  if (changed) saveActiveDeck(deck);
  return changed;
}

let _deckMetadataHydrateTimer = null;
function _scheduleDeckMetadataHydrate(deck) {
  if (!deck || activeDeckIsShared) return;
  if (_deckMetadataHydrateTimer) clearTimeout(_deckMetadataHydrateTimer);
  _deckMetadataHydrateTimer = setTimeout(() => {
    _deckMetadataHydrateTimer = null;
    _hydrateDeckCardMetadata(deck)
      .then(changed => {
        if (!changed || deck.id !== activeDeckId) return;
        renderDeckList(deck);
        renderManaCostProfile(deck);
        renderManaCurve(deck);
        renderProbabilityChart(deck);
        renderCommanderGameplan(deck);
      })
      .catch(() => {});
  }, 120);
}

function _printIdForCard(card) {
  const rawSid = String(card?.scryfallId || '').trim().toLowerCase();
  const sidFromUid = String(card?.uid || '').trim().toLowerCase().replace(/_(n|f)$/i, '');
  return [rawSid, sidFromUid].find(v => _isUuidLike(v)) || '';
}

async function _refreshDeckScryfallTags(deck) {
  if (!deck || !Array.isArray(deck.cards)) return;
  // Planned adds render as ghost copies inside the tag groups, so they need
  // oracle ids + Scryfall tags resolved just like mainboard cards.
  const cards = [...deck.cards, ...(Array.isArray(deck.adds) ? deck.adds : [])];
  if (!cards.length) return;
  const oidByCard = new Map();

  // Snapshot the role-tag badge each card currently paints. The badge comes from
  // caches we fill below (oracle id + Scryfall tags), and a plain spell gaining a
  // tag like "Card Draw" doesn't flip `changed` (that only tracks synced auto-role
  // customTags). Late-resolving printings (e.g. special full-art) therefore render
  // once with a cold cache and never repaint — so diff the badge to force a redraw.
  const _badgeSig = (c) => {
    try { const r = _roleTagsForCard(c); return (r && r.length) ? r[0] : ''; }
    catch (_) { return ''; }
  };
  const beforeBadges = deckTagBadgesEnabled ? cards.map(_badgeSig) : null;

  // 1) Resolve everything we already know locally — no network at all.
  const unresolved = [];
  for (const c of cards) {
    const oid = _oracleIdFromCardLocal(c);
    if (oid) oidByCard.set(c, oid);
    else unresolved.push(c);
  }

  // 2) Bulk-resolve the rest by scryfall id in 75-per-request batches. The old
  //    path resolved each card with its own Scryfall round-trip, run serially —
  //    shared-deck cards carry no local oracleId, so a full deck stalled for
  //    tens of seconds with every card stuck under "Untagged" until clicked.
  if (unresolved.length && typeof fetchAllCardsByScryfallIds === 'function') {
    const ids = [...new Set(unresolved.map(_printIdForCard).filter(Boolean))];
    if (ids.length) {
      try {
        const fetched = await fetchAllCardsByScryfallIds(ids);
        const oidBySid = new Map();
        for (const sc of fetched || []) {
          const oid = (typeof resolveCardOracleId === 'function' ? resolveCardOracleId(sc) : null) || sc?.oracle_id;
          if (sc?.id && oid && _isUuidLike(String(oid))) {
            const sid = String(sc.id).toLowerCase();
            const lc = String(oid).toLowerCase();
            oidBySid.set(sid, lc);
            _scryOracleByPrintId.set(sid, lc);
          }
        }
        for (const c of unresolved) {
          const oid = oidBySid.get(_printIdForCard(c));
          if (!oid) continue;
          if (!c.oracleId || !_isUuidLike(c.oracleId)) c.oracleId = oid;
          oidByCard.set(c, oid);
        }
      } catch (_) {}
    }
  }

  // 3) Last-resort serial fallback for the few cards with no usable scryfall id.
  for (const c of cards) {
    if (oidByCard.has(c)) continue;
    let oid = null;
    try { oid = await _resolveOracleIdForCard(c); } catch (_) {}
    if (oid) oidByCard.set(c, oid);
  }

  const resolvedOids = [...oidByCard.values()];
  const batchTags = await _fetchScryfallTagsForDeckOracleIds(resolvedOids);

  for (const c of cards) {
    const oid = oidByCard.get(c);
    if (oid && !batchTags.has(oid)) _scryTagsByOracleId.set(oid, []);
  }

  // Shared decks: populate the tag cache + re-render only — never mutate/persist
  // someone else's deck (syncDeckAutoRoleTags is a no-op we must skip here).
  const changed = !activeDeckIsShared && syncDeckAutoRoleTags(deck);
  if (changed) saveActiveDeck(deck);
  const badgesChanged = beforeBadges
    ? cards.some((c, i) => _badgeSig(c) !== beforeBadges[i])
    : false;
  if (deck.id === activeDeckId) {
    if (changed || badgesChanged || _isTagGroupByMode(deckGroupBy)) renderDeckList(deck);
    if (changed) {
      renderManaCostProfile(deck);
      renderManaCurve(deck);
    }
    if (_deckCardTagPickerTarget) renderDeckCardTagPicker();
    renderProbabilityChart(deck);
    renderCommanderGameplan(deck);
  }
}

function _scheduleDeckScryfallTagRefresh(deck) {
  // Run for shared decks too: the refresh only fetches Scryfall tags into the
  // in-memory cache and re-renders. It does not persist (see _refreshDeckScryfallTags),
  // so grouping by default tags works on decks shared with the user.
  if (!deck) return;
  _scrySyncDecks.add(deck.id);
  if (_scryRefreshTimer) clearTimeout(_scryRefreshTimer);
  _scryRefreshTimer = setTimeout(() => {
    _scryRefreshTimer = null;
    _refreshDeckScryfallTags(deck)
      .catch(() => {})
      // The timer is shared, so a burst of schedules collapses into one run.
      // Clearing only this deck's id left every superseded one in the set.
      .finally(() => { _scrySyncDecks.clear(); });
  }, 90);
}

async function forceRefreshDeckScryfallTags() {
  const deck = getActiveDeck();
  if (!deck || activeDeckIsShared) return;
  // Clear only the tag cache so the DB is re-queried; oracle IDs are stable and don't need clearing.
  (deck.cards || []).forEach(c => {
    if (c?.oracleId) _scryTagsByOracleId.delete(c.oracleId);
  });
  _scrySyncDecks.add(deck.id);
  try {
    await _refreshDeckScryfallTags(deck);
    showNotif('Scryfall tags refreshed');
  } catch (e) {
    // Was swallowed entirely, so a throw in the trailing re-render looked
    // identical to a tag fetch failure and left nothing to diagnose.
    console.error('Refresh tags failed:', e);
    showNotif('Could not refresh Scryfall tags', true);
  } finally {
    _scrySyncDecks.delete(deck.id);
  }
}

async function _runScryfallImport(mode = 'full') {
  const btnIds = ['settingsImportScryDbBtn', 'settingsImportScryCardsBtn', 'settingsImportScryTagsBtn'];
  const baseLabelById = new Map();
  let progressTimer = null;
  let importFinished = false;
  let importRequestInFlight = false;
  const endpointByMode = {
    full: '/admin/scryfall/import-oracle',
    cards: '/admin/scryfall/import-oracle-cards',
    tags: '/admin/scryfall/rebuild-tags',
  };
  const endpoint = endpointByMode[mode] || endpointByMode.full;
  const modeLabel = mode === 'cards' ? 'Cards' : mode === 'tags' ? 'Tags' : 'Full';
  const setImportBtnState = (text, disabled) => {
    btnIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (!baseLabelById.has(id)) baseLabelById.set(id, el.textContent.trim() || 'Rebuild Scryfall (Full)');
      if (typeof text === 'string') el.textContent = text;
      if (disabled) el.setAttribute('disabled', 'disabled');
      else el.removeAttribute('disabled');
    });
  };
  const restoreImportBtns = () => {
    btnIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.removeAttribute('disabled');
      el.textContent = baseLabelById.get(id) || 'Rebuild Scryfall (Full)';
    });
  };
  const pollProgress = async () => {
    try {
      const s = await apiFetch('/admin/scryfall/import-status');
      const p = s?.activeImport || {};
      if (p?.running) {
        const imported = Number(p.importedRows || 0);
        const total = Number(p.totalOracleRows || 0);
        const tagged = Number(p.taggedRows || 0);
        const totalQueries = Number(p.totalQueries || 0);
        const completedQueries = Number(p.completedQueries || 0);
        const phase = String(p.phase || '').toLowerCase();
        if (phase === 'building-tag-map') {
          setImportBtnState(`Building Tag Map ${completedQueries.toLocaleString()}${totalQueries ? `/${totalQueries.toLocaleString()}` : ''}…`, true);
        } else if (phase === 'writing-tag-rows') {
          const tagTotal = Number(p.totalTagRows || 0);
          setImportBtnState(`Importing Tags ${tagged.toLocaleString()}${tagTotal ? `/${tagTotal.toLocaleString()}` : ''}…`, true);
        } else if (phase === 'downloading-bulk') {
          setImportBtnState('Downloading Oracle Bulk…', true);
        } else {
          setImportBtnState(`Importing Cards ${imported.toLocaleString()}${total ? `/${total.toLocaleString()}` : ''}…`, true);
        }
      } else if (!importFinished && importRequestInFlight) {
        setImportBtnState(`${modeLabel} import running…`, true);
      }
    } catch (_) {
      if (!importFinished && importRequestInFlight) {
        setImportBtnState(`${modeLabel} import running…`, true);
      }
    }
  };
  try {
    setImportBtnState(`Starting ${modeLabel} import…`, true);
    // POST returns 202 immediately — import runs in background on the server.
    // Poll import-status until running: false to get final counts.
    await apiPostJson(endpoint, { schemaVersion: _SCRY_TAG_SCHEMA_VERSION });
    importRequestInFlight = false;
    progressTimer = setInterval(pollProgress, 1200);
    // Wait for the background job to finish
    await new Promise((resolve, reject) => {
      const check = setInterval(async () => {
        try {
          const s = await apiFetch('/admin/scryfall/import-status');
          const p = s?.activeImport || {};
          if (!p.running) {
            clearInterval(check);
            if (p.phase === 'failed') reject(new Error(p.error || 'Import failed'));
            else resolve(p);
          }
        } catch (e) { clearInterval(check); reject(e); }
      }, 1500);
    }).then(p => {
      _scryTagsByOracleId.clear();
      _scryOracleByPrintId.clear();
      showNotif(`Scryfall ${modeLabel} complete (${Number(p.importedRows || 0).toLocaleString()} oracle rows, ${Number(p.taggedRows || 0).toLocaleString()} tag rows)`);
    });
  } catch (e) {
    importRequestInFlight = false;
    const msg = String(e?.message || 'Scryfall DB import failed');
    showNotif(msg, true);
  } finally {
    importFinished = true;
    if (progressTimer) clearInterval(progressTimer);
    restoreImportBtns();
  }
}

async function importScryfallOracleDb() {
  return _runScryfallImport('full');
}

async function importScryfallOracleCards() {
  return _runScryfallImport('cards');
}

async function rebuildScryfallAutoTags() {
  return _runScryfallImport('tags');
}

// Admin: build/refresh the scanner's perceptual-hash fingerprint DB (image recognition).
// Spawns scripts/build-print-fingerprints.js on the server; this can take 30–60 min for a cold
// full build (~90k card images), then reloads the in-memory index automatically. Resumable, so a
// re-run only fetches new/changed printings.
async function buildScannerFingerprints() {
  const btnId = 'settingsBuildFpBtn';
  const base = 'Build Card Fingerprints (Scanner)';
  const setBtn = (text, disabled) => {
    const el = document.getElementById(btnId);
    if (!el) return;
    if (typeof text === 'string') el.textContent = text;
    if (disabled) el.setAttribute('disabled', 'disabled');
    else el.removeAttribute('disabled');
  };
  let timer = null;
  try {
    setBtn('Starting fingerprint build…', true);
    await apiPostJson('/admin/fingerprints/rebuild', {}); // 202 — runs in the background on the server
    timer = setInterval(async () => {
      try {
        const s = await apiFetch('/admin/fingerprints/status');
        const b = s?.build || {};
        if (b.running) {
          const line = String(b.lastLine || '').replace(/\s+/g, ' ').trim().slice(0, 52);
          setBtn(line ? `Building… ${line}` : 'Building fingerprints…', true);
        }
      } catch (_) {}
    }, 1500);
    const final = await new Promise((resolve, reject) => {
      const check = setInterval(async () => {
        try {
          const s = await apiFetch('/admin/fingerprints/status');
          const b = s?.build || {};
          if (!b.running) {
            clearInterval(check);
            if (b.exitCode != null && b.exitCode !== 0) reject(new Error(b.lastLine || `build exited (${b.exitCode})`));
            else resolve(s);
          }
        } catch (e) { clearInterval(check); reject(e); }
      }, 2500);
    });
    showNotif(`Scanner fingerprints ready — ${Number(final?.dbCount || 0).toLocaleString()} printings indexed`);
  } catch (e) {
    showNotif(String(e?.message || 'Fingerprint build failed'), true);
  } finally {
    if (timer) clearInterval(timer);
    setBtn(base, false);
  }
}

// (Skeleton deck builder removed.)

let _edhrecAbort = null;
let _edhrecRefreshTimer = null;
let _ownedSuggestionCandidates = null;
/** EDHREC panel: `'nonlands'` (default) or `'lands'` — applied as Scryfall `-t:land` / `t:land`. */
let _edhrecLandFilter = 'nonlands';

/** Completed Scryfall search results by full query string (LRU). Revisit = instant; grouping uses live deck/collection. */
let _edhrecSearchCache = new Map();
const _EDHREC_SEARCH_CACHE_MAX = 28;

function _edhrecSearchCacheSet(query, cards) {
  if (_edhrecSearchCache.has(query)) _edhrecSearchCache.delete(query);
  _edhrecSearchCache.set(query, cards);
  while (_edhrecSearchCache.size > _EDHREC_SEARCH_CACHE_MAX) {
    const k = _edhrecSearchCache.keys().next().value;
    _edhrecSearchCache.delete(k);
  }
}

/** Debounced refresh when the theme `<select>` changes — avoids stacked requests against the server’s ~100ms Scryfall spacing. */
function scheduleEDHRECThemeRefresh() {
  scheduleEDHRECRefresh(220);
}

function setEdhrecLandFilter(mode) {
  const next = mode === 'lands' ? 'lands' : 'nonlands';
  if (_edhrecLandFilter === next) return;
  _edhrecLandFilter = next;
  document.querySelectorAll('.edhrec-land-toggle button[data-edhrec-land]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-edhrec-land') === _edhrecLandFilter);
  });
  scheduleEDHRECRefresh(0);
}

// Debounced refresh of the Suggested Adds panel (formerly EDHREC suggestions). Wired into every
// deck-mutation path, so adds stay in sync as cards are added/removed.
function scheduleEDHRECRefresh(delay = 16) {
  if (!activeDeckId) return;
  if (_edhrecRefreshTimer) clearTimeout(_edhrecRefreshTimer);
  _edhrecRefreshTimer = setTimeout(() => {
    _edhrecRefreshTimer = null;
    const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
    if (deck) _renderAddSuggestions(deck);
  }, delay);
}

function setVersionPickerFiltersVisible(visible) {
  const display = visible ? '' : 'none';
  ['versionFilterAll', 'versionFilterOwned', 'versionFilterUnowned'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = display;
  });
}

function addOwnedRecommendation(cardName) {
  const deck = getActiveDeck();
  if (!deck) return;
  const candidates = _ownershipCollection()
    .filter(c => (c.name || '').toLowerCase() === String(cardName || '').toLowerCase())
    .filter(c => getInventoryBreakdown(c, deck.id).available > 0);

  if (!candidates.length) {
    showNotif(`No available owned copies of ${cardName}`, true);
    return;
  }
  if (candidates.length === 1) {
    addToDeck(candidates[0].uid);
    return;
  }
  openOwnedRecommendationPicker(cardName, candidates);
}

/** Suggested-add "+ Add" when Adds & Cuts is on — plan the add instead of adding to the deck. */
function addOwnedRecommendationToAdds(cardName) {
  const deck = getActiveDeck();
  if (!deck || !_deckSwapsEnabled(deck)) return;
  const candidates = _ownershipCollection()
    .filter(c => (c.name || '').toLowerCase() === String(cardName || '').toLowerCase())
    .filter(c => getInventoryBreakdown(c, deck.id).available > 0);
  if (!candidates.length) {
    showNotif(`No available owned copies of ${cardName}`, true);
    return;
  }
  // Planning doesn't need printing precision — take the first available copy.
  addToAdds(candidates[0].uid);
}

function openOwnedRecommendationPicker(cardName, candidates) {
  _ownedSuggestionCandidates = candidates;
  document.getElementById('versionPickerTitle').textContent = `${cardName} — Choose Owned Version`;
  setVersionPickerFiltersVisible(false);
  const countEl = document.getElementById('versionPickerCount');
  if (countEl) countEl.textContent = `${candidates.length} available version${candidates.length === 1 ? '' : 's'}`;
  const el = document.getElementById('versionPickerResults');
  el.innerHTML = candidates.map((card, idx) => {
    const img = card.imageLarge || card.image || '';
    const inv = getInventoryBreakdown(card);
    const deckAllocs = getDeckAllocationsForCard(card)
      .map(d => `${d.deckName} (${d.qty})`)
      .join(', ');
    const setName = _escapeVersionPickerText(card.setName || card.set || '');
    const setCode = _escapeVersionPickerText((card.set || '').toUpperCase());
    const num = _escapeVersionPickerText(card.number || '');
    return `
      <div class="version-tile" data-owned-idx="${idx}">
        <div class="version-tile-img-wrap">
          ${img
            ? `<img src="${escapeHtml(img)}" loading="lazy" alt="${_escapeVersionPickerText(card.name)}">`
            : `<div class="version-tile-placeholder">${setCode || 'CARD'}</div>`}
        </div>
        ${_versionPickerPriceHtmlFromCollection(card)}
        <div class="version-tile-meta">${setName}</div>
        <div class="version-tile-meta-sub">${setCode} #${num}</div>
        <div class="version-tile-foil">${card.foil ? 'Foil' : 'Non-foil'}</div>
        <div class="version-tile-owned is-owned">Owned ${inv.owned} · Used ${inv.usedTotal} · Avail ${inv.available}</div>
        ${deckAllocs ? `<div class="version-tile-meta-sub">Used in: ${_escapeVersionPickerText(deckAllocs)}</div>` : ''}
      </div>
    `;
  }).join('');
  el.onclick = e => {
    const tile = e.target.closest('.version-tile');
    if (!tile) return;
    const card = _ownedSuggestionCandidates?.[+tile.dataset.ownedIdx];
    if (!card?.uid) return;
    closeVersionPicker();
    addToDeck(card.uid);
  };
  document.getElementById('versionPickerModal').classList.add('open');
}

// ── Conditional-keyword suggestion gate (CR 702 keyword abilities / 207.2c ability words) ──
// A suggested card that carries a keyword ability or ability word with a condition is only
// shown when the deck already has at least CK_REQUIRED_ENABLERS cards that can satisfy that
// condition. Data comes from /api/conditional-keywords (the mtg_conditional_keywords table).
const CK_REQUIRED_ENABLERS = 15;
let _ckMap = null;          // Map<lowercased term, {term, category, metricKey, condition}>
let _ckLoadPromise = null;

function _ckEnsureLoaded() {
  if (_ckMap) return Promise.resolve(_ckMap);
  if (_ckLoadPromise) return _ckLoadPromise;
  _ckLoadPromise = fetch('/api/conditional-keywords')
    .then(r => r.json())
    .then(d => {
      const m = new Map();
      (d.terms || []).forEach(r => m.set(String(r.term).toLowerCase(), {
        term: r.term, category: r.category, metricKey: r.metric_key, condition: r.condition,
      }));
      _ckMap = m;
      return m;
    })
    .catch(() => { _ckMap = new Map(); return _ckMap; });
  return _ckLoadPromise;
}

function _ckEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// metric_key → predicate(normalizedDeckCard, ctx): does this deck card satisfy the condition?
// Predicates lean on type line (always present) and the app's role tags (Self-Mill, Ramp, etc.).
const _CK_PRED = {
  instant_sorcery_count:    (n) => n.type.includes('instant') || n.type.includes('sorcery') || n.tags.has('copy'),
  noncreature_spell_count:  (n) => !n.type.includes('land') && !n.type.includes('creature'),
  cheap_spell_count:        (n) => !n.type.includes('land') && n.cmc <= 2,
  cast_from_non_hand_count: (n) => n.tags.has('graveyard cast') || n.tags.has('recursion') || n.tags.has('reanimate'),
  targeted_spell_count:     (n) => (n.type.includes('instant') || n.type.includes('sorcery') || n.type.includes('aura')) && (n.tags.has('pump') || n.tags.has('protection') || n.tags.has('combat trick') || n.tags.has('removal')),
  artifact_count:           (n) => n.type.includes('artifact'),
  enchantment_count:        (n) => n.type.includes('enchantment'),
  creature_count:           (n) => n.type.includes('creature'),
  creature_power4_count:    (n) => n.type.includes('creature') && (isNaN(n.power) || n.power >= 4),
  total_creature_power:     (n) => n.type.includes('creature'),
  token_makers:             (n) => n.tags.has('token maker') || n.tags.has('treasure'),
  tribal_count:             (n, ctx) => n.type.includes('creature') && (!ctx.tribes.length || ctx.tribes.some(t => n.subtypes.includes(t))),
  land_count:               (n) => n.type.includes('land'),
  basic_land_type_sources:  (n) => n.type.includes('land'),
  // Genuine graveyard fillers only: effects that put YOUR cards into YOUR graveyard.
  // Excludes recursion/reanimation (those use the graveyard) and Mill (usually opponent-facing).
  graveyard_fillers:        (n) => n.tags.has('self-mill') || n.tags.has('discard') || n.tags.has('sac outlet'),
  graveyard_creature_payload: (n) => n.type.includes('creature'),
  graveyard_spell_payload:  (n) => n.type.includes('instant') || n.type.includes('sorcery'),
  discard_outlets:          (n) => n.tags.has('discard') || n.tags.has('wheel'),
  sac_outlets:              (n) => n.tags.has('sac outlet') || n.tags.has('sac synergy') || n.tags.has('death trigger'),
  lifegain_sources:         (n) => n.tags.has('lifegain') || n.tags.has('drain'),
  aggro_attackers:          (n) => n.type.includes('creature'),
  evasive_creatures:        (n) => n.type.includes('creature') && n.tags.has('evasion'),
  tapped_creature_enablers: (n) => n.type.includes('creature'),
  ramp_sources:             (n) => n.tags.has('ramp'),
  big_x_payoffs:            (n) => n.tags.has('ramp'),
  counters_matter:          (n) => n.type.includes('creature'),
  poison_payoffs:           (n) => n.type.includes('creature'),
  speed_enablers:           (n) => n.type.includes('creature'),
  empty_hand_enablers:      (n) => !n.type.includes('land') && n.cmc <= 2,
};
// Conditions that aren't a "15 cards" count (format/board state) — never used to suppress.
const _CK_EXEMPT_KEYS = new Set([
  'always', 'multiplayer', 'commander_present', 'single_color_pip_bias',
  'multiple_copies', 'low_life_payoffs', 'color_count',
]);

function _ckTagSet(dc) {
  let tags;
  if (typeof _probTagsOnCard === 'function') {
    try { tags = _probTagsOnCard(dc); } catch (_) { /* fall through */ }
  }
  if (!tags) tags = [...(dc.roleTags || []), ...(dc.customTags || [])];
  return new Set(tags.map(t => String(t).toLowerCase()));
}

function _ckNorm(dc) {
  const type = String(dc.type || dc.typeLine || dc.type_line || '').toLowerCase();
  const subtypes = type.includes('—') ? type.split('—')[1].trim().split(/\s+/).filter(Boolean) : [];
  const cmc = dc.cmc != null ? dc.cmc : (dc.mv != null ? dc.mv : 99);
  return { type, subtypes, tags: _ckTagSet(dc), cmc, power: parseInt(dc.power, 10), qty: dc.qty || 1 };
}

// Creature subtypes on the candidate, used as the "tribe" for tribal conditions.
function _ckCandidateTribes(card) {
  const tl = String(card.type_line || card.type || (card.card_faces && card.card_faces[0]?.type_line) || '').toLowerCase();
  if (!tl.includes('creature') || !tl.includes('—')) return [];
  return tl.split('—')[1].trim().split(/\s+/).filter(Boolean);
}

// Which conditional terms does this candidate card carry?
function _ckTermsOnCandidate(card) {
  if (!_ckMap || !_ckMap.size) return [];
  const kw = new Set((card.keywords || []).map(k => String(k).toLowerCase()));
  let oracle = String(card.oracle_text || '');
  if (!oracle && Array.isArray(card.card_faces)) oracle = card.card_faces.map(f => f.oracle_text || '').join('\n');
  oracle = oracle.toLowerCase();
  const out = [];
  for (const [key, info] of _ckMap) {
    let has = false;
    if (kw.has(key)) {
      has = true;
    } else if (oracle) {
      if (info.category === 'ability_word') {
        // Ability words read as "Magecraft —" at the start of an ability line.
        has = new RegExp('(^|\\n|\\u2022|•)\\s*' + _ckEsc(key) + '\\s*[\\u2014\\-]').test(oracle);
      } else if (!Array.isArray(card.keywords)) {
        // Keyword ability on a card that didn't ship a keywords[] array (local-DB fast path).
        has = new RegExp('(^|\\n|\\()' + _ckEsc(key) + '(\\b|\\u2014)').test(oracle);
      }
    }
    if (has) out.push(info);
  }
  return out;
}

// Decide whether a candidate may be suggested into `deck`.
// Returns { ok, failures:[{term, metricKey, have, need, condition}] }.
function _ckEvaluateCandidate(card, deck) {
  if (!_ckMap || !_ckMap.size) return { ok: true, failures: [] };
  const terms = _ckTermsOnCandidate(card);
  if (!terms.length) return { ok: true, failures: [] };
  const deckCards = (deck && deck.cards) || [];
  if (!deckCards.length) return { ok: true, failures: [] }; // no deck context → don't suppress
  const ctx = { tribes: _ckCandidateTribes(card) };
  const norm = deckCards.filter(dc => !dc.isCommander).map(_ckNorm);
  const failures = [];
  const seen = new Set();
  for (const info of terms) {
    const mk = info.metricKey;
    if (!mk || _CK_EXEMPT_KEYS.has(mk) || seen.has(mk)) continue;
    const pred = _CK_PRED[mk];
    if (!pred) continue;
    seen.add(mk);
    let have = 0;
    for (const n of norm) { if (pred(n, ctx)) have += n.qty; }
    if (have < CK_REQUIRED_ENABLERS) {
      failures.push({ term: info.term, metricKey: mk, have, need: CK_REQUIRED_ENABLERS, condition: info.condition });
    }
  }
  return { ok: failures.length === 0, failures };
}

// Split a candidate list into { kept, hidden:[{name, failures}] }.
function _ckFilterCandidates(cards, deck) {
  if (!_ckMap || !_ckMap.size || !Array.isArray(cards)) return { kept: cards || [], hidden: [] };
  const kept = [], hidden = [];
  for (const c of cards) {
    const r = _ckEvaluateCandidate(c, deck);
    if (r.ok) kept.push(c);
    else hidden.push({ name: c.name, failures: r.failures });
  }
  return { kept, hidden };
}

// A small "N hidden" footer explaining why conditional cards were withheld.
function _ckHiddenNote(hidden) {
  if (!hidden || !hidden.length) return '';
  const f0 = hidden[0].failures[0];
  const eg = f0 ? escapeHtml(` e.g. ${hidden[0].name}: needs ${f0.need} for ${f0.term}, deck has ${f0.have}`) : '';
  const tip = hidden.map(h => {
    const parts = h.failures.map(f => `${f.term} (${f.have}/${f.need})`).join(', ');
    return `${h.name} — ${parts}`;
  }).join('&#10;').replace(/"/g, '&quot;');
  return `<div title="${tip}" style="padding:6px 10px;font-size:0.7rem;color:var(--text3);border-top:1px solid var(--border);background:var(--bg3)">
    ${hidden.length} suggestion${hidden.length !== 1 ? 's' : ''} hidden — deck lacks ${CK_REQUIRED_ENABLERS} cards to satisfy a conditional keyword.${eg ? `<br><span style="opacity:0.8">${eg}</span>` : ''}
  </div>`;
}

function _paintEdhrecRecsPanel(el, deck, cards) {
  const _ckRes = _ckFilterCandidates(cards, deck);
  cards = _ckRes.kept;
  if (!cards.length) {
    el.innerHTML = _ckRes.hidden.length
      ? `<div style="padding:1.5rem;text-align:center;color:var(--text3);font-size:0.85rem">No suggestions met the conditional-keyword requirement</div>${_ckHiddenNote(_ckRes.hidden)}`
      : '<div style="padding:1.5rem;text-align:center;color:var(--text3);font-size:0.85rem">No suggestions found</div>';
    return;
  }

  const ownershipColl = _ownershipCollection();
  const ownedById = {};
  const ownedByName = {};
  ownershipColl.forEach(c => {
    if (c.scryfallId) ownedById[c.scryfallId] = c;
    const key = (c.name || '').toLowerCase();
    if (key && !ownedByName[key]) ownedByName[key] = c;
  });
  const inDeckIds = new Set(deck?.cards.map(c => c.scryfallId) || []);
  const inDeckNames = new Set(deck?.cards.map(c => c.name.toLowerCase()) || []);

  const getOwned = c => ownedById[c.id] || ownedByName[c.name.toLowerCase()];

  const ownedAvailable = cards.filter(c => {
    const own = getOwned(c);
    if (!own) return false;
    if (inDeckIds.has(c.id) || inDeckNames.has(c.name.toLowerCase())) return false;
    return getInventoryBreakdown(own, deck.id).available > 0;
  });
  const ownedAllocated = cards.filter(c => {
    const own = getOwned(c);
    if (!own) return false;
    if (inDeckIds.has(c.id) || inDeckNames.has(c.name.toLowerCase())) return false;
    return getInventoryBreakdown(own, deck.id).available <= 0;
  });
  const unowned = cards.filter(c => !getOwned(c) && !inDeckIds.has(c.id) && !inDeckNames.has(c.name.toLowerCase()));
  const inDeck = cards.filter(c => inDeckIds.has(c.id) || inDeckNames.has(c.name.toLowerCase()));

  const collLabel = _ownershipCollectionLabel();
  const collLabelCap = collLabel.charAt(0).toUpperCase() + collLabel.slice(1);
  el.innerHTML =
    renderRecSection(`Available in ${collLabelCap}`, ownedAvailable, true, getOwned) +
    renderRecSection(`Owned but fully used in this deck`, ownedAllocated, true, getOwned) +
    renderRecSection(`Not in ${collLabel}`, unowned, false, getOwned) +
    (inDeck.length
      ? `<div style="padding:6px 10px;font-size:0.7rem;color:var(--text3);border-top:1px solid var(--border);background:var(--bg3)">${inDeck.length} suggestion${inDeck.length !== 1 ? 's' : ''} already in deck</div>`
      : '') +
    _ckHiddenNote(_ckRes.hidden);
}

async function fetchEDHRECRecs() {
  const deck = typeof getActiveDeck === 'function'
    ? getActiveDeck()
    : (decks.find(d => d.id === activeDeckId) || sharedDecks.find(d => d.id === activeDeckId));
  const el = document.getElementById('edhrecResults');
  if (!el) return;

  await _ckEnsureLoaded();   // conditional-keyword gate data (filters suggestions below)

  if (_useOwnerCollectionForOwnership() && deck && typeof loadDeckOwnerCollectionLookup === 'function') {
    await loadDeckOwnerCollectionLookup(deck);
    _rebuildOwnershipMaps();
  }

  const cmdCtx = _resolveCommanderContextForEdhrec(deck);
  const commanderName = String(cmdCtx?.displayName || '').trim();
  if (!commanderName) {
    el.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--text3);font-size:0.85rem">Set a commander to see recommendations</div>';
    return;
  }

  const theme = document.getElementById('edhrecThemeSelect')?.value || '';
  let colors = cmdCtx?.colors?.length ? cmdCtx.colors : (deck?.commanderColorIdentity || []);
  const idQ = colors.length > 0 ? `id<=${colors.join('')}` : '';
  const typeFilters = {
    artifacts: 't:artifact',
    tokens: 't:enchantment o:token',
    graveyard: 'o:graveyard',
    counters: 'o:counter',
    lifegain: '(o:lifelink OR o:"gain life")',
    ramp: '(o:ramp OR (o:"add" t:land))',
  };
  const themeQ = theme && typeFilters[theme] ? typeFilters[theme] : '(r:rare OR r:mythic)';
  const landQ = _edhrecLandFilter === 'lands' ? 't:land' : '-t:land';
  const query = [idQ, themeQ, landQ, 'not:extra', '-t:basic'].filter(Boolean).join(' ');

  const cached = _edhrecSearchCache.get(query);
  if (cached) {
    _paintEdhrecRecsPanel(el, deck, cached);
    return;
  }

  if (_edhrecAbort) _edhrecAbort.abort();
  _edhrecAbort = new AbortController();
  const signal = _edhrecAbort.signal;

  const cmdLabel = String(commanderName).split('//')[0].trim();
  const cmdSafe = cmdLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  el.innerHTML = `<div style="padding:1rem;display:flex;flex-direction:column;gap:6px;color:var(--text2)"><div style="display:flex;align-items:center;gap:8px"><div class="spinner"></div> Fetching suggestions…</div><div style="font-size:0.72rem;color:var(--text3);padding-left:26px">Commander: ${cmdSafe}</div></div>`;

  try {
    const res = await fetch(
      `/api/scryfall/search?q=${encodeURIComponent(query)}&order=edhrec&unique=cards&skipTcg=1`,
      { signal },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404) {
        _edhrecSearchCacheSet(query, []);
        el.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--text3);font-size:0.85rem">No suggestions found</div>';
        return;
      }
      throw new Error(data?.error || `Search failed (${res.status})`);
    }
    const cards = (data.data || []).slice(0, 40);
    _edhrecSearchCacheSet(query, cards);
    _paintEdhrecRecsPanel(el, deck, cards);
  } catch (e) {
    if (e.name === 'AbortError') return; // superseded by a newer request
    const detail = String(e?.message || 'check connection')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
    el.innerHTML = `<div style="padding:1rem;color:var(--red);font-size:0.82rem">Failed to load — ${detail}</div>`;
  }
}

function renderRecSection(title, cards, owned, getOwned) {
  if (!cards.length) return '';

  const accentColor  = owned ? 'var(--teal)' : 'var(--text3)';
  const accentBg     = owned ? 'rgba(61,184,160,0.10)' : 'rgba(255,255,255,0.03)';
  const accentBorder = owned ? 'rgba(61,184,160,0.35)' : 'var(--border2)';
  const icon         = owned ? '✓' : '○';

  const header = `
    <div style="display:flex;align-items:center;gap:8px;padding:9px 12px;
      background:${accentBg};border-top:2px solid ${accentBorder};border-bottom:1px solid ${accentBorder}">
      <span style="width:18px;height:18px;border-radius:50%;background:${accentColor};
        color:#000;font-size:0.65rem;font-weight:700;display:flex;align-items:center;
        justify-content:center;flex-shrink:0">${icon}</span>
      <span style="font-size:0.75rem;font-weight:700;letter-spacing:0.06em;
        text-transform:uppercase;color:${accentColor}">${title}</span>
      <span style="margin-left:auto;font-size:0.7rem;color:${accentColor};
        opacity:0.7;font-family:'JetBrains Mono',monospace">${cards.length}</span>
    </div>`;

  const rows = cards.map((c, i) => {
    const img    = c.image_uris?.small || c.card_faces?.[0]?.image_uris?.small;
    const price  = parseFloat(c.prices?.usd || 0).toFixed(2);
    const ownedCard = owned ? getOwned(c) : null;
    const uid    = ownedCard?.uid;
    const inv = ownedCard ? getInventoryBreakdown(ownedCard) : null;
    const canAdd = !owned || (inv && inv.available > 0);
    const score  = Math.max(5, 100 - i * 3);

    const addBtn = !canAdd
      ? `<button class="btn btn-outline btn-sm" style="padding:2px 8px;font-size:0.65rem;white-space:nowrap;opacity:0.5;cursor:not-allowed" disabled>No free copies</button>`
      : owned
      ? `<button class="btn btn-primary btn-sm" style="padding:2px 8px;font-size:0.65rem;white-space:nowrap"
           onclick="event.stopPropagation();addOwnedRecommendation('${(c.name || '').replace(/'/g, "\\'")}')">+ Add</button>`
      : `<button class="btn btn-outline btn-sm" style="padding:2px 8px;font-size:0.65rem;white-space:nowrap"
           onclick="event.stopPropagation();addScryfallCardToDeck('${c.id}')">+ Add</button>`;
    const usedDecks = inv
      ? getDeckAllocationsForCard(ownedCard).map(d => d.deckName).join(', ')
      : '';

    const inspectId = (uid || c.id || '').replace(/'/g, "\\'");
    return `<div class="rec-card-row" style="${owned ? 'background:rgba(61,184,160,0.03)' : ''};cursor:pointer"
      onclick="openCardDetail('${inspectId}')">
      ${img ? `<img src="${escapeHtml(img)}" style="width:74px;border-radius:6px;flex-shrink:0;${owned ? 'box-shadow:0 0 0 1px rgba(61,184,160,0.3)' : ''}" alt="">` : ''}
      <div style="flex:1;min-width:0">
        <div style="font-size:0.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
          color:${owned ? 'var(--teal)' : 'var(--text)'};font-weight:${owned ? '600' : '400'}">${escapeHtml(c.name)}</div>
        <div style="font-size:0.8rem;color:var(--text3);margin-top:3px">
          ${escapeHtml(c.type_line?.split('—')[0]?.trim() || '')} · $${price}
          ${owned && inv ? `<span style="color:var(--teal);margin-left:4px">· own ${inv.owned} used ${inv.usedTotal} avail ${inv.available}</span>` : ''}
          ${usedDecks ? `<span style="color:var(--text3);margin-left:4px">· in ${escapeHtml(usedDecks)}</span>` : ''}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0">
        <div style="display:flex;align-items:center;gap:6px" title="${score}% synergy">
          <span class="rec-synergy-score">${score}%</span>
          <div class="synergy-bar"><div class="synergy-fill" style="width:${score}%"></div></div>
        </div>
        ${addBtn}
      </div>
    </div>`;
  }).join('');

  return header + rows;
}

// ── Card replacement recommendations ──────────────────────────────────────────

function _showCardHoverPreview(imgSrc, triggerEl, constrainTo, priceLabel) {
  let preview = document.getElementById('_cardHoverPreview');
  if (!preview) {
    preview = document.createElement('div');
    preview.id = '_cardHoverPreview';
    preview.style.cssText = 'position:fixed;z-index:10000;pointer-events:none;border-radius:12px;box-shadow:0 8px 40px rgba(0,0,0,0.7);opacity:0;transition:opacity 0.12s;';
    preview.innerHTML = '<img style="width:240px;border-radius:12px;display:block;" alt="">'
      + '<div class="card-hover-price" style="position:absolute;left:0;right:0;bottom:0;padding:14px 10px 8px;border-radius:0 0 12px 12px;'
      + 'background:linear-gradient(to top,rgba(0,0,0,0.92),rgba(0,0,0,0));color:#fff;font-size:0.95rem;font-weight:700;text-align:left;display:none;"></div>';
    document.body.appendChild(preview);
  }
  preview.querySelector('img').src = imgSrc;
  const priceEl = preview.querySelector('.card-hover-price');
  if (priceEl) {
    priceEl.textContent = priceLabel || '';
    priceEl.style.display = priceLabel ? 'block' : 'none';
  }

  const rect = triggerEl.getBoundingClientRect();
  const W = 240, H = 335;
  const margin = 8;

  // Use constraining container bounds if provided, otherwise viewport
  let bounds;
  if (constrainTo) {
    const cr = constrainTo.getBoundingClientRect();
    bounds = { left: cr.left + margin, top: cr.top + margin, right: cr.right - margin, bottom: cr.bottom - margin };
  } else {
    bounds = { left: margin, top: margin, right: window.innerWidth - margin, bottom: window.innerHeight - margin };
  }

  let left = rect.right + 14;
  if (left + W > bounds.right) left = rect.left - W - 14;
  left = Math.max(bounds.left, Math.min(bounds.right - W, left));
  let top = rect.top + rect.height / 2 - H / 2;
  top = Math.max(bounds.top, Math.min(bounds.bottom - H, top));

  preview.style.left = left + 'px';
  preview.style.top  = top  + 'px';
  preview.style.opacity = '1';
}

function _hideCardHoverPreview() {
  const preview = document.getElementById('_cardHoverPreview');
  if (preview) preview.style.opacity = '0';
}

function _showManaGenTooltip(triggerEl, colName, entries, colTotal) {
  let tip = document.getElementById('_manaGenTooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = '_manaGenTooltip';
    tip.style.cssText = [
      'position:fixed', 'z-index:9999', 'pointer-events:none',
      'background:var(--bg2,#1e1e2e)', 'border:1px solid var(--border,#333)',
      'border-radius:8px', 'padding:10px 14px', 'font-size:0.78rem',
      'color:var(--text,#ddd)', 'box-shadow:0 4px 24px rgba(0,0,0,0.6)',
      'min-width:200px', 'max-width:300px', 'opacity:0', 'transition:opacity 0.1s',
    ].join(';') + ';';
    document.body.appendChild(tip);
  }
  const fmt = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return '0';
    return n % 1 === 0 ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
  };
  const sorted = [...entries].sort((a, b) => b.total - a.total);
  let rows = '';
  for (const e of sorted) {
    const qtyLabel = e.qty > 1 ? ` <span style="color:var(--text3,#888)">\xd7${e.qty}</span>` : '';
    rows +=
      '<div style="display:flex;justify-content:space-between;gap:16px;padding:1px 0">' +
      `<span style="color:var(--text2,#bbb);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(e.name)}${qtyLabel}</span>` +
      `<span style="white-space:nowrap;color:var(--text,#ddd);flex-shrink:0">${fmt(e.total)}</span>` +
      '</div>';
  }
  tip.innerHTML =
    `<div style="font-weight:600;margin-bottom:6px">${colName} sources</div>` +
    '<div style="border-top:1px solid var(--border,#444);margin-bottom:6px"></div>' +
    rows +
    '<div style="border-top:1px solid var(--border,#444);margin-top:6px;padding-top:4px;' +
    'display:flex;justify-content:space-between;color:var(--text3,#888)">' +
    `<span>Total</span><span style="color:var(--text,#ddd)">${fmt(colTotal)}</span></div>`;

  const rect = triggerEl.getBoundingClientRect();
  const W = 260;
  let left = rect.right + 10;
  if (left + W > window.innerWidth - 8) left = rect.left - W - 10;
  left = Math.max(8, left);
  const tipH = tip.scrollHeight || 200;
  let top = rect.top;
  top = Math.max(8, Math.min(window.innerHeight - tipH - 8, top));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  tip.style.opacity = '1';
}

function _hideManaGenTooltip() {
  const tip = document.getElementById('_manaGenTooltip');
  if (tip) tip.style.opacity = '0';
}

let _tokenSrcTipSid = null;

/** Hover popover listing the deck cards that generate a given token/emblem. */
function _showTokenSourcesTooltip(triggerEl, token) {
  if (!token) return;
  let tip = document.getElementById('_tokenSourcesTooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = '_tokenSourcesTooltip';
    tip.style.cssText = [
      'position:fixed', 'z-index:9999', 'pointer-events:none',
      'background:var(--bg2,#1e1e2e)', 'border:1px solid var(--border,#333)',
      'border-radius:8px', 'padding:10px 14px', 'font-size:0.78rem',
      'color:var(--text,#ddd)', 'box-shadow:0 4px 24px rgba(0,0,0,0.6)',
      'min-width:180px', 'max-width:280px', 'opacity:0', 'transition:opacity 0.1s',
    ].join(';') + ';';
    document.body.appendChild(tip);
  }
  const sources = [...(token.sources || [])]
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const rows = sources.length
    ? sources.map(s =>
        '<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' +
        `color:var(--text2,#bbb);padding:1px 0">${escapeHtml(s.name)}</div>`).join('')
    : '<div style="color:var(--text3,#888)">Unknown source</div>';
  const subtitle = token.typeLine
    ? `<div style="font-size:0.68rem;color:var(--text3,#888);margin-bottom:6px">${escapeHtml(token.typeLine)}</div>`
    : '';
  const label = `Created by ${sources.length} card${sources.length === 1 ? '' : 's'}`;
  tip.innerHTML =
    `<div style="font-weight:600;margin-bottom:2px">${escapeHtml(token.name)}</div>` +
    subtitle +
    '<div style="font-size:0.66rem;color:var(--text3,#888);text-transform:uppercase;' +
    `letter-spacing:0.04em;margin-bottom:4px">${label}</div>` +
    rows;

  const rect = triggerEl.getBoundingClientRect();
  const W = tip.offsetWidth || 240;
  let left = rect.right + 10;
  if (left + W > window.innerWidth - 8) left = rect.left - W - 10;
  left = Math.max(8, left);
  const tipH = tip.scrollHeight || 120;
  let top = rect.top;
  top = Math.max(8, Math.min(window.innerHeight - tipH - 8, top));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  tip.style.opacity = '1';
}

function _hideTokenSourcesTooltip() {
  _tokenSrcTipSid = null;
  const tip = document.getElementById('_tokenSourcesTooltip');
  if (tip) tip.style.opacity = '0';
}

/** Lowercased oracle text from all faces (better auto-match on MDFC / adventures). */
function _replacementOracleBlob(card) {
  const chunks = [];
  if (card?.oracleText) chunks.push(String(card.oracleText));
  else if (card?.oracle_text) chunks.push(String(card.oracle_text));
  const faces = Array.isArray(card?.cardFaces)
    ? card.cardFaces
    : (Array.isArray(card?.card_faces) ? card.card_faces : []);
  for (const f of faces) {
    const t = f?.oracleText || f?.oracle_text;
    if (t) chunks.push(String(t));
  }
  return chunks.join('\n\n').toLowerCase();
}

// Role phrases for replacement matching. Labels align with SCRYFALL_AUTO_TAGS labels so
// phrase-derived and tag-derived roles share one vocabulary for overlap scoring. Every
// matching entry counts (a modal card is draw AND tokens AND sac), no first-match-wins.
const _REPL_ROLE_PHRASES = [
  { label: 'Board Wipe', frag: '(o:"destroy all" OR o:"exile all creatures" OR o:"destroy all creatures")',
    res: [/\b(destroy|exile) all (creatures|artifacts|enchantments|permanents|nonland permanents)\b/, /\bdestroy all\b/, /\bexile all creatures\b/] },
  { label: 'Counterspell', frag: 'o:"counter target spell"',
    res: [/\bcounter target spell\b/, /\bcounter target activated\b/] },
  { label: 'Card Draw', frag: '(o:"draw a card" OR o:"draw two cards" OR o:"draw three cards" OR o:"draw cards")',
    res: [/\bdraw (a|one|two|three|four|five|x) cards?\b/, /\bdraw \d+ cards?\b/, /\bdraw cards\b/, /\bdraws (a|two|three) cards?\b/] },
  { label: 'Ramp', frag: '(o:"add {" OR o:"search your library for a basic land" OR o:"search your library for a land")',
    res: [/add \{[^}]+\}/, /search your library for a basic land/, /\bput\b.{0,80}\bland\b.{0,40}\bbattlefield\b/] },
  { label: 'Removal', frag: '(o:"destroy target" OR o:"exile target")',
    res: [/\b(destroy|exile) target (creature|permanent|artifact|enchantment|land|planeswalker|nonland)\b/] },
  { label: 'Token Maker', frag: '(o:create o:token)',
    res: [/\b(create|put)\b.{0,50}\btoken\b/] },
  { label: 'Recursion', frag: '(o:return o:graveyard)',
    res: [/\breturn\b.{0,80}\b(from your graveyard|from a graveyard|to the battlefield)\b/] },
  { label: 'Tutor', frag: 'o:"search your library for"',
    res: [/\bsearch your library for\b/] },
  { label: 'Proliferate', frag: '(o:proliferate OR (o:double o:counter) OR o:"for each counter")',
    res: [/\bproliferate\b/, /\bdouble\b.{0,60}\bcounters?\b/, /\bfor each counter\b.{0,60}\bput\b/, /\bput\b.{0,60}\bfor each.{0,40}\bcounter\b/] },
  { label: '+1/+1 Counters', frag: 'o:"+1/+1 counter"',
    res: [/\b\+1\/\+1 counter\b/, /\bplace.{0,30}\bcounters?\b/] },
];

function _replPhraseRolesFor(oracleBlob) {
  if (!oracleBlob) return [];
  const hits = _REPL_ROLE_PHRASES.filter(e => e.res.some(re => re.test(oracleBlob)));
  if (typeof demoteRampTutorLabels !== 'function') return hits;
  // Callers expect { label, … } rows; demote by label then keep matching phrase entries.
  const keep = new Set(demoteRampTutorLabels(hits.map(e => e.label)));
  return hits.filter(e => keep.has(e.label));
}

// Irregular plurals for tribe words as they appear in oracle text ("Elves you control").
const _TRIBE_PLURALS = { elf: 'elves', dwarf: 'dwarves', wolf: 'wolves', werewolf: 'werewolves', mouse: 'mice', fox: 'foxes', sphinx: 'sphinxes', octopus: 'octopuses' };
function _tribeWordRegex(sub) {
  const pl = _TRIBE_PLURALS[sub] || (sub + 's');
  return new RegExp('\\b(' + _ckEsc(sub) + '|' + _ckEsc(pl) + ')\\b', 'i');
}

// Deck-level tribal detection: tribal matters when the commander names a creature type it
// also IS (Vren the Rat Rogue talks about Rats) and the deck runs >12 cards of that type
// (qty-weighted, by type line). Returns those types, most-represented first (max 2).
function _deckTribalTypes(deck) {
  const cards = deck?.cards || [];
  const commanders = cards.filter(c => c.isCommander || (deck?.commander && c.name === deck.commander));
  const counts = new Map();
  for (const cmd of commanders) {
    const text = _replacementOracleBlob(cmd);
    for (const sub of _ckCandidateTribes(cmd)) {
      if (counts.has(sub)) continue;
      if (!_tribeWordRegex(sub).test(text)) continue; // commander must care about its own type
      let count = 0;
      for (const dc of cards) {
        const tl = String(typeof resolveCardTypeLine === 'function' ? resolveCardTypeLine(dc) : (dc.type || dc.type_line || '')).toLowerCase();
        if (!tl.includes('—')) continue;
        if (tl.split('—')[1].trim().split(/\s+/).includes(sub)) count += dc.qty || 1;
      }
      if (count > 12) counts.set(sub, count);
    }
  }
  return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, 2);
}

// Commander cast-triggers become deck themes: Helga's "whenever you cast a creature spell
// with mana value 4 or greater" means big creatures ARE the deck's plan, the way "Rat" is
// for Vren. Each theme is a label + predicate that candidate cards can match for a bonus.
function _deckCommanderCastThemes(deck) {
  const cards = deck?.cards || [];
  const commanders = cards.filter(c => c.isCommander || (deck?.commander && c.name === deck.commander));
  const themes = [];
  const typeLineOf = c => String(c.type || c.type_line || c.typeLine || '');
  for (const cmd of commanders) {
    const text = _replacementOracleBlob(cmd);
    const mv = text.match(/whenever you cast a creature spell with mana value (\d+) or greater/);
    if (mv) {
      const n = +mv[1];
      themes.push({
        label: `creature spells MV ${n}+`,
        test: c => /creature/i.test(typeLineOf(c)) && _effCmcSafe(c) >= n,
      });
    }
    const kind = text.match(/whenever you cast an? (artifact|enchantment|instant or sorcery|instant|sorcery|noncreature) spell/);
    if (kind) {
      const k = kind[1];
      const kindRe = new RegExp(k === 'noncreature' ? 'a^' : k.split(' or ').join('|'), 'i');
      themes.push({
        label: `${k} spells`,
        test: c => {
          const tl = typeLineOf(c);
          if (/land/i.test(tl)) return false;
          return k === 'noncreature' ? !/creature/i.test(tl) : kindRe.test(tl);
        },
      });
    }
  }
  return themes.slice(0, 2);
}

// Everything we know about the card being replaced: ALL of its roles (user-assigned slot
// tags weighted double, then DB tags and phrase matches), deck-relevant tribes, curve slot,
// and the deck's current role deficits (so replacements can patch what the deck is short on).
function _replacementTargetProfile(card, deck, deckSlot) {
  const oracle = _replacementOracleBlob(card);
  const phrase = _replPhraseRolesFor(oracle);
  const slotTags = [...new Set((Array.isArray(deckSlot?.customTags) ? deckSlot.customTags : [])
    .filter(t => _SCRY_AUTO_LABEL_SET.has(String(t))))];
  const derivedTags = _replacementRefineTagLabelsForCard(card);
  const roleWeights = new Map();
  for (const t of derivedTags) roleWeights.set(t, 1);
  for (const e of phrase) if (!roleWeights.has(e.label)) roleWeights.set(e.label, 1);
  for (const t of slotTags) roleWeights.set(t, 2);
  let deficits = {};
  try { deficits = _computeAddContext(deck).deficits || {}; } catch (_) { /* malformed deck — skip deficit bonus */ }
  return {
    cmc: typeof _effectiveCmc === 'function' ? _effectiveCmc(card) : (card.cmc || 0),
    roleWeights, slotTags, phrase, derivedTags,
    tribes: _deckTribalTypes(deck),
    castThemes: _deckCommanderCastThemes(deck),
    deficits,
    metricCounts: _replacementDeckMetricCounts(deck),
  };
}

// Queries for the candidate pool. Tag-refine = that tag only (explicit user filter).
// Auto = one query unioning every role the card has (slot tags first, then phrase matches,
// then DB tags), plus a tribal query when the deck is commander-tribal (_deckTribalTypes).
function _buildReplacementQueries(card, deck, refineKey, profile) {
  const cmdCtx = _resolveCommanderContextForEdhrec(deck);
  let colors = (cmdCtx?.colors && cmdCtx.colors.length)
    ? cmdCtx.colors
    : (deck?.commanderColorIdentity || []);
  const idQ = colors.length > 0 ? `id<=${colors.join('')}` : '';

  const resolvedTypeLine = typeof resolveCardTypeLine === 'function'
    ? resolveCardTypeLine(card)
    : (card.type || card.typeLine || card.type_line || '');
  const cardType = _probCardType(resolvedTypeLine);
  const typeMap = {
    Land: 't:land', Creature: 't:creature', Planeswalker: 't:planeswalker',
    Instant: 't:instant', Sorcery: 't:sorcery', Enchantment: 't:enchantment', Artifact: 't:artifact',
  };
  const typeQ = typeMap[cardType] || '';
  const tailParts = ['not:extra', '-t:basic'];
  const headParts = [idQ, typeQ].filter(Boolean);

  if (refineKey && refineKey !== 'auto') {
    const frag = _scryTagQueryFragmentFromLabel(refineKey);
    if (frag) return [[...headParts, frag, ...tailParts].join(' ')];
  }

  const frags = [];
  const seen = new Set();
  const pushFrag = frag => {
    if (frag && !seen.has(frag) && frags.length < 4) { seen.add(frag); frags.push(frag); }
  };
  for (const t of profile.slotTags) pushFrag(_scryTagQueryFragmentFromLabel(t));
  for (const e of profile.phrase) pushFrag(e.frag);
  for (const t of profile.derivedTags) pushFrag(_scryTagQueryFragmentFromLabel(t));

  const queries = [];
  if (frags.length) {
    queries.push([...headParts, frags.length > 1 ? `(${frags.join(' OR ')})` : frags[0], ...tailParts].join(' '));
  }
  if (profile.tribes.length) {
    const tribeFrag = profile.tribes
      .flatMap(s => [`t:${s}`, `o:/\\b(${s}|${_TRIBE_PLURALS[s] || s + 's'})\\b/`])
      .join(' OR ');
    queries.push([...headParts, `(${tribeFrag})`, ...tailParts].join(' '));
  }
  // No roles and no tribes: raw popularity within identity+type beats showing nothing.
  if (!queries.length) queries.push([...headParts, ...tailParts].join(' '));
  return queries;
}

// "Whenever you cast a … spell" triggers: the candidate's roles only fire if the deck casts
// enough of that spell type. Mapped onto the CK metric predicates so deck support is countable.
const _REPL_CAST_TRIGGER_CONDS = [
  { re: /whenever you cast (a|an|your first) artifact spell/, key: 'artifact_count', label: 'artifact spells' },
  { re: /whenever you cast (a|an|your first) enchantment spell/, key: 'enchantment_count', label: 'enchantment spells' },
  { re: /whenever you cast (a|an|your first) (instant or sorcery|instant|sorcery) spell/, key: 'instant_sorcery_count', label: 'instants and sorceries' },
  { re: /whenever you cast (a|an|your first) noncreature spell/, key: 'noncreature_spell_count', label: 'noncreature spells' },
  { re: /whenever you cast (a|an|your first) creature spell/, key: 'creature_count', label: 'creature spells' },
];

function _replacementDeckMetricCounts(deck) {
  const counts = {};
  const norm = (deck?.cards || []).filter(dc => !dc.isCommander).map(_ckNorm);
  for (const { key } of _REPL_CAST_TRIGGER_CONDS) {
    if (key in counts) continue;
    const pred = _CK_PRED[key];
    counts[key] = pred ? norm.reduce((s, n) => s + (pred(n) ? n.qty : 0), 0) : Infinity;
  }
  return counts;
}

// 0.3–1.0 multiplier on role credit when the candidate's text hangs off a cast-trigger the
// deck under-supports (vs the same 15-card bar the conditional-keyword gate uses).
function _replCastTriggerFactor(blob, metricCounts) {
  let worst = null;
  for (const cond of _REPL_CAST_TRIGGER_CONDS) {
    if (!cond.re.test(blob)) continue;
    const have = metricCounts[cond.key] ?? Infinity;
    const factor = Math.max(0.3, Math.min(1, have / CK_REQUIRED_ENABLERS));
    if (!worst || factor < worst.factor) worst = { factor, label: cond.label, have };
  }
  return worst || { factor: 1 };
}

// Trim the candidate pool to `cap`, giving each source query an equal share of slots so the
// (huge, popularity-sorted) role pool can't crowd out the tribal pool. Lists arrive in
// per-source EDHREC order; leftovers backfill any unused share.
function _replacementAllocatePool(cands, cap) {
  const bySrc = new Map();
  for (const c of cands) {
    const k = c._srcIdx || 0;
    if (!bySrc.has(k)) bySrc.set(k, []);
    bySrc.get(k).push(c);
  }
  if (bySrc.size <= 1) return cands.slice(0, cap);
  const share = Math.floor(cap / bySrc.size);
  const out = [], leftovers = [];
  for (const list of bySrc.values()) {
    out.push(...list.slice(0, share));
    leftovers.push(...list.slice(share));
  }
  leftovers.sort((a, b) => (a._edhIdx || 0) - (b._edhIdx || 0));
  out.push(...leftovers.slice(0, Math.max(0, cap - out.length)));
  return out;
}

const _REPL_SCORE_MAX = 17; // 6 roles + 4 tribal + 2 theme + 2 curve + 1.5 deficits + 1.5 popularity

// Score a candidate against the target profile. Returns { score, pct, reasons }.
// Candidate roles come from the local tag DB (with user overrides) plus the same phrase
// heuristics applied to the candidate's own oracle text, so untagged cards still score.
function _scoreReplacementCandidate(c, profile, tagsByOid) {
  const blob = _replacementOracleBlob(c);
  const candRoles = new Set();
  for (const e of _replPhraseRolesFor(blob)) candRoles.add(e.label);
  const oid = String(c.oracle_id || '').toLowerCase();
  const dbTags = (tagsByOid && tagsByOid.get(oid)) || _scryTagsByOracleId.get(oid) || [];
  for (const t of _applyTagOverrides(oid, dbTags)) candRoles.add(t);

  const reasons = [];

  let roleScore = 0;
  if (profile.roleWeights.size) {
    let tot = 0, hit = 0;
    const shared = [];
    for (const [label, w] of profile.roleWeights) {
      tot += w;
      if (candRoles.has(label)) { hit += w; shared.push(label); }
    }
    roleScore = 6 * (tot ? hit / tot : 0);
    if (shared.length) reasons.push(`shares ${shared.join(', ')}`);
    // Sai-in-a-Rat-deck guard: token/draw output gated on casting artifact spells is mostly
    // dead in a 7-artifact deck, so its role credit shrinks to match.
    const gate = _replCastTriggerFactor(blob, profile.metricCounts || {});
    if (gate.factor < 1) {
      roleScore *= gate.factor;
      reasons.push(`but needs ${gate.label} (deck has ${gate.have})`);
    }
  }

  let tribal = 0;
  if (profile.tribes.length) {
    const candSubs = _ckCandidateTribes(c);
    const sharedTribe = profile.tribes.find(t => candSubs.includes(t));
    if (sharedTribe) tribal += 3;
    const mention = profile.tribes.find(t => _tribeWordRegex(t).test(blob));
    if (mention) tribal += 1; // stacks: a Rat that also cares about Rats beats a vanilla Rat
    const hitTribe = sharedTribe || mention;
    if (hitTribe) reasons.push(`${hitTribe.charAt(0).toUpperCase() + hitTribe.slice(1)} synergy`);
  }

  // Commander cast-theme synergy (e.g. Helga: creatures MV 4+)
  const theme = (profile.castThemes || []).find(t => t.test(c));
  const themeScore = theme ? 2 : 0;
  if (theme) reasons.push(`feeds your commander's trigger (${theme.label})`);

  const candCmc = typeof _effectiveCmc === 'function' ? _effectiveCmc(c) : (parseFloat(c.cmc) || 0);
  const cmcScore = 2 * Math.max(0, 1 - Math.abs(candCmc - profile.cmc) / 3);
  if (Math.abs(candCmc - profile.cmc) < 1) reasons.push(`similar cost (MV ${candCmc})`);

  let deficitScore = 0;
  const fills = [];
  for (const t of candRoles) {
    if ((profile.deficits[t] || 0) > 0) { deficitScore += 0.75; fills.push(t); }
  }
  deficitScore = Math.min(deficitScore, 1.5);
  if (fills.length) reasons.push(`deck is short on ${fills.slice(0, 2).join(', ')}`);

  const popScore = 1.5 * Math.max(0, 1 - (c._edhIdx || 0) / 75);
  if ((c._edhIdx || 0) < 10) reasons.push('EDHREC popular');

  const score = roleScore + tribal + themeScore + cmcScore + deficitScore + popScore;
  const pct = Math.max(2, Math.min(99, Math.round(100 * (score / _REPL_SCORE_MAX))));
  return { score, pct, reasons };
}

/** Scryfall syntax fragment for a known auto-tag label (oracle tags or fallback query). */
function _scryTagQueryFragmentFromLabel(label) {
  const spec = SCRYFALL_AUTO_TAGS.find(t => t.label === String(label || ''));
  if (!spec) return '';
  return spec.query ? `(${spec.query})` : `otag:${spec.otag}`;
}

/** Labels from SCRYFALL_AUTO_TAGS that apply to this card (deck tags first, else resolved role tags). */
function _replacementRefineTagLabelsForCard(card, deckSlot) {
  const merged = deckSlot && typeof card === 'object'
    ? {
      ...card,
      ...deckSlot,
      oracleId: card.oracleId || deckSlot.oracleId,
      scryfallId: card.scryfallId || deckSlot.scryfallId,
    }
    : card;
  const fromSlot = Array.isArray(deckSlot?.customTags) ? deckSlot.customTags : [];
  const auto = _SCRY_AUTO_LABEL_SET;
  const onCard = [...new Set(fromSlot.filter(t => auto.has(String(t))))].sort((a, b) => a.localeCompare(b));
  if (onCard.length) return onCard;
  const derived = _roleTagsForCard(merged).filter(t => auto.has(String(t)));
  return [...new Set(derived)].sort((a, b) => a.localeCompare(b));
}

let _cardReplacementSession = null;

function _renderCardReplacementToolbar(activeRefineKey) {
  const tb = document.getElementById('cardReplacementsToolbar');
  const s = _cardReplacementSession;
  if (!tb || !s) return;
  const tags = s.tagLabels || [];
  const escHtml = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const parts = [
    `<button type="button" class="btn btn-sm btn-outline card-repl-refine-btn${
      activeRefineKey === 'auto' ? ' card-repl-refine-btn--active' : ''
    }" data-repl-refine="auto" title="Scores candidates by shared roles, tribal synergy, curve fit, deck needs, and EDHREC popularity">Best match (auto)</button>`,
  ];
  for (const label of tags) {
    const active = activeRefineKey === label ? ' card-repl-refine-btn--active' : '';
    parts.push(
      `<button type="button" class="btn btn-sm btn-outline card-repl-refine-btn${active}" data-repl-refine="tag" data-repl-tag="${encodeURIComponent(label)}" title="Scryfall oracle-tag filter">${escHtml(label)}</button>`,
    );
  }
  tb.innerHTML = `
    <div class="card-repl-refine-row">
      <span class="card-repl-refine-label">Refine by role</span>
      <div class="card-repl-refine-chips">${parts.join('')}</div>
    </div>`;
  tb.querySelectorAll('button[data-repl-refine]').forEach(btn => {
    btn.onclick = () => {
      const mode = btn.getAttribute('data-repl-refine');
      const enc = btn.getAttribute('data-repl-tag') || '';
      const key = mode === 'auto' ? 'auto' : decodeURIComponent(enc);
      void _executeCardReplacementsFetch(key);
    };
  });
}

async function _executeCardReplacementsFetch(refineKey) {
  const s = _cardReplacementSession;
  if (!s) return;
  const { card, deck, deckId, containerId } = s;
  const container = document.getElementById(containerId);
  if (!container) return;

  const profile = s.profile || (s.profile = _replacementTargetProfile(card, deck, s.deckSlot));
  const queries = _buildReplacementQueries(card, deck, refineKey, profile);
  const queryKey = queries.join(' | ');
  const cached = s.refineCache[refineKey];
  const cacheHit = cached && cached.queryKey === queryKey;
  const showBusy = !cacheHit && (!s.opts?.skipSpinner || refineKey !== s.initialRefineKey);
  container.dataset.loadState = 'pending';
  if (showBusy) {
    container.innerHTML = '<div style="display:flex;align-items:center;gap:8px;color:var(--text2);font-size:0.82rem;padding:0.5rem 0"><div class="spinner"></div> Finding replacements…</div>';
  }
  _renderCardReplacementToolbar(refineKey);

  try {
    let allResults;
    if (cacheHit) {
      allResults = cached.rawCards;
    } else {
      const lists = await Promise.all(queries.map(q =>
        fetch(`/api/scryfall/search?q=${encodeURIComponent(q)}&order=edhrec&unique=cards&skipTcg=1&localFirst=1`)
          .then(r => (r.ok ? r.json() : { data: [] }))
          .catch(() => ({ data: [] })),
      ));
      // Merge pools, dedupe by id. _srcIdx remembers which query a card came from (pool
      // balancing later), _edhIdx its position within its own list (popularity scoring).
      // A card in both pools belongs to the one where it ranks better, so e.g. Pack Rat
      // keeps its strong tribal-pool slot instead of a weak role-pool one.
      const byId = new Map();
      lists.forEach((list, si) => {
        (list.data || []).forEach((c, i) => {
          const prev = byId.get(c.id);
          if (!prev) { c._edhIdx = i; c._srcIdx = si; byId.set(c.id, c); }
          else if (i < prev._edhIdx) { prev._edhIdx = i; prev._srcIdx = si; }
        });
      });
      allResults = [...byId.values()];
      s.refineCache[refineKey] = { queryKey, rawCards: allResults };
    }

    const inDeckIds   = new Set(deck.cards.map(c => c.scryfallId).filter(Boolean));
    const inDeckNames = new Set(deck.cards.map(c => (c.name || '').toLowerCase()));
    if (card.scryfallId) inDeckIds.add(card.scryfallId);
    inDeckNames.add((card.name || '').toLowerCase());

    await _ckEnsureLoaded();   // conditional-keyword gate
    const _ckRes = _ckFilterCandidates(
      _replacementAllocatePool(
        allResults.filter(c => !inDeckIds.has(c.id) && !inDeckNames.has((c.name || '').toLowerCase())), 80),
      deck,
    );
    const candidates = _ckRes.kept;

    if (!candidates.length) {
      container.innerHTML = `<div style="font-size:0.8rem;color:var(--text3);padding:0.5rem 0">No replacements found</div>${_ckHiddenNote(_ckRes.hidden)}`;
      return;
    }

    // Role tags for the whole pool in one DB round-trip (best-effort; phrase matching covers gaps)
    let tagsByOid = new Map();
    try {
      tagsByOid = await _fetchScryfallTagsForDeckOracleIds(candidates.map(c => c.oracle_id).filter(Boolean));
    } catch (_) { /* offline / unauthenticated — score on phrase heuristics alone */ }

    const ownershipOn = isDeckOwnershipEnabled();
    const ownershipColl = _ownershipCollection();
    const getOwned = c => window.Ownership?.hasOwnedByPrintingOrTitle
      ? window.Ownership.hasOwnedByPrintingOrTitle(ownershipColl, c.id, c.name)
      : (
        ownershipColl.find(col => col.scryfallId === c.id) ||
        ownershipColl.find(col => String(col.name || '').toLowerCase() === String(c.name || '').toLowerCase())
      );

    // Owned cards get a nudge (~3%), enough to win near-ties without burying better matches
    const scored = candidates.map(c => {
      const sc = _scoreReplacementCandidate(c, profile, tagsByOid);
      const isOwned = ownershipOn && !!getOwned(c);
      return { c, ...sc, isOwned, sortKey: sc.score + (isOwned ? 0.5 : 0) };
    });
    scored.sort((a, b) => b.sortKey - a.sortKey);

    const previewMap = {};
    const rows = scored.slice(0, 12).map(({ c, pct, reasons, isOwned }) => {
      const img = c.image_uris?.small || c.card_faces?.[0]?.image_uris?.small;
      const previewImg = c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal || img || '';
      previewMap[c.id] = previewImg;
      const price = parseFloat(c.prices?.usd || 0).toFixed(2);
      const reasonTip = (reasons.length ? reasons.join(' · ') : 'EDHREC-ranked within color identity and type')
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const safeScryfallId = (card.scryfallId || '').replace(/'/g, "\\'");
      const swapBtn = `
        <button class="btn btn-outline btn-sm"
          style="padding:2px 8px;font-size:0.65rem;white-space:nowrap"
          onclick="_addReplacementCard('${c.id}','${deckId}')">+ Add</button>
        <button class="btn btn-primary btn-sm"
          style="padding:2px 8px;font-size:0.65rem;white-space:nowrap"
          onclick="_swapDeckCard('${safeScryfallId}','${c.id}','${deckId}')">⇄ Swap</button>`;

      return `<div data-hpid="${c.id}" style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border2);cursor:default">
        ${img ? `<img src="${escapeHtml(img)}" style="width:50px;border-radius:5px;flex-shrink:0;${isOwned ? 'box-shadow:0 0 0 1.5px var(--teal)' : ''}" alt="">` : '<div style="width:50px;flex-shrink:0"></div>'}
        <div style="flex:1;min-width:0">
          <div style="font-size:0.88rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:${isOwned ? 'var(--teal)' : 'var(--text)'};font-weight:${isOwned ? '600' : '400'}">${escapeHtml(c.name)}</div>
          <div style="font-size:0.72rem;color:var(--text3);margin-top:2px">${escapeHtml((c.type_line||'').split('—')[0].trim())} · $${price}${isOwned ? ' · <span style="color:var(--teal)">Owned</span>' : ''}</div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex-shrink:0">
          <span style="font-size:0.65rem;color:var(--text3);font-family:'JetBrains Mono',monospace;cursor:help" title="${reasonTip}">${pct}%</span>
          <div style="display:flex;gap:4px">${swapBtn}</div>
        </div>
      </div>`;
    }).join('');

    container.innerHTML = rows + _ckHiddenNote(_ckRes.hidden);

    const modalEl = document.getElementById('cardDetailModal');
    container.querySelectorAll('[data-hpid]').forEach(row => {
      const src = previewMap[row.dataset.hpid];
      if (!src) return;
      row.addEventListener('mouseenter', () => _showCardHoverPreview(src, row, modalEl));
      row.addEventListener('mouseleave', _hideCardHoverPreview);
    });
  } catch (e) {
    container.innerHTML = '<div style="font-size:0.8rem;color:var(--text3);padding:0.5rem 0">No replacements found for this card type</div>';
  } finally {
    container.dataset.loadState = 'done';
  }
}

async function _loadCardReplacements(card, deckId, containerId, opts) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const deck = decks.find(d => d.id === deckId) || sharedDecks.find(d => d.id === deckId);
  if (!deck) return;

  if (typeof loadTagOverrides === 'function') await loadTagOverrides();

  const deckSlot = opts?.deckSlot || null;
  const tagLabels = _replacementRefineTagLabelsForCard(card, deckSlot);
  // Auto is always the default now: it unions every role (slot tags weighted double) and
  // scores candidates, so a single-tag card no longer gets locked to one hard filter.
  const defaultRefineKey = 'auto';

  _cardReplacementSession = {
    card,
    deck,
    deckId,
    deckSlot,
    containerId,
    tagLabels,
    profile: _replacementTargetProfile(card, deck, deckSlot),
    opts: opts || {},
    initialRefineKey: defaultRefineKey,
    refineCache: Object.create(null),
  };

  if (!opts?.skipSpinner) {
    container.innerHTML = '<div style="display:flex;align-items:center;gap:8px;color:var(--text2);font-size:0.82rem;padding:0.5rem 0"><div class="spinner"></div> Finding replacements…</div>';
  }

  _renderCardReplacementToolbar(defaultRefineKey);
  await _executeCardReplacementsFetch(defaultRefineKey);
}

async function _addCardToDeckDirect(scryfallId, deck) {
  const pool = _ownershipCollection();
  let newCard = window.Ownership?.preferredOwnedPrinting
    ? window.Ownership.preferredOwnedPrinting(pool, scryfallId)
    : (pool.find(c => c.scryfallId === scryfallId && !c.foil)
      || pool.find(c => c.scryfallId === scryfallId));
  if (!newCard) {
    const sc = await fetchCardById(scryfallId);
    if (!sc) { showNotif('Failed to fetch card data', true); return false; }
    newCard = cardToEntry(sc, 0);
  }
  const existing = findDeckCardSlot(deck, newCard);
  const record = deck && deck.id === activeDeckId;
  if (existing) {
    existing.qty++;
    if (record) recordDeckEvent('add', existing);
  } else {
    const c = { ...newCard, uid: getCardInventoryKey(newCard), qty: 1 };
    _applyGlobalCustomTagsToCard(c);
    deck.cards.push(c);
    if (record) recordDeckEvent('add', c);
  }
  return true;
}

async function _swapDeckCard(oldScryfallId, newScryfallId, deckId) {
  const deck = decks.find(d => d.id === deckId) || sharedDecks.find(d => d.id === deckId);
  if (!deck) return;
  const idx = deck.cards.findIndex(c => c.scryfallId === oldScryfallId);
  let removed = null;
  if (idx !== -1) {
    removed = deck.cards[idx];
    deck.cards.splice(idx, 1);
  }
  const ok = await _addCardToDeckDirect(newScryfallId, deck);
  if (!ok) {
    // restore removed card on failure
    if (idx !== -1 && removed) deck.cards.splice(idx, 0, removed);
    return;
  }
  if (idx !== -1 && removed && deck.id === activeDeckId) recordDeckEvent('remove', removed);
  saveActiveDeck(deck);
  renderActiveDeck();
  closeCardDetail();
  showNotif('Card swapped!');
}

async function _addReplacementCard(newScryfallId, deckId) {
  const deck = decks.find(d => d.id === deckId) || sharedDecks.find(d => d.id === deckId);
  if (!deck) return;
  const ok = await _addCardToDeckDirect(newScryfallId, deck);
  if (!ok) return;
  saveActiveDeck(deck);
  renderActiveDeck();
  showNotif('Added to deck!');
}

// ── Card version / printing picker ────────────────────────────────────────────

let _versionPickerTarget = null; // { mode: 'deck'|'collection', deckId?, cardUid }
let _versionPickerFilter = 'all';
let _versionPickerState = null; // { prints, currentCard }

function setVersionPickerFiltersVisible(show) {
  const ids = ['versionFilterOwned', 'versionFilterUnowned'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = show ? '' : 'none';
  });
  if (!show) {
    _versionPickerFilter = 'all';
    document.getElementById('versionFilterAll')?.classList.add('active');
    ids.forEach(id => document.getElementById(id)?.classList.remove('active'));
  }
}

function setVersionPickerFilter(filter, btn) {
  if (!isDeckOwnershipEnabled() && filter !== 'all') filter = 'all';
  _versionPickerFilter = filter;
  document.querySelectorAll('#versionFilterAll,#versionFilterOwned,#versionFilterUnowned')
    .forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderVersionPickerTiles();
}

function _escapeVersionPickerText(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function _versionPickerPriceHtmlFromScryfall(c) {
  const usd = parseFloat(c?.prices?.usd);
  const usdFoil = parseFloat(c?.prices?.usd_foil);
  const parts = [];
  if (Number.isFinite(usd) && usd > 0) parts.push(`$${usd.toFixed(2)}`);
  if (Number.isFinite(usdFoil) && usdFoil > 0) parts.push(`Foil $${usdFoil.toFixed(2)}`);
  if (!parts.length) return '<div class="version-tile-price version-tile-price--muted">—</div>';
  return `<div class="version-tile-price">${parts.join(' · ')}</div>`;
}

function _versionPickerPriceHtmlFromCollection(card) {
  const nf = parseFloat(card?.priceTCG) || 0;
  const fo = parseFloat(card?.priceTCGFoil) || 0;
  if (card?.foil && fo > 0) return `<div class="version-tile-price">$${fo.toFixed(2)} foil</div>`;
  if (nf > 0) return `<div class="version-tile-price">$${nf.toFixed(2)}</div>`;
  if (fo > 0) return `<div class="version-tile-price">Foil $${fo.toFixed(2)}</div>`;
  return '<div class="version-tile-price version-tile-price--muted">—</div>';
}

function renderVersionPickerTiles() {
  const el = document.getElementById('versionPickerResults');
  if (!el || !_versionPickerState) return;
  const { prints, currentCard } = _versionPickerState;

  const pool = _ownershipCollection();
  const withOwnership = prints.map((c, idx) => {
    const breakdown = window.Ownership?.ownedPrintingBreakdown
      ? window.Ownership.ownedPrintingBreakdown(pool, c.id)
      : (() => {
        const ownedPrintings = pool.filter(col => col.scryfallId === c.id);
        return {
          ownedQty: ownedPrintings.reduce((sum, col) => sum + (col.qty || 1), 0),
          ownedFoilQty: ownedPrintings.filter(col => col.foil).reduce((sum, col) => sum + (col.qty || 1), 0),
          ownedNonFoilQty: ownedPrintings.filter(col => !col.foil).reduce((sum, col) => sum + (col.qty || 1), 0),
        };
      })();
    const { ownedQty, ownedFoilQty, ownedNonFoilQty } = breakdown;
    const usedFoilQty = getAllocatedDeckQtyForKey(c.id + '_f');
    const usedNonFoilQty = getAllocatedDeckQtyForKey(c.id + '_n');
    const availableFoilQty = Math.max(0, ownedFoilQty - usedFoilQty);
    const availableNonFoilQty = Math.max(0, ownedNonFoilQty - usedNonFoilQty);
    return {
      c,
      idx,
      isOwned: ownedQty > 0,
      ownedQty,
      ownedFoilQty,
      ownedNonFoilQty,
      usedFoilQty,
      usedNonFoilQty,
      availableFoilQty,
      availableNonFoilQty,
      isCurrent: currentCard?.scryfallId === c.id
    };
  });

  const ownershipOn = isDeckOwnershipEnabled();
  const filtered = withOwnership.filter(item =>
    !ownershipOn ? true :
    (_versionPickerFilter === 'owned' ? item.isOwned :
      _versionPickerFilter === 'unowned' ? !item.isOwned : true)
  );

  const countEl = document.getElementById('versionPickerCount');
  if (countEl) countEl.textContent = `${filtered.length} shown · ${withOwnership.length} total`;

  el.innerHTML = filtered.map(({ c, idx, isOwned, ownedQty, ownedFoilQty, ownedNonFoilQty, usedFoilQty, usedNonFoilQty, availableFoilQty, availableNonFoilQty, isCurrent }) => {
    const img = c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal
      || c.image_uris?.large || c.card_faces?.[0]?.image_uris?.large || '';
    const setName = _escapeVersionPickerText(c.set_name);
    const setCode = _escapeVersionPickerText((c.set || '').toUpperCase());
    const num = _escapeVersionPickerText(c.collector_number);
    const ownedLabel = isOwned
      ? `Owned ${ownedQty}× · Used ${usedNonFoilQty + usedFoilQty} · Avail ${availableNonFoilQty + availableFoilQty}`
      : 'Unowned';
    return `<div class="version-tile${isCurrent ? ' is-current' : ''}" data-idx="${idx}">
      <div class="version-tile-img-wrap">
        ${img
          ? `<img src="${escapeHtml(img)}" loading="lazy" alt="${setName}">`
          : `<div class="version-tile-placeholder">${setName}</div>`}
      </div>
      ${_versionPickerPriceHtmlFromScryfall(c)}
      <div class="version-tile-meta">${setName}</div>
      <div class="version-tile-meta-sub">${setCode} #${num}</div>
      ${ownershipOn ? `<div class="version-tile-owned${isOwned ? ' is-owned' : ''}">${ownedLabel}</div>` : ''}
      ${isCurrent ? '<div class="version-tile-badge">Current</div>' : ''}
    </div>`;
  }).join('') || '<div style="grid-column:1/-1;padding:1rem;color:var(--text3)">No printings found for this filter</div>';
}

function _resolveVersionPickerCurrentCard(mode, deckId, cardUid) {
  if (mode === 'collection') {
    return (collection || []).find(c =>
      c.uid === cardUid || c.scryfallId === cardUid || _cardMatchesRef(c, cardUid)
    ) || null;
  }
  const deck = (decks || []).find(d => d.id === deckId) || getActiveDeck();
  return deck ? getDeckCardByUid(deck, cardUid) : null;
}

/** Open printing picker from the universal card inspector (collection or deck builder). */
function openVersionPickerFromCardDetail() {
  const uid = typeof _cardDetailCurrentUid !== 'undefined' ? _cardDetailCurrentUid : null;
  if (!uid) return;

  let card = (collection || []).find(c => c.uid === uid || c.scryfallId === uid || _cardMatchesRef(c, uid));
  const deck = typeof getActiveDeck === 'function' ? getActiveDeck() : null;
  if (!card && deck) card = getDeckCardByUid(deck, uid);
  if (!card) return;

  const cardKey = typeof getCardInventoryKey === 'function' ? getCardInventoryKey(card) : uid;
  const name = card.name || 'Card';
  const onDeckTab = typeof _isDeckBuilderMainTabActive === 'function' && _isDeckBuilderMainTabActive();
  const activeDeckCard = deck && typeof _findActiveDeckSlotByCardKey === 'function'
    ? _findActiveDeckSlotByCardKey(deck, cardKey)
    : null;

  if (activeDeckCard && onDeckTab && deck) {
    openVersionPicker(deck.id, activeDeckCard.uid || uid, name, { mode: 'deck' });
    return;
  }

  const collRow = (collection || []).find(c => c.uid === uid || _cardMatchesRef(c, uid));
  if (collRow) {
    openVersionPicker(null, collRow.uid, name, { mode: 'collection' });
    return;
  }

  if (activeDeckCard && deck) {
    openVersionPicker(deck.id, activeDeckCard.uid || uid, name, { mode: 'deck' });
  }
}

async function openVersionPicker(deckId, cardUid, cardName, opts = {}) {
  const mode = opts.mode || (deckId ? 'deck' : 'collection');
  _versionPickerFilter = 'all';
  _versionPickerTarget = { mode, deckId: deckId || null, cardUid };
  _ownedSuggestionCandidates = null;
  setVersionPickerFiltersVisible(isDeckOwnershipEnabled());
  document.getElementById('versionPickerTitle').textContent = cardName + ' — Choose Printing';
  document.querySelectorAll('#versionFilterAll,#versionFilterOwned,#versionFilterUnowned')
    .forEach(b => b.classList.remove('active'));
  document.getElementById('versionFilterAll')?.classList.add('active');
  const countEl = document.getElementById('versionPickerCount');
  if (countEl) countEl.textContent = '';
  const el = document.getElementById('versionPickerResults');
  el.innerHTML = '<div style="grid-column:1/-1;padding:1rem;text-align:center"><div class="spinner" style="margin:0 auto"></div></div>';
  document.getElementById('versionPickerModal').classList.add('open');

  try {
    const currentCard = _resolveVersionPickerCurrentCard(mode, deckId, cardUid);

    let prints = [];
    // Both lookups go through our own endpoints so every printing arrives priced off the
    // price log; picking a version writes that price onto the deck card below.
    if (currentCard?.scryfallId) {
      // Fetch the card to get oracle_id → finds ALL printings including renamed SL versions
      const cardData = await fetchCardById(currentCard.scryfallId);
      const oracleId = cardData?.oracle_id || cardData?.oracleId;
      if (oracleId) {
        const res = await fetch(`/api/scryfall/search?q=${encodeURIComponent('oracleid:' + oracleId)}&unique=prints&order=released`);
        const data = await res.json();
        prints = data.data || [];
      }
    }
    // Fallback: search by front-face name only (handles DFCs like "Realm-Cloaked Giant // Cast Off")
    if (!prints.length) {
      const searchName = cardName.includes('//') ? cardName.split('//')[0].trim() : cardName;
      const res = await fetch(`/api/scryfall/search?q=${encodeURIComponent('!"' + searchName + '"')}&unique=prints&order=released`);
      const data = await res.json();
      prints = data.data || [];
    }

    _versionPickerState = { prints, currentCard };
    renderVersionPickerTiles();

    el.onclick = e => {
      const tile = e.target.closest('.version-tile');
      if (!tile) return;
      const c = prints[+tile.dataset.idx];
      if (c) applyCardVersion(c);
    };
  } catch(err) {
    el.innerHTML = `<div style="grid-column:1/-1;padding:1rem;color:var(--red)">Failed to load printings — ${err.message}</div>`;
  }
}

function _findCollectionRowForDeckCard(deckCard) {
  if (_useOwnerCollectionForOwnership()) return null;
  if (!deckCard || !Array.isArray(collection) || !collection.length) return null;
  const refs = [deckCard.uid, deckCard.scryfallId, getCardInventoryKey(deckCard)].filter(Boolean);
  for (const ref of refs) {
    const hit = collection.find(c => _cardMatchesRef(c, ref));
    if (hit) return hit;
  }
  const nameKey = (deckCard.name || '').trim().toLowerCase();
  if (!nameKey) return null;
  return collection.find(c => (c.name || '').trim().toLowerCase() === nameKey) || null;
}

/**
 * The finish a printing can actually be had in. Printings are not interchangeable here:
 * an alt-art or ripple-foil version is often sold foil-only, and an etched one has no plain
 * version at all. Carrying the old slot's finish onto the new printing therefore minted a
 * copy that does not exist — and the price log prices the finishes a printing was really
 * sold in, so that copy had no price either, which is what made a re-printed card read as
 * nothing in the collection and count as $0 toward the deck.
 *
 * Etched has no inventory key of its own (uids are `_n` / `_f`), so it rides with foil.
 * @returns {boolean} true when the copy should be foil
 */
function _finishOfferedByPrinting(sc, wantFoil) {
  const finishes = Array.isArray(sc?.finishes)
    ? sc.finishes.map(f => String(f || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (!finishes.length) return !!wantFoil; // nothing to go on — the caller's finish stands
  if (wantFoil && finishes.includes('foil')) return true;
  if (!wantFoil && finishes.includes('nonfoil')) return false;
  return !finishes.includes('nonfoil');
}

function _applyScryfallPrintingFields(card, sc) {
  if (!card || !sc) return;
  const foil = _finishOfferedByPrinting(sc, card.foil);
  const qty = card.qty || 1;
  let entry = null;
  if (typeof cardToEntry === 'function' && typeof applyEntryMetadataToCard === 'function') {
    entry = cardToEntry(sc, qty);
    applyEntryMetadataToCard(card, entry);
    card.scryfallId = sc.id;
    card.uid = sc.id + (foil ? '_f' : '_n');
    card.qty = qty;
    card.foil = foil;
    if (typeof ensureCardMetadata === 'function') ensureCardMetadata(card);
  } else {
    const imgS = sc.image_uris?.small || sc.card_faces?.[0]?.image_uris?.small || null;
    const imgN = sc.image_uris?.normal || sc.card_faces?.[0]?.image_uris?.normal || null;
    card.scryfallId = sc.id;
    card.uid = sc.id + (foil ? '_f' : '_n');
    card.name = sc.name || card.name;
    card.image = imgS || card.image;
    card.imageLarge = imgN || card.imageLarge;
    card.set = sc.set || card.set;
    card.setName = sc.set_name || card.setName;
    card.number = sc.collector_number || card.number;
    card.rarity = sc.rarity || card.rarity;
    card.foil = foil;
  }
  // A version change is a different printing, so its price replaces the old printing's
  // outright — including when we don't know it yet (null), which the price-log pass then
  // fills. This used to read sc.prices directly and set priceTCG = 0 on every printing
  // Scryfall had no usd for, because parseFloat(undefined || 0) is a finite 0.
  card.priceTCG = entry ? (entry.priceTCG ?? null) : null;
  card.priceTCGFoil = entry ? (entry.priceTCGFoil ?? null) : null;
  card.priceCK = entry ? (entry.priceCK ?? null) : null;
  card.priceCKFoil = entry ? (entry.priceCKFoil ?? null) : null;
}

/** When a deck printing changes, update the matching collection row to the same printing. */
function _syncCollectionPrintingFromDeckChange(collRow, sc) {
  if (!collRow || !sc || typeof cardToEntry !== 'function') return false;
  const foil = _finishOfferedByPrinting(sc, collRow.foil);
  const qty = collRow.qty || 1;
  const fresh = cardToEntry(sc, qty);
  fresh.foil = foil;
  fresh.uid = sc.id + (foil ? '_f' : '_n');
  fresh.customTags = collRow.customTags;
  fresh.addedAt = collRow.addedAt;
  fresh.qty = qty;

  const conflict = collection.find(c => c !== collRow && c.uid === fresh.uid);
  if (conflict) {
    conflict.qty = (conflict.qty || 0) + qty;
    const idx = collection.indexOf(collRow);
    if (idx >= 0) collection.splice(idx, 1);
  } else {
    Object.assign(collRow, fresh);
  }
  return true;
}

function _deckSlotMatchesPrintingChange(card, oldUid, oldKey, oldNameKey) {
  if (!card) return false;
  if (_cardMatchesRef(card, oldUid)) return true;
  if (oldKey && getCardInventoryKey(card) === oldKey) return true;
  if (oldNameKey && (card.name || '').trim().toLowerCase() === oldNameKey) return true;
  return false;
}

function _syncDeckSlotsForPrintingChange(oldUid, oldKey, oldNameKey, sc) {
  let changed = false;
  (decks || []).forEach(deck => {
    const pools = _deckAllZoneCards(deck);
    pools.forEach(card => {
      if (!_deckSlotMatchesPrintingChange(card, oldUid, oldKey, oldNameKey)) return;
      _applyScryfallPrintingFields(card, sc);
      if (card.isCommander) {
        deck.commanderImage = card.imageLarge || card.image || deck.commanderImage;
        deck.commander = card.name;
      }
      changed = true;
    });
  });
  return changed;
}

function applyCollectionCardVersion(sc) {
  if (!_versionPickerTarget) return;
  const { cardUid } = _versionPickerTarget;
  const collRow = (collection || []).find(c =>
    c.uid === cardUid || c.scryfallId === cardUid || _cardMatchesRef(c, cardUid)
  );
  if (!collRow) return;

  const oldUid = collRow.uid;
  const oldKey = getCardInventoryKey(collRow);
  const oldNameKey = (collRow.name || '').trim().toLowerCase();
  const foil = !!collRow.foil;

  _syncCollectionPrintingFromDeckChange(collRow, sc);
  const newUid = sc.id + (_finishOfferedByPrinting(sc, foil) ? '_f' : '_n');

  const deckChanged = _syncDeckSlotsForPrintingChange(oldUid, oldKey, oldNameKey, sc);

  save('collection');
  if (typeof renderCollection === 'function') renderCollection();
  if (typeof updateStats === 'function') updateStats();

  if (deckChanged) {
    save('decks');
    if (typeof renderDecks === 'function') renderDecks();
    const deck = getActiveDeck();
    if (deck && typeof renderDeckList === 'function') renderDeckList(deck);
    if (typeof renderActiveDeck === 'function') renderActiveDeck();
    scheduleEDHRECRefresh();
  }

  closeVersionPicker();
  const setLabel = sc.set_name || sc.set?.toUpperCase() || 'new';
  showNotif(deckChanged
    ? `Updated to ${setLabel} printing (decks too)`
    : `Updated to ${setLabel} printing`);

  if (newUid && typeof openCardDetail === 'function') {
    const nav = typeof _cardDetailNavMode !== 'undefined' ? _cardDetailNavMode : undefined;
    openCardDetail(newUid, nav);
  }
}

/**
 * After a deck slot's printing changes, its inventory key (scryfallId + finish) changes
 * too. If another slot in the SAME zone already holds that exact printing + finish, fold
 * the two together so we don't end up with two slots sharing one key (which would break
 * qty editing, since lookups match the first slot only).
 */
function _mergeDuplicateDeckSlotAfterPrintingChange(deck, card) {
  if (!deck || !card) return;
  const key = getCardInventoryKey(card);
  const zones = [deck.cards, _deckMaybeBoard(deck), _deckMatchSideboard(deck)];
  for (const zone of zones) {
    if (!Array.isArray(zone) || !zone.includes(card)) continue;
    const dupIdx = zone.findIndex(c => c !== card && getCardInventoryKey(c) === key);
    if (dupIdx >= 0) {
      card.qty = (card.qty || 1) + (zone[dupIdx].qty || 1);
      zone.splice(dupIdx, 1);
    }
    break;
  }
}

/**
 * Re-printing a deck slot moves the copies that BACK that slot to the new printing in the
 * collection too — but only those copies. If you own 4 of printing X and re-print one deck
 * slot (qty N), N copies move from X to Y and the rest stay on X. Matching is by the exact
 * old printing + finish (never by name), so unrelated copies are never touched. Returns true
 * if the collection changed.
 */
function _transferCollectionCopyForDeckReprint(oldSid, foil, sc, moveQty, template) {
  if (typeof _useOwnerCollectionForOwnership === 'function' && _useOwnerCollectionForOwnership()) return false;
  if (!oldSid || !sc || !sc.id || oldSid === sc.id) return false;
  if (!Array.isArray(collection) || !(moveQty > 0)) return false;
  const f = !!foil;
  const oldUid = oldSid + (f ? '_f' : '_n');
  const oldRow = collection.find(c => c.uid === oldUid)
    || collection.find(c => c.scryfallId === oldSid && !!c.foil === f);
  if (!oldRow) return false; // this deck slot wasn't owned in that printing → nothing to move

  const move = Math.min(moveQty, oldRow.qty || 1);
  if (!(move > 0)) return false;

  // Remove the moved copies from the old-printing row.
  if ((oldRow.qty || 1) <= move) {
    const idx = collection.indexOf(oldRow);
    if (idx >= 0) collection.splice(idx, 1);
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('remove', oldRow, oldRow.qty || 1);
  } else {
    oldRow.qty = (oldRow.qty || 1) - move;
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('remove', oldRow, move);
  }

  // Add them to the new-printing row, creating it if needed. The finish follows the copies
  // only as far as the new printing sells it — moving a plain copy onto a foil-only version
  // has to land foil, or the row is a card that was never made and carries no price.
  const newF = _finishOfferedByPrinting(sc, f);
  const newUid = sc.id + (newF ? '_f' : '_n');
  const newRow = collection.find(c => c.uid === newUid)
    || collection.find(c => c.scryfallId === sc.id && !!c.foil === newF);
  if (newRow) {
    newRow.qty = (newRow.qty || 0) + move;
    newRow.addedAt = Date.now();
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', newRow, move);
  } else {
    // `template` is the already-built card for this printing, for callers that have one and
    // only a stub `sc` (the commander picker reusing an owned copy as its template).
    const fresh = template ? { ...template }
      : (typeof cardToEntry === 'function') ? cardToEntry(sc, move) : { ...oldRow };
    fresh.scryfallId = sc.id;
    fresh.foil = newF;
    fresh.uid = newUid;
    fresh.qty = move;
    fresh.addedAt = Date.now();
    fresh.firstAddedAt = Number(oldRow.firstAddedAt || oldRow.addedAt) || Date.now();
    // Carry over the user's metadata from the copies that moved.
    if (oldRow.customTags) fresh.customTags = oldRow.customTags;
    if (oldRow.roleTags) fresh.roleTags = oldRow.roleTags;
    if (oldRow.starred != null) fresh.starred = oldRow.starred;
    collection.push(fresh);
    if (typeof recordCollectionEvent === 'function') recordCollectionEvent('add', fresh, move);
  }
  return true;
}

function applyDeckCardVersion(sc) {
  if (!_versionPickerTarget) return;
  const { cardUid, deckId } = _versionPickerTarget;
  const deck = (decks || []).find(d => d.id === deckId) || getActiveDeck();
  if (!deck) return;
  const card = getDeckCardByUid(deck, cardUid);
  if (!card) return;

  // Capture this slot's printing/finish/qty BEFORE re-printing so we can move exactly the
  // copies that back this deck slot in the collection — not every copy you own.
  const oldSid = card.scryfallId;
  const foil = !!card.foil;
  const moveQty = card.qty || 1;

  _applyScryfallPrintingFields(card, sc);
  _mergeDuplicateDeckSlotAfterPrintingChange(deck, card);

  if (card.isCommander) {
    deck.commanderImage = card.imageLarge || card.image || deck.commanderImage;
    deck.commander = card.name;
  }

  const collectionMoved = _transferCollectionCopyForDeckReprint(oldSid, foil, sc, moveQty);
  if (collectionMoved) {
    save('collection');
    if (typeof renderCollection === 'function') renderCollection();
    if (typeof updateStats === 'function') updateStats();
  }

  save('decks');
  renderDecks();
  renderDeckList(deck);
  scheduleEDHRECRefresh();
  closeVersionPicker();
  const setLabel = sc.set_name || sc.set?.toUpperCase() || 'new';
  showNotif(collectionMoved
    ? `Updated to ${setLabel} printing (collection too)`
    : `Updated to ${setLabel} printing`);

  if (typeof openCardDetail === 'function') {
    const nav = typeof _cardDetailNavMode !== 'undefined' ? _cardDetailNavMode : undefined;
    openCardDetail(card.uid || card.scryfallId, nav);
  }
}

function applyCardVersion(sc) {
  if (!_versionPickerTarget) return;
  if (_versionPickerTarget.mode === 'collection') {
    applyCollectionCardVersion(sc);
    return;
  }
  applyDeckCardVersion(sc);
}

function closeVersionPicker() {
  document.getElementById('versionPickerModal').classList.remove('open');
  _versionPickerTarget = null;
  _versionPickerState = null;
  _ownedSuggestionCandidates = null;
  setVersionPickerFiltersVisible(isDeckOwnershipEnabled());
}

// ── Deck Similarity ───────────────────────────────────────────────────────────

let _simLoadedDeckId = null;

function _simAutoLoad() {
  const deck = getActiveDeck();
  if (!deck || deck.id === _simLoadedDeckId) return;
  loadDeckSimilarity();
}

async function loadDeckSimilarity() {
  const deck  = getActiveDeck();
  const panel = document.getElementById('simPanel');
  if (!deck || !panel) return;

  _simLoadedDeckId = deck.id;

  const commander = deck.cards.find(c => c.isCommander)?.name || deck.commander;
  if (!commander) {
    panel.innerHTML = '<p style="color:var(--text3);font-size:0.85rem;margin:0">No commander found in this deck.</p>';
    return;
  }

  panel.innerHTML = '<p style="color:var(--text3);font-size:0.85rem;margin:0">Loading…</p>';

  const base   = (document.querySelector('meta[name="mtg-api-base"]')?.content ?? '/api').replace(/\/$/, '');
  const encCmd = encodeURIComponent(commander);
  const safeJson = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };

  const [edhrecRes, preconRes, archiveRes] = await Promise.allSettled([
    safeJson(`${base}/decks/edhrec-similarity?commander=${encCmd}`),
    safeJson(`${base}/decks/precon-similarity?commander=${encCmd}`),
    safeJson(`${base}/decks/archive-similarity?commander=${encCmd}&deckId=${encodeURIComponent(deck.id)}`),
  ]);

  const edhrecData  = edhrecRes.status  === 'fulfilled' ? edhrecRes.value  : { error: edhrecRes.reason?.message ?? 'Request failed' };
  const archiveData = archiveRes.status === 'fulfilled' ? archiveRes.value : { error: archiveRes.reason?.message ?? 'Request failed' };
  // The precon section only exists for commanders that fronted one, so a failed
  // request draws nothing rather than an error where most decks show no section.
  const preconData  = preconRes.status  === 'fulfilled' ? preconRes.value  : null;
  if (preconRes.status === 'rejected') console.warn('Precon match unavailable:', preconRes.reason?.message);

  panel.innerHTML = _simRenderHTML(deck, commander, edhrecData, archiveData, preconData);
}


function _simIsLand(card) {
  const t = (card.typeLine || card.type || card.type_line || '').toLowerCase();
  return t.includes('land');
}

function _simJaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const name of setA) if (setB.has(name)) intersection++;
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Non-commander, non-land cards that count toward similarity / EDHREC alignment.
 * Includes planned Adds when the feature is on. Deduped by lowercase name so a
 * card present in both mainboard and Adds is counted once.
 */
function _simDeckCardsForCompare(deck) {
  const byName = new Map(); // lower name → card (prefer mainboard entry)
  for (const c of (deck.cards || [])) {
    if (!c || c.isCommander || _simIsLand(c)) continue;
    const key = String(c.name || '').trim().toLowerCase();
    if (!key || byName.has(key)) continue;
    byName.set(key, c);
  }
  if (typeof _deckSwapsEnabled === 'function' && _deckSwapsEnabled()
      && typeof _deckPlannedAdds === 'function') {
    for (const c of _deckPlannedAdds(deck)) {
      if (!c || c.isCommander || _simIsLand(c)) continue;
      const key = String(c.name || '').trim().toLowerCase();
      if (!key || byName.has(key)) continue;
      byName.set(key, c);
    }
  }
  return [...byName.values()];
}

function _simDeckNameSet(deck) {
  return new Set(_simDeckCardsForCompare(deck).map(c => String(c.name || '').toLowerCase()));
}

/** Inventory keys for planned Cuts — Cuts stay on the mainboard until applied. */
function _simPlannedCutKeys(deck) {
  const keys = new Set();
  if (!(typeof _deckSwapsEnabled === 'function' && _deckSwapsEnabled())) return keys;
  if (typeof _deckPlannedCuts !== 'function') return keys;
  for (const c of _deckPlannedCuts(deck)) {
    const k = typeof getCardInventoryKey === 'function'
      ? getCardInventoryKey(c)
      : (c?.uid || c?.scryfallId || '');
    if (k) keys.add(k);
  }
  return keys;
}

function _simCardInPlannedCuts(card, cutKeys) {
  if (!card || !cutKeys?.size) return false;
  const k = typeof getCardInventoryKey === 'function'
    ? getCardInventoryKey(card)
    : (card.uid || card.scryfallId || '');
  return !!(k && cutKeys.has(k));
}

// ── Precon match ──────────────────────────────────────────────────────────────
// Every Commander precon is published here as a public deck, so a commander that
// fronted one has a real list to diff against. The comparison is by card name, so
// printings never matter, and by count, so a mana base that swapped ten Forests
// for ten duals reads as twenty changes rather than none.

/**
 * Match key for a card name. Lowercased, and cut to the front face: a transform
 * or meld card is written "Gisela, the Broken Blade // Brisela, Voice of
 * Nightmares" by one source and "Gisela, the Broken Blade" by another, and those
 * are the same card. A front face names exactly one card, so this can't collide.
 */
function _simNameKey(name) {
  return String(name || '').trim().toLowerCase().split(' // ')[0].trim();
}

/** Name-keyed multiset of the deck as it will be played: mainboard + planned adds − planned cuts. */
function _simDeckCounts(deck) {
  const counts = new Map(); // name key → { name, qty }
  const bump = (card, sign) => {
    const name = String(card?.name || '').trim();
    const key = _simNameKey(name);
    if (!key) return;
    const cur = counts.get(key) || { name, qty: 0 };
    cur.qty += sign * (card.qty || 1);
    counts.set(key, cur);
  };
  for (const c of (deck.cards || [])) bump(c, 1);
  if (_deckSwapsEnabled()) {
    for (const c of _deckPlannedAdds(deck)) bump(c, 1);
    // Planned cuts are still on the mainboard, so they have to come back off here.
    for (const c of _deckPlannedCuts(deck)) bump(c, -1);
  }
  for (const [key, v] of counts) if (v.qty <= 0) counts.delete(key);
  return counts;
}

/** Your list against one precon: cards in common, plus what you cut and what you added. */
function _simPreconDiff(deck, precon) {
  const mine = _simDeckCounts(deck);
  const theirs = new Map(); // name key → { name, qty }
  for (const c of (precon.cards || [])) {
    const name = String(c?.name || '').trim();
    const key = _simNameKey(name);
    if (!key) continue;
    const cur = theirs.get(key) || { name, qty: 0 };
    cur.qty += c.qty || 1;
    theirs.set(key, cur);
  }

  let matched = 0, total = 0;
  const cuts = [];
  for (const [key, t] of theirs) {
    total += t.qty;
    const hit = Math.min(mine.get(key)?.qty || 0, t.qty);
    matched += hit;
    if (t.qty > hit) cuts.push({ name: t.name, qty: t.qty - hit });
  }
  const adds = [];
  for (const [key, m] of mine) {
    const extra = m.qty - (theirs.get(key)?.qty || 0);
    if (extra > 0) adds.push({ name: m.name, qty: extra });
  }

  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    matched, total,
    pct: total ? Math.round((matched / total) * 100) : 0,
    cuts: cuts.sort(byName),
    adds: adds.sort(byName),
  };
}

/**
 * Chips carry the card name and uid in attributes rather than inline call
 * arguments: a handful of real card names contain a double quote
 * (Kongming, "Sleeping Dragon") and would otherwise close the onclick attribute.
 */
function simAddToMaybeFromChip(btn) {
  const name = btn?.closest?.('[data-card-name]')?.getAttribute('data-card-name');
  if (name) simAddToMaybe(btn, name);
}

function simRemoveFromDeckChip(btn) {
  const uid = btn?.closest?.('[data-card-uid]')?.getAttribute('data-card-uid');
  if (uid) simRemoveFromDeck(btn, uid);
}

function _simPreconChipsHTML(items, kind, mainByName) {
  return `<ul class="card-chip-row">${items.map(it => {
    const qtyTag = it.qty > 1 ? ` <em>&times;${it.qty}</em>` : '';
    const nameBtn = `<button type="button" class="card-chip-name" onclick="openCardDetailFromSimChip(this)">${escapeHtml(it.name)}${qtyTag}</button>`;
    if (kind === 'cut') {
      return `<li class="sim-chip sim-chip--missing card-chip" data-card-name="${escapeHtml(it.name)}" title="In the precon, not in your deck">`
        + nameBtn
        + `<button type="button" class="sim-chip-btn" onclick="simAddToMaybeFromChip(this)" title="Add to maybe board">+</button></li>`;
    }
    const card = mainByName.get(_simNameKey(it.name));
    const uid = card ? (typeof getCardInventoryKey === 'function' ? getCardInventoryKey(card) : (card.uid || card.scryfallId || '')) : '';
    const cutTitle = _deckSwapsEnabled()
      ? 'Mark as a planned cut — cut from Cuts zone or apply all swaps'
      : 'Remove from deck';
    // Planned adds have no mainboard slot to remove, so those chips are read-only.
    return `<li class="sim-chip sim-chip--spice card-chip" data-card-name="${escapeHtml(it.name)}"${uid ? ` data-card-uid="${escapeHtml(uid)}"` : ''} title="Not in the precon">`
      + nameBtn
      + (uid ? `<button type="button" class="sim-chip-btn sim-chip-btn--remove" onclick="simRemoveFromDeckChip(this)" title="${cutTitle}">&minus;</button>` : '')
      + `</li>`;
  }).join('')}</ul>`;
}

function _simPreconSectionHTML(deck, preconData) {
  const list = Array.isArray(preconData?.decks) ? preconData.decks : [];
  if (!list.length) return '';

  const scored = list.map(p => ({ ...p, ..._simPreconDiff(deck, p) }))
    .sort((a, b) => b.pct - a.pct);
  const best = scored[0];
  if (!best.total) return '';

  const col = _lgxVerdictColor(best.pct / 100); // blue = close to the precon, purple = rebuilt
  const mainByName = new Map();
  for (const c of (deck.cards || [])) {
    const key = _simNameKey(c?.name);
    if (key && !mainByName.has(key)) mainByName.set(key, c);
  }
  const others = scored.slice(1);

  return `
<div class="sim-section">
  <div class="sim-section-title">Precon Match — <strong>${escapeHtml(best.deck_name)}</strong>
    ${best.subtitle ? `<span class="sim-meta">${escapeHtml(best.subtitle)}</span>` : ''}
  </div>
  <div class="sim-score-row">
    <div class="sim-score-bar-wrap"><div class="sim-score-bar" style="width:${best.pct}%;background:${col}"></div></div>
    <span class="sim-score-label" style="color:${col}">${best.pct}%</span>
  </div>
  <p class="sim-note">${best.matched} of the precon's ${best.total} cards are still in your deck (by name — any printing counts)</p>
  ${best.cuts.length ? `
  <div class="sim-subsection-title">Cut from the precon <span class="sim-meta">(${best.cuts.reduce((s, c) => s + c.qty, 0)} cards)</span></div>
  ${_simPreconChipsHTML(best.cuts, 'cut', mainByName)}` : ''}
  ${best.adds.length ? `
  <div class="sim-subsection-title">Added to the precon <span class="sim-meta">(${best.adds.reduce((s, c) => s + c.qty, 0)} cards)</span></div>
  ${_simPreconChipsHTML(best.adds, 'add', mainByName)}` : ''}
  ${others.length ? `
  <div class="sim-subsection-title">Other precons with this commander</div>
  <div class="sim-archive-list">${others.map(p => {
    const c = _lgxVerdictColor(p.pct / 100);
    return `<div class="sim-archive-row">
      <div class="sim-archive-name">${escapeHtml(p.deck_name)}</div>
      <div class="sim-score-bar-wrap" style="flex:1;max-width:160px"><div class="sim-score-bar" style="width:${p.pct}%;background:${c}"></div></div>
      <span class="sim-score-label" style="color:${c};min-width:38px">${p.pct}%</span>
      <span class="sim-meta">${p.matched} shared</span>
    </div>`;
  }).join('')}</div>` : ''}
</div>`;
}

function _simRenderHTML(deck, commander, edhrecData, archiveData, preconData) {
  const parts = [];

  // ── EDHREC ────────────────────────────────────────────────────────────────
  if (edhrecData?.error) {
    parts.push(`<div class="sim-section"><div class="sim-section-title">EDHREC</div><p class="sim-note">${edhrecData.error}</p></div>`);
  } else if (edhrecData?.cards) {
    const edhrecMap  = new Map(edhrecData.cards.map(c => [c.name.toLowerCase(), c]));
    const nonLands   = _simDeckCardsForCompare(deck);
    const deckNames  = new Set(nonLands.map(c => c.name.toLowerCase()));
    const found      = nonLands.map(c => edhrecMap.get(c.name.toLowerCase())).filter(Boolean);
    const score      = found.length ? Math.round(found.reduce((s, c) => s + c.inclusion, 0) / found.length) : 0;
    const coverage   = nonLands.length ? Math.round((found.length / nonLands.length) * 100) : 0;
    const scoreColor = _lgxVerdictColor(score / 100); // blue = aligned, purple = divergent

    const missing = edhrecData.cards
      .filter(c => c.inclusion >= 30 && !deckNames.has(c.name.toLowerCase()))
      .slice(0, 8);
    // Spicy = mainboard non-lands not in EDHREC; exclude planned Cuts (inventory key).
    // Cuts remain on the mainboard until applied, so they must be filtered explicitly.
    const cutKeys = _simPlannedCutKeys(deck);
    const spice = (deck.cards || [])
      .filter(c => !c.isCommander && !_simIsLand(c)
        && !edhrecMap.has(String(c.name || '').toLowerCase())
        && !_simCardInPlannedCuts(c, cutKeys));

    parts.push(`
<div class="sim-section">
  <div class="sim-section-title">EDHREC Alignment
    <span class="sim-meta">${edhrecData.num_decks.toLocaleString()} decks on EDHREC</span>
  </div>
  <div class="sim-score-row">
    <div class="sim-score-bar-wrap"><div class="sim-score-bar" style="width:${score}%;background:${scoreColor}"></div></div>
    <span class="sim-score-label" style="color:${scoreColor}">${score}%</span>
  </div>
  <p class="sim-note">${found.length} of ${nonLands.length} nonland cards appear in EDHREC data (${coverage}% coverage)</p>
  ${missing.length ? `
  <div class="sim-subsection-title">Top staples you're not running</div>
  <ul class="card-chip-row">${missing.map(c => {
    const attr = String(c.name || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const n = (c.name || '').replace(/'/g, "\\'");
    return `<li class="sim-chip sim-chip--missing card-chip" data-card-name="${attr}" title="${c.inclusion}% of ${escapeHtml(commander)} decks">`
      + `<button type="button" class="card-chip-name" onclick="openCardDetailFromSimChip(this)">${escapeHtml(c.name)} <em>${c.inclusion}%</em></button>`
      + `<button type="button" class="sim-chip-btn" onclick="simAddToMaybe(this,'${n}')" title="Add to maybe board">+</button></li>`;
  }).join('')}</ul>` : ''}
  ${spice.length ? `
  <div class="sim-subsection-title">Your spicy picks <span class="sim-meta">(not in EDHREC data)</span></div>
  <ul class="card-chip-row">${spice.map(c => {
    const id = (typeof getCardInventoryKey === 'function' ? getCardInventoryKey(c) : (c.uid || c.scryfallId || '')).replace(/'/g, "\\'");
    const detailId = (c.uid || c.scryfallId || '').replace(/'/g, "\\'");
    const swapsOn = _deckSwapsEnabled(deck);
    const cutTitle = swapsOn
      ? 'Mark as a planned cut — cut from Cuts zone or apply all swaps'
      : 'Remove from deck';
    return `<li class="sim-chip sim-chip--spice card-chip">`
      + `<button type="button" class="card-chip-name" onclick="openCardDetail('${detailId}')">${escapeHtml(c.name)}</button>`
      + `<button type="button" class="sim-chip-btn sim-chip-btn--remove" onclick="simRemoveFromDeck(this,'${id}')" title="${cutTitle}">&minus;</button></li>`;
  }).join('')}</ul>` : ''}
</div>`);
  }

  // ── Precon ────────────────────────────────────────────────────────────────
  // Drawn only for commanders that fronted a precon; everyone else sees nothing here.
  parts.push(_simPreconSectionHTML(deck, preconData));

  // ── Archive ───────────────────────────────────────────────────────────────
  if (archiveData?.error) {
    parts.push(`<div class="sim-section"><div class="sim-section-title">Archive</div><p class="sim-note">${archiveData.error}</p></div>`);
  } else if (archiveData) {
    const mySet = _simDeckNameSet(deck);
    const scored = (archiveData.decks ?? []).map(d => {
      const theirSet = new Set((d.card_names ?? []).map(n => n.toLowerCase()));
      return { ...d, similarity: _simJaccard(mySet, theirSet), shared: [...mySet].filter(n => theirSet.has(n)).length };
    }).sort((a, b) => b.similarity - a.similarity);

    const meta = scored.length === 0
      ? 'No other decks in the archive with this commander yet'
      : `${scored.length} other deck${scored.length !== 1 ? 's' : ''} in the archive`;

    parts.push(`
<div class="sim-section">
  <div class="sim-section-title">Archive Comparison — <strong>${escapeHtml(commander)}</strong>
    <span class="sim-meta">${meta}</span>
  </div>
  ${scored.length === 0
    ? '<p class="sim-note">Be the trendsetter — no one else has built this commander here yet.</p>'
    : `<div class="sim-archive-list">${scored.map(d => {
        const pct = Math.round(d.similarity * 100);
        const col = _lgxVerdictColor(d.similarity); // blue = similar, purple = far apart
        const who = d.is_own ? '(you)' : escapeHtml(d.owner_email.replace(/@.*$/, '@…'));
        return `<div class="sim-archive-row">
          <div class="sim-archive-name">${escapeHtml(d.deck_name)} <span class="sim-meta">${who}</span></div>
          <div class="sim-score-bar-wrap" style="flex:1;max-width:160px"><div class="sim-score-bar" style="width:${pct}%;background:${col}"></div></div>
          <span class="sim-score-label" style="color:${col};min-width:38px">${pct}%</span>
          <span class="sim-meta">${d.shared} shared</span>
        </div>`;
      }).join('')}</div>`
  }
</div>`);
  }

  return parts.join('') || '<p class="sim-note">No similarity data available.</p>';
}
