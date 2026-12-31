// The Archive's own playtest table (docs/31-playtest-table.md). Standalone: playtable.html loads this file alone.
//
// The rules engine (engine2/live) runs every seat on the server and sends its operations and questions here as
// Server-Sent Events (lib/playtable). This page keeps a picture of the table, draws it as playmats, plays each
// operation back with an animation at its own pace, and sends back what the person chooses.
//
// How it is drawn: every card that can be seen is one element in one layer over the whole page. `layout()` works
// out where each card belongs from the game state (its mat's row, a pile, the hand, the stack, the combat lane) and
// sets its place; the browser animates the move. So drawing, playing, attacking, blocking and dying are all the
// same thing: the state changes and the card travels to its new place.
(() => {
  'use strict';

  const API = '/api/playtable';
  const RATIO = 0.716;                       // a card's width over its height
  const BACK = '/styles/mtg-card-back.jpg';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const qs = new URLSearchParams(location.search);
  const short = n => String(n || '').split(',')[0].split(' // ')[0].trim();
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ICON = {
    sword: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 2.5 6 10M13.5 2.5v3M13.5 2.5h-3M4 8.5l3.5 3.5M5.5 10.5 2.5 13.5"/></svg>',
    shield: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 13 3.6v4.1c0 3-2.1 5.3-5 6.5-2.9-1.2-5-3.500-5-6.5V3.6z"/></svg>',
    hand: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="6" height="9" rx="1"/><path d="M8.5 5.2 12 4.300l1.800 7.200-4.300 1.100"/></svg>',
    lib: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.5" width="8" height="10.500" rx="1"/><path d="M5.500 13v.800h7.500V4.500"/></svg>',
    crown: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12h11l1-7-3.500 2.800L8 3.500 5 7.800 1.500 5z"/></svg>',
    x: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  };
  const pi = d => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PHASE_ICON = {
    untap: pi('<path d="M12.5 8a4.5 4.5 0 1 1-1.4-3.300"/><path d="M12.800 2.500v2.700h-2.700"/>'),
    upkeep: pi('<path d="M5 2.500h6M5 13.500h6M5.500 2.500c0 3 5 3.500 5 5.500s-5 2.500-5 5.500M10.500 2.500c0 3-5 3.500-5 5.500s5 2.500 5 5.500"/>'),
    draw: pi('<rect x="3" y="5" width="7" height="9" rx="1"/><path d="M6 5V3a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-2"/>'),
    main1: pi('<path d="M8 1.800l1.700 4.500 4.500 1.700-4.500 1.700L8 14.200l-1.700-4.500L1.800 8l4.500-1.700z"/>'),
    combat: pi('<path d="M2.500 2.500l7 7M2.500 2.500v2.500M2.500 2.500H5M13.500 2.500l-7 7M13.500 2.500v2.500M13.500 2.500H11M4 9.500l2.500 2.500M12 9.500l-2.500 2.500M3.500 13.500l2-2M12.500 13.500l-2-2"/>'),
    main2: pi('<path d="M6 2.500l1.200 3.300L10.500 7l-3.300 1.200L6 11.500 4.800 8.200 1.500 7l3.300-1.200z"/><path d="M12 9.500l.7 1.800 1.800.7-1.800.7-.7 1.800-.7-1.800-1.800-.7 1.800-.7z"/>'),
    end: pi('<path d="M13 9.500A5.500 5.500 0 0 1 6.500 3 5.500 5.500 0 1 0 13 9.500z"/>'),
  };
  const STEPS = [['untap', 'Untap'], ['upkeep', 'Upkeep'], ['draw', 'Draw'], ['main1', 'Main 1'], ['combat', 'Combat'], ['main2', 'Main 2'], ['end', 'End']];
  const STEP_GROUP = { untap: 'untap', upkeep: 'upkeep', draw: 'draw', main1: 'main1', combat: 'combat', attackers: 'combat', blockers: 'combat', damage: 'combat', end_combat: 'combat', main2: 'main2', end: 'end', cleanup: 'end' };
  const STEP_WORD = { untap: 'untap step', upkeep: 'upkeep', draw: 'draw step', main1: 'first main phase', combat: 'beginning of combat', attackers: 'declare attackers', blockers: 'declare blockers', damage: 'combat damage', end_combat: 'end of combat', main2: 'second main phase', end: 'end step', cleanup: 'cleanup' };
  const SEAT_HUES = ['110,168,255', '168,140,255', '79,216,189', '255,196,110'];   // the Archive's glass blue, purple, teal, gold

  // ── state ───────────────────────────────────────────────────────────────────
  const S = {
    id: null, me: 0, got: 0, replayTo: 0, fast: false, speed: 1,
    seats: [], cards: new Map(), info: new Map(), seq: 0,
    stack: [], stackSeq: 0,
    combat: null,                       // { seat, atk: Map(key → { def, target }), blocks: Map(attacker key → [blocker keys]) }
    turn: { seat: null, round: 0, step: null },
    prompt: null,                       // the open question: { kind: 'ask' | 'next', id, p }
    ui: null,                           // what the person has picked so far for it
    acts: new Map(),                    // card key → the legal actions on that card
    over: null, stops: { mine: [], theirs: [] }, auto: false,
  };
  const queue = [];
  let pumping = false, es = null, retry = 0;

  const seat = n => S.seats[n];
  const info = name => S.info.get(name) || S.info.get(String(name || '').split(' // ')[0]) || null;
  const typeOf = c => (c.tok && c.tok.typeLine) || (info(c.name) || {}).type || (c.faceDown ? 'Creature' : '');
  const isCreature = c => /\bCreature\b/.test(typeOf(c));
  const isLand = c => /\bLand\b/.test(typeOf(c)) && !isCreature(c);
  const who = n => (n === S.me ? 'You' : short(seat(n) ? seat(n).name : 'Player'));
  const rect = el => el.getBoundingClientRect();

  /**
   * A card's picture ('' until it is known). The server sends each card's picture from the archive's catalogue; a card
   * it has none for is asked of Scryfall by name, once, a few a second (Scryfall's own limit), and drawn when it answers.
   */
  function imgOf(name, version) {
    const i = info(name);
    if (i && i.img) return version === 'art' && /cards\.scryfall\.io\/normal\//.test(i.img) ? i.img.replace('/normal/', '/art_crop/') : i.img;
    needArt(name);
    return '';
  }
  const scryQ = [], artAsked = new Set();
  let scryBusy = false, artTimer = null;
  /** Scryfall, one request at a time with a pause between: resolves the JSON, or null. */
  function scry(url, body) {
    return new Promise(res => {
      scryQ.push({ url, res, body });
      if (scryBusy) return;
      scryBusy = true;
      (async () => {
        while (scryQ.length) {
          const j = scryQ.shift();
          // "slow down" (429, which a browser sees as a failed fetch: the refusal carries no CORS header) is waited
          // out and asked again, three times at most; "no such card" is an answer
          let r = null;
          try { r = await fetch(j.url, j.body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(j.body) } : undefined); } catch (_) { r = null; }
          if ((!r || r.status === 429) && (j.tries = (j.tries || 0) + 1) <= 3) { scryQ.unshift(j); await sleep(20000 * j.tries); continue; }
          let body = null;
          if (r && r.ok) { try { body = await r.json(); } catch (_) { body = null; } }
          j.res(body);
          await sleep(120);
        }
        scryBusy = false;
      })();
    });
  }
  /**
   * Pictures the server had none for are asked of Scryfall by name, many names in one request (its collection
   * lookup, 75 a time), and remembered in this browser, so a table shows real cards and asks for each only once.
   */
  const ART_KEY = 'playtable.art';
  let artMemo = {}; try { artMemo = JSON.parse(localStorage.getItem(ART_KEY) || '{}') || {}; } catch (_) { artMemo = {}; }
  const artWant = new Map();                                  // front-face name, lower case → the names it was asked under
  let artFlush = null;
  function gotArt(name, url, j) {
    const cur = S.info.get(name) || { type: (j && j.type_line) || '', cost: (j && j.mana_cost) || '', text: (j && j.oracle_text) || '', pt: j && j.power != null ? `${j.power}/${j.toughness}` : null };
    S.info.set(name, Object.assign({}, cur, { img: url }));
    for (const c of S.cards.values()) if (c.name === name || c.real === name) paint(c);
    clearTimeout(artTimer);
    artTimer = setTimeout(() => { if (!S.seats.length) return; renderHeads(); renderStack(); if (S.sheet) paintSheet(); layout(); }, 150);
  }
  function needArt(name) {
    const key = String(name || '').split(' // ')[0];
    if (!key || artAsked.has(name) || /^(face-down|foretold) /i.test(key)) return;
    artAsked.add(name);
    if (artMemo[key]) { setTimeout(() => gotArt(name, artMemo[key], null), 0); return; }
    const k = key.toLowerCase();
    artWant.set(k, (artWant.get(k) || []).concat(name));
    clearTimeout(artFlush);
    artFlush = setTimeout(async () => {
      const keys = [...artWant.keys()], asked = new Map(artWant);
      artWant.clear();
      for (let i = 0; i < keys.length; i += 75) {
        const j = await scry('https://api.scryfall.com/cards/collection', { identifiers: keys.slice(i, i + 75).map(n => ({ name: n })) });
        for (const cd of (j && j.data) || []) {
          const f = cd.image_uris || (cd.card_faces && cd.card_faces[0] && cd.card_faces[0].image_uris);
          if (!f || !f.normal) continue;
          const front = String(cd.name || '').split(' // ')[0];
          artMemo[front] = f.normal;
          for (const nm of asked.get(front.toLowerCase()) || []) gotArt(nm, f.normal, cd);
        }
      }
      try { const ks = Object.keys(artMemo); if (ks.length > 4000) for (const x of ks.slice(0, ks.length - 4000)) delete artMemo[x]; localStorage.setItem(ART_KEY, JSON.stringify(artMemo)); } catch (_) { /* private window */ }
    }, 140);
  }
  const bg = url => (url ? `background-image:url('${esc(url)}')` : '');
  /** Rules text with mana symbols drawn ({R} → Scryfall's symbol). */
  function rich(text) {
    return esc(text).replace(/\{([^}]{1,6})\}/g, (m, s) => `<img class="pt-sym" alt="${esc(m)}" src="https://svgs.scryfall.io/card-symbols/${encodeURIComponent(s.replace(/\//g, '').toUpperCase())}.svg">`);
  }

  /**
   * A token's picture: Scryfall's own token card of that name, colour and size (asked once per kind of token; the
   * archive's catalogue holds no tokens). Until it answers, and when it finds none, the token is a drawn card.
   */
  const tokArt = new Map();
  function tokenArt(c) {
    const t = c.tok;
    if (!t || t.copy || !t.name) return;
    const sig = [t.name, t.pt || '', (t.colors || []).join('')].join('|');
    const got = u => { if (u && S.cards.get(c.key) === c && !c.art) { c.art = u; paint(c); } };
    if (tokArt.has(sig)) { Promise.resolve(tokArt.get(sig)).then(got); return; }
    const [p, q] = String(t.pt || '').split('/');
    const query = `!"${t.name.replace(/"/g, '')}" t:token ${(t.colors || []).length ? 'c=' + t.colors.join('').toLowerCase() : 'c=c'}${t.pt ? ` pow=${p} tou=${q}` : ''}`;
    const ask = scry('https://api.scryfall.com/cards/search?order=released&q=' + encodeURIComponent(query))
      .then(j => { const hit = j && (j.data || []).find(x => x.image_uris && x.image_uris.normal); return hit ? hit.image_uris.normal : null; });
    tokArt.set(sig, ask);
    ask.then(u => { tokArt.set(sig, u); got(u); });
  }

  // ── the table: mats, rows, piles ────────────────────────────────────────────
  function build(seats) {
    S.seats = [];
    const order = [];                                        // the opponents, clockwise from the person's left
    for (let k = 1; k < seats.length; k++) order.push((S.me + k) % seats.length);
    for (const s of seats) {
      S.seats[s.seat] = { seat: s.seat, name: s.name, human: !!s.human, life: s.life, poison: 0, hand: s.hand, library: s.library, counters: {}, cmd: {}, des: {}, eliminated: false, hue: SEAT_HUES[(s.seat === S.me ? 0 : 1 + order.indexOf(s.seat)) % 4], el: null };
    }
    const opps = $('#ptOpps'), mine = $('#ptMine');
    opps.innerHTML = ''; mine.innerHTML = '';
    opps.dataset.n = String(order.length);
    for (const n of order) opps.appendChild(matEl(seat(n), false));
    mine.appendChild(matEl(seat(S.me), true));
    for (const s of seats) for (const c of s.commander || []) card(c, { seat: s.seat, zone: 'command' });
    $('#ptVs').textContent = 'vs ' + order.map(n => short(seat(n).name)).join(', ');
    renderHeads();
  }

  function matEl(s, mine) {
    const el = document.createElement('div');
    el.className = 'pt-mat' + (mine ? ' pt-mat-me' : '');
    el.dataset.seat = s.seat;
    el.style.setProperty('--seat', s.hue);
    const rows = mine ? ['creatures', 'others', 'lands'] : ['lands', 'others', 'creatures'];     // lands at the back, away from the middle of the table
    const pile = (zone, label, tiny) => `<button type="button" class="pt-pile" data-zone="${zone}" data-seat="${s.seat}" title="${mine ? 'Your' : esc(short(s.name)) + '’s'} ${label.toLowerCase()}" aria-label="${mine ? 'Your' : esc(short(s.name)) + '’s'} ${label.toLowerCase()}"><span class="pt-pile-label">${mine ? label : tiny}</span><span class="pt-pile-n" hidden></span></button>`;
    el.innerHTML = `<div class="pt-mat-art"></div>
      <div class="pt-head" data-player="${s.seat}"></div>
      <div class="pt-rows">${rows.map(r => `<div class="pt-row" data-row="${r}"><span class="pt-row-label">${r === 'creatures' ? 'Creatures' : r === 'lands' ? 'Lands' : 'Artifacts · Enchantments · Planeswalkers'}</span></div>`).join('')}</div>
      <div class="pt-piles">${pile('command', 'Command', 'Cmd')}${pile('library', 'Library', 'Lib')}${pile('graveyard', 'Graveyard', 'Grave')}${pile('exile', 'Exile', 'Exile')}</div>`;
    s.el = {
      mat: el, head: $('.pt-head', el), art: $('.pt-mat-art', el),
      rows: { creatures: $('[data-row="creatures"]', el), others: $('[data-row="others"]', el), lands: $('[data-row="lands"]', el) },
      piles: { command: $('[data-zone="command"]', el), library: $('[data-zone="library"]', el), graveyard: $('[data-zone="graveyard"]', el), exile: $('[data-zone="exile"]', el) },
    };
    return el;
  }

  function renderHeads() {
    for (const s of S.seats) {
      if (!s || !s.el) continue;
      const mine = s.seat === S.me;
      const cmd = Object.entries(s.cmd).filter(([, n]) => n > 0).map(([from, n]) => `<span class="pt-chip pt-chip-cmd" title="Commander damage taken from ${esc(short(seat(+from).name))}">${ICON.sword}${n}<i>${esc(short(seat(+from).name))}</i></span>`).join('');
      const ctr = Object.entries(s.counters || {}).filter(([, n]) => n > 0).map(([k, n]) => `<span class="pt-chip">${n} ${esc(k)}</span>`).join('');
      const des = [s.des.monarch ? `<span class="pt-chip pt-chip-gold">${ICON.crown}Monarch</span>` : '', s.des.initiative ? '<span class="pt-chip pt-chip-gold">Initiative</span>' : '', s.des.blessing ? '<span class="pt-chip">City’s blessing</span>' : '', s.des.ring ? `<span class="pt-chip">The Ring ${s.des.ring}/4</span>` : '', s.des.dayNight ? `<span class="pt-chip">${s.des.dayNight === 'night' ? 'Night' : 'Day'}</span>` : ''].join('');
      const handN = mine ? [...S.cards.values()].filter(c => c.zone === 'hand' && c.seat === S.me).length : s.hand;
      const art = imgOf(s.name, 'art');
      if (art && s.el.art.dataset.art !== art) { s.el.art.dataset.art = art; s.el.art.style.backgroundImage = `url('${art.replace(/'/g, '%27')}')`; }
      s.el.head.innerHTML = `<span class="pt-avatar" style="${bg(art)}"></span>
        <span class="pt-who"><b>${mine ? 'You' : esc(short(s.name))}</b>${mine ? `<i>${esc(short(s.name))}</i>` : ''}</span>
        <span class="pt-life" title="Life">${s.life}</span>
        <span class="pt-counts">
          ${s.poison ? `<span class="pt-chip pt-chip-poison" title="Poison counters">${s.poison} poison</span>` : ''}${cmd}${ctr}${des}
          <span class="pt-chip pt-opphand" title="Cards in hand">${ICON.hand}${handN}</span>
          <span class="pt-chip" title="Cards in library">${ICON.lib}${s.library}</span>
        </span>`;
      s.el.mat.classList.toggle('pt-active', S.turn.seat === s.seat && !s.eliminated);
      s.el.mat.classList.toggle('pt-out', !!s.eliminated);
      // piles: how many cards
      for (const z of ['graveyard', 'exile', 'library']) {
        const n = z === 'library' ? s.library : [...S.cards.values()].filter(c => c.zone === z && c.seat === s.seat).length;
        const b = $('.pt-pile-n', s.el.piles[z]);
        b.hidden = !n; b.textContent = n;
        if (z === 'library') s.el.piles[z].classList.toggle('pt-pile-back', n > 0);
      }
    }
  }

  function renderPhases() {
    const t = S.turn, el = $('#ptPhases');
    if (t.seat == null || !seat(t.seat)) { el.innerHTML = ''; return; }
    const g = STEP_GROUP[t.step] || null;
    el.style.setProperty('--seat', seat(t.seat).hue);
    const at = STEPS.findIndex(([k]) => k === g);
    el.innerHTML = `<span class="pt-phase-who"><b>Turn ${t.round}</b>${t.seat === S.me ? 'Your turn' : esc(short(seat(t.seat).name))}</span><ol class="pt-track">` +
      STEPS.map(([k, label], i) => `<li class="pt-phase pt-phase-${k}${i === at ? ' on' : i < at ? ' done' : ''}"${i === at ? ' aria-current="step"' : ''} title="${label}">${PHASE_ICON[k]}<span>${label}</span></li>`).join('') + '</ol>';
  }

  // ── cards ───────────────────────────────────────────────────────────────────
  /** The card with this ref's key, made if it is new. `at` says where it is and (for a new one) where it comes from. */
  function card(ref, at) {
    let c = S.cards.get(ref.key);
    if (!c) {
      c = { key: ref.key, name: ref.name || 'Card', seat: at.seat, zone: at.zone, tapped: false, counters: {}, attachedTo: null, token: !!ref.token, tok: at.tok || null,
        pt: null, damage: 0, status: [], keywords: [], faceDown: !!ref.faceDown, order: ++S.seq, el: null, fresh: { rect: at.from || null, pop: !!at.pop, delay: at.delay || 0, flip: !!at.flip } };
      const el = c.el = document.createElement('div');
      el.className = 'pt-card';
      el.dataset.key = c.key;
      el.innerHTML = '<div class="pt-card-in"><div class="pt-face pt-front"></div><div class="pt-face pt-rear"></div></div><div class="pt-badges"></div><div class="pt-tag" hidden></div>';
      $('#ptCards').appendChild(el);
      S.cards.set(c.key, c);
      paint(c);
      if (c.tok) tokenArt(c);
    }
    return c;
  }
  function paint(c) {
    const f = $('.pt-front', c.el), i = info(c.name);
    const hidden = c.faceDown && !c.real;
    c.el.classList.toggle('pt-facedown', !!c.faceDown);
    c.el.classList.toggle('pt-token', !!c.token);
    const shown = c.real || c.name;
    if (c.art) {
      f.style.backgroundImage = '';
      f.innerHTML = `<span class="pt-card-name">${esc(shown)}</span><img alt="${esc(shown)}" draggable="false" src="${esc(c.art)}">`;
    } else if (c.tok && !c.tok.copy && !(i && i.img)) {
      const col = (c.tok.colors || []).length === 1 ? c.tok.colors[0] : (c.tok.colors || []).length > 1 ? 'M' : 'C';
      f.innerHTML = `<div class="pt-tok pt-tok-${col}"><b>${esc(c.name)}</b><i>${esc(String(c.tok.typeLine || 'Token').replace(/^Token\s+/, ''))}</i><p>${rich(c.tok.text || '')}</p></div>`;
    } else if (hidden) {
      f.innerHTML = '';
      f.style.backgroundImage = `url('${BACK}')`;
    } else {
      f.style.backgroundImage = '';
      const src = imgOf(shown);
      f.innerHTML = `<span class="pt-card-name">${esc(shown)}</span>${src ? `<img alt="${esc(shown)}" draggable="false" src="${esc(src)}">` : ''}`;
      const im = $('img', f);
      // a picture that will not load (a printing the image host does not have) is asked again by the card's name
      if (im) im.addEventListener('error', () => { im.remove(); const cur = info(shown); if (cur && cur.img === src) { S.info.set(shown, Object.assign({}, cur, { img: null })); needArt(shown); } }, { once: true });
    }
    badges(c);
  }
  function badges(c) {
    const b = $('.pt-badges', c.el);
    if (c.zone !== 'battlefield' && c.zone !== 'phased') { b.innerHTML = ''; c.el.classList.remove('pt-phased'); return; }
    const out = [];
    const ctr = Object.entries(c.counters || {}).filter(([, n]) => n);
    for (const [k, n] of ctr) out.push(`<span class="pt-ctr${k === 'loyalty' ? ' pt-ctr-loy' : k === '-1/-1' ? ' pt-ctr-minus' : ''}" title="${n} ${esc(k)} counter${n === 1 ? '' : 's'}">${k === '+1/+1' ? '+' + n : k === '-1/-1' ? '−' + n : k === 'loyalty' ? n : n + ' ' + esc(k)}</span>`);
    for (const st of c.status || []) out.push(`<span class="pt-st">${esc(st)}</span>`);
    let pt = '';
    if (c.pt && isCreature(c)) {
      const base = c.tok ? c.tok.pt : (info(c.name) || {}).pt;
      const cur = `${c.pt.p}/${c.pt.t}`;
      pt = `<span class="pt-pt${base && base !== cur ? ' pt-pt-mod' : ''}${c.damage ? ' pt-pt-hurt' : ''}">${cur}${c.damage ? `<em title="Damage marked">−${c.damage}</em>` : ''}</span>`;
    }
    b.innerHTML = `<span class="pt-ctrs">${out.join('')}</span>${pt}`;
    c.el.classList.toggle('pt-phased', c.zone === 'phased');
  }

  /** Put a card at a place (the browser animates the change). A new card starts where it came from. */
  function place(c, x, y, w, h, z, o) {
    const el = c.el, st = el.style, lane = !!(o && o.lane);
    if (c.fresh) {
      const fr = c.fresh; c.fresh = null;
      if (!S.fast && !REDUCED) {
        el.classList.add('pt-noanim');
        if (fr.rect) { st.width = fr.rect.width + 'px'; st.height = fr.rect.height + 'px'; st.transform = `translate(${fr.rect.left}px,${fr.rect.top}px)`; }
        else { st.width = w + 'px'; st.height = h + 'px'; st.transform = `translate(${x}px,${y}px)`; }
        void el.offsetWidth;
        el.classList.remove('pt-noanim');
        if (fr.pop || !fr.rect) { el.classList.add('pt-pop'); setTimeout(() => el.classList.remove('pt-pop'), 500); }
        if (fr.flip) { el.classList.add('pt-flip'); setTimeout(() => el.classList.remove('pt-flip'), 700 + fr.delay); }
        if (fr.delay) { st.transitionDelay = fr.delay + 'ms'; $('.pt-card-in', el).style.animationDelay = fr.delay + 'ms'; setTimeout(() => { st.transitionDelay = ''; $('.pt-card-in', el).style.animationDelay = ''; }, fr.delay + 60); }
      }
    }
    st.width = w + 'px'; st.height = h + 'px';
    st.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    st.zIndex = z;
    el.classList.toggle('pt-tapped', !!c.tapped && !lane && c.zone === 'battlefield');
    el.classList.toggle('pt-inlane', lane);
    el.classList.toggle('pt-small', w < 58);
    el.dataset.zone = c.zone;
    c.at = { x, y, w, h };
  }
  /** A card leaves what can be seen: it travels to `to` (a pile, a hand) and is gone. */
  function leave(c, to) {
    S.cards.delete(c.key);
    const el = c.el;
    if (S.fast || REDUCED || !to) { el.classList.add('pt-vanish'); setTimeout(() => el.remove(), S.fast ? 0 : 320); return; }
    el.style.width = to.width + 'px'; el.style.height = to.height + 'px';
    el.style.transform = `translate(${to.left}px,${to.top}px)`;
    el.style.zIndex = 900;
    el.classList.add('pt-leaving');
    setTimeout(() => el.remove(), 460);
  }
  /** Card backs flying from one place to another (cards nobody may see: a draw, a card put back). */
  function ghosts(from, to, n) {
    if (S.fast || REDUCED || !from || !to) return;
    const layer = $('#ptFx');
    for (let i = 0; i < Math.min(n, 8); i++) {
      const g = document.createElement('div');
      g.className = 'pt-ghost';
      g.style.width = from.width + 'px'; g.style.height = from.height + 'px';
      layer.appendChild(g);
      const a = g.animate([
        { transform: `translate(${from.left}px,${from.top}px) scale(1)`, opacity: 1 },
        { transform: `translate(${to.left + (to.width - from.width) / 2}px,${to.top + (to.height - from.height) / 2}px) scale(${Math.max(0.3, Math.min(1.4, to.height / from.height))})`, opacity: 0.85 },
      ], { duration: 420 * S.speed, delay: i * 70 * S.speed, easing: 'cubic-bezier(0.4,0,0.2,1)', fill: 'both' });
      a.onfinish = () => g.remove();
    }
  }
  function floatText(r, text, cls) {
    if (S.fast || !r) return;
    const f = document.createElement('div');
    f.className = 'pt-float ' + (cls || '');
    f.textContent = text;
    f.style.left = (r.left + r.width / 2) + 'px'; f.style.top = (r.top + r.height / 2) + 'px';
    $('#ptFx').appendChild(f);
    setTimeout(() => f.remove(), 1300);
  }
  function banner(text, hue) {
    if (S.fast) return;
    const b = $('#ptBanner');
    b.textContent = text; b.hidden = false;
    b.style.setProperty('--seat', hue || SEAT_HUES[0]);
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(banner.t); banner.t = setTimeout(() => { b.hidden = true; }, 1500 * Math.max(0.6, S.speed));
  }
  function toast(text) {
    const t = $('#ptToast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 4200);
  }
  /**
   * A line of the log. Who did it stands in front in that player's colour ("You", "Talrand"), and the engine's own
   * leading "Talrand: " or "Talrand " is taken off the text so the name is said once.
   */
  function log(text, n, cls) {
    if (!text) return;
    const el = $('#ptLog');
    const p = document.createElement('p');
    const turn = /pt-line-turn/.test(cls || ''), s = n != null && !turn ? seat(n) : null;
    p.className = 'pt-line ' + (cls || '') + (s ? ' pt-line-by' : '');
    let body = String(text);
    if (s) {
      // "Talrand plays…", "Talrand: cast…", "You draw…", "Sythis (seat 2) draws…". A line about a card of that name
      // ("Sythis, Harvest's Hand resolves") or about something of theirs ("Talrand's Drake…") stays whole.
      for (const nm of ['You', short(s.name)]) {
        if (!body.toLowerCase().startsWith(nm.toLowerCase())) continue;
        const m = /^( \(seat \d+\))?(: | )(?!\(seat)/.exec(body.slice(nm.length));
        if (m) { body = body.slice(nm.length + m[0].length); break; }
      }
      const w = document.createElement('b');
      w.textContent = who(n);
      w.style.color = `rgb(${s.hue})`;
      p.appendChild(w);
    }
    const t = document.createElement('span');
    t.textContent = body;
    p.appendChild(t);
    el.appendChild(p);
    while (el.childElementCount > 400) el.firstElementChild.remove();
    if (logPinned) el.scrollTop = el.scrollHeight;
    const last = $('#ptLogLast');
    if (last) { last.textContent = ''; if (s) { const w = p.firstChild.cloneNode(true); last.appendChild(w); last.appendChild(document.createTextNode(' ')); } last.appendChild(document.createTextNode(body)); }
  }
  function setLogOpen(on) {
    $('#ptLogPanel').classList.toggle('closed', !on);
    $('#ptLogToggle').setAttribute('aria-expanded', String(on));
    try { localStorage.setItem('playtable.log', on ? 'open' : 'closed'); } catch (_) { /* private window */ }
    if (on) { const el = $('#ptLog'); logPinned = true; el.scrollTop = el.scrollHeight; }
    if (S.seats.length) { renderStack(); layout(); }
  }
  // The log follows the game unless the person has scrolled up in it (its panel changes height as questions come
  // and go, so "is it at the bottom" is only asked when the person scrolls, never when a line is added).
  let logPinned = true;
  function wireLog() {
    const el = $('#ptLog');
    const read = () => setTimeout(() => { logPinned = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }, 80);
    for (const t of ['wheel', 'touchmove', 'keyup', 'pointerup']) el.addEventListener(t, read, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { if (logPinned) el.scrollTop = el.scrollHeight; }).observe(el);
  }

  // ── layout ──────────────────────────────────────────────────────────────────
  function metrics() {
    const me = seat(S.me), opp = S.seats.find(s => s && s.seat !== S.me);
    const meH = Math.max(40, rect(me.el.rows.creatures).height - 4);
    const oppH = opp ? Math.max(28, rect(opp.el.rows.creatures).height - 4) : meH;
    const lane = rect($('#ptLane')), hz = rect($('#ptHandZone'));
    const laneH = Math.max(44, Math.min(lane.height - 28, meH));
    // the hand lies along the near edge as on the tabletop: big cards, their lower part off the screen until
    // the pointer is on one
    const handH = Math.max(120, Math.min(hz.height / 0.72, 260));
    $('#ptApp').style.setProperty('--lift', Math.max(0, handH - hz.height + 14) + 'px');
    return { meH, meW: meH * RATIO, oppH, oppW: oppH * RATIO, laneH, laneW: laneH * RATIO, handH, handW: handH * RATIO, lane, hz };
  }

  function layout() {
    if (!S.seats.length) return;
    const m = metrics();
    const all = [...S.cards.values()];
    const inCombat = new Set();
    if (S.combat) { for (const k of S.combat.atk.keys()) inCombat.add(k); for (const bs of S.combat.blocks.values()) for (const k of bs) inCombat.add(k); }
    // attachments sit with their host, wherever the host is
    const riders = new Map();
    for (const c of all) {
      if (c.zone !== 'battlefield' || !c.attachedTo) continue;
      const host = S.cards.get(c.attachedTo);
      if (host && host !== c && host.zone === 'battlefield') (riders.get(host.key) || riders.set(host.key, []).get(host.key)).push(c);
    }
    const riding = new Set([...riders.values()].flat().map(c => c.key));
    const put = (c, x, y, w, h, z, o) => {
      place(c, x, y, w, h, z, o);
      (riders.get(c.key) || []).forEach((r, i) => place(r, x + w * 0.16 * (i + 1), y - h * 0.13 * (i + 1), w, h, z - 1 - i, o));
    };
    S.put = put;

    for (const s of S.seats) {
      if (!s || !s.el) continue;
      const mine = s.seat === S.me, ch = mine ? m.meH : m.oppH, cw = ch * RATIO;
      const rows = { creatures: [], others: [], lands: [] };
      for (const c of all) {
        if (c.seat !== s.seat) continue;
        if (c.zone === 'battlefield' || c.zone === 'phased') {
          if (riding.has(c.key) || inCombat.has(c.key)) continue;
          rows[isCreature(c) ? 'creatures' : isLand(c) ? 'lands' : 'others'].push(c);
        }
      }
      for (const r of ['creatures', 'others', 'lands']) packRow(rows[r], rect(s.el.rows[r]), cw, ch, riders, put);
      // piles: every card of the zone lies on its slot, the newest on top
      for (const z of ['command', 'graveyard', 'exile']) {
        const pr = rect(s.el.piles[z]);
        all.filter(c => c.zone === z && c.seat === s.seat).sort((a, b) => a.order - b.order).forEach((c, i) => place(c, pr.left, pr.top, pr.width, pr.height, 5 + i));
      }
    }
    layoutLane(m, put);
    // the person's hand: a fan along the bottom
    const hand = all.filter(c => c.zone === 'hand' && c.seat === S.me).sort((a, b) => a.order - b.order);
    if (hand.length) {
      const w = m.handW, n = hand.length, room = m.hz.width - 24;
      const step = n > 1 ? Math.min(w + 6, (room - w) / (n - 1)) : 0;
      const x0 = m.hz.left + (m.hz.width - (w + step * (n - 1))) / 2;
      hand.forEach((c, i) => place(c, x0 + step * i, m.hz.top + 8, w, m.handH, 300 + i));
    }
    // a spell's own card flies to its place in the stack's pile (where the pile then shows it)
    sizeStack();
    S.stack.forEach((it, i) => {
      if (!it.key) return;
      const c = S.cards.get(it.key), slot = $(`#ptStack [data-stack="${it.id}"]`);
      if (c && slot) { const r = rect(slot); place(c, r.left, r.top, r.width, r.height, 400 + i); }
    });
    mark();
  }

  /** One row of a mat. Identical cards pile up (five Forests, six Goblin tokens); a full row closes up. */
  function packRow(cards, r, cw, ch, riders, put) {
    if (!cards.length) return;
    cards.sort((a, b) => a.order - b.order);
    const items = [], byKey = new Map();
    for (const c of cards) {
      const plain = !riders.has(c.key) && !Object.values(c.counters || {}).some(Boolean) && !c.damage && !(c.status || []).length && c.zone === 'battlefield';
      const k = plain ? [c.name, c.tapped ? 1 : 0, c.pt ? c.pt.p + '/' + c.pt.t : '', c.faceDown ? 1 : 0].join('|') : null;
      const it = k && byKey.get(k);
      if (it) it.cards.push(c); else { const n = { cards: [c], tapped: !!c.tapped, lift: (riders.get(c.key) || []).length }; items.push(n); if (k) byKey.set(k, n); }
    }
    const gap = Math.max(3, cw * 0.1);
    for (const it of items) {
      const n = it.cards.length;
      it.off = n > 1 ? Math.min(cw * 0.22, (cw * 1.5) / (n - 1)) : 0;
      it.w = (it.tapped ? ch : cw) + it.off * (n - 1) + it.lift * cw * 0.16;
    }
    const total = items.reduce((s, it) => s + it.w, 0) + gap * (items.length - 1);
    const room = r.width - 8;
    const last = items[items.length - 1].w;
    const k = total > room && total > last ? (room - last) / (total - last) : 1;
    let x = total > room ? r.left + 4 : r.left + (r.width - total) / 2;
    const y = r.top + (r.height - ch) / 2;
    let z = 10;
    for (const it of items) {
      it.cards.forEach((c, j) => {
        put(c, x + j * it.off + (it.tapped ? (ch - cw) / 2 : 0), y, cw, ch, (z += 4));
        c.el.dataset.n = j === it.cards.length - 1 && it.cards.length > 2 ? '×' + it.cards.length : '';
      });
      x += (it.w + gap) * k;
    }
  }

  /**
   * Combat. Attackers leave their row and stand at the edge of the mat of the player they attack; a blocker steps
   * out of its own row onto the attacker it blocks. A line in the lane says who attacks whom.
   */
  function layoutLane(m, put) {
    $$('.pt-lane-label').forEach(e => e.remove());
    for (const s of S.seats) if (s && s.el) s.el.mat.classList.remove('pt-attacked', 'pt-attacking');
    const cb = S.combat;
    if (!cb || !cb.atk.size) return;
    const cw = m.laneW, ch = m.laneH, lane = m.lane;
    const groups = new Map();
    for (const [key, a] of cb.atk) {
      const c = S.cards.get(key);
      if (!c || c.zone !== 'battlefield') continue;
      (groups.get(a.def) || groups.set(a.def, []).get(a.def)).push({ c, a });
    }
    if (seat(cb.seat) && groups.size) seat(cb.seat).el.mat.classList.add('pt-attacking');
    for (const [def, list] of groups) {
      const d = seat(def);
      if (!d || !d.el) continue;
      d.el.mat.classList.add('pt-attacked');
      const onMe = def === S.me;
      // where the group stands: under the mat it attacks; an attack on the person, across the whole lane (or under
      // the attacker's own mat when that player attacks someone else as well)
      const span = onMe ? (groups.size > 1 && cb.seat !== S.me ? rect(seat(cb.seat).el.mat) : lane) : rect(d.el.mat);
      const gap = cw * 0.2;
      const slots = list.map(({ c, a }) => {
        const bl = (cb.blocks.get(c.key) || []).map(k => S.cards.get(k)).filter(b => b && b.zone === 'battlefield');
        return { c, a, bl, w: Math.max(cw, bl.length * cw * 0.88) };
      });
      const total = slots.reduce((s, x) => s + x.w, 0) + gap * (slots.length - 1);
      const room = span.width - 20;
      const k = total > room ? room / total : 1;
      let x = span.left + (span.width - total * k) / 2;
      const left = x;
      const ay = onMe ? lane.bottom - ch - 1 : lane.top + 1;
      slots.forEach((sl, i) => {
        const w = sl.w * k, cx = x + w / 2;
        put(sl.c, cx - cw / 2, ay, cw, ch, 200 + i * 4, { lane: true });
        const tag = $('.pt-tag', sl.c.el);
        const pw = sl.a.target && sl.a.target.kind !== 'player';
        tag.hidden = !pw; tag.textContent = pw ? '→ ' + short(sl.a.target.name) : '';
        sl.bl.forEach((b, j) => put(b, cx + (j - (sl.bl.length - 1) / 2) * cw * 0.88 * k - cw / 2, ay + (onMe ? ch * 0.6 : -ch * 0.6), cw, ch, 201 + i * 4 + j, { lane: true }));
        x += w + gap * k;
      });
      const lab = document.createElement('div');
      lab.className = 'pt-lane-label' + (cb.preview ? ' pt-preview-label' : '');
      lab.style.setProperty('--seat', seat(cb.seat).hue);
      lab.innerHTML = `${ICON.sword}<span>${cb.seat === S.me ? 'You attack' : esc(short(seat(cb.seat).name)) + ' attacks'} <b>${onMe ? 'you' : esc(short(d.name))}</b></span>`;
      $('#ptFx').appendChild(lab);
      // the line stands in the lane's free strip, on the side away from the player attacked, under (or over) its group
      const lw = lab.offsetWidth, ly = onMe ? lane.top + 1 : lane.bottom - lab.offsetHeight - 1;
      const lx = Math.max(span.left + 4, Math.min(span.right - lw - 4, left + (total * k - lw) / 2));
      lab.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px)`;
    }
  }
  function clearCombat() {
    if (!S.combat) return;
    for (const k of S.combat.atk.keys()) { const c = S.cards.get(k); if (c) $('.pt-tag', c.el).hidden = true; }
    S.combat = null;
  }

  // ── the stack ───────────────────────────────────────────────────────────────
  /**
   * The stack as a pile of cards, the newest in front and whole, the older ones behind it with their title in view.
   * A spell is its card; a trigger or an ability is the card it comes from, tagged. Under the pile, what the front
   * one is and what it is aimed at.
   */
  function renderStack() {
    const el = $('#ptStack'), n = S.stack.length;
    $('#ptStackPanel').classList.toggle('pt-stack-empty', !n);
    if (!n) { el.innerHTML = '<p class="pt-quiet">Nothing on the stack.</p>'; return; }
    const kind = it => (it.kind === 'spell' ? 'Spell' : it.kind === 'trigger' ? 'Trigger' : 'Ability');
    const aim = it => (it.targets || []).map(t => (t.player != null ? who(t.player) : (t.label || t.name || 'a card'))).join(', ');
    const top = S.stack[n - 1], topSrc = top.src && top.src.name ? top.src.name : top.name;
    el.innerHTML = `<div class="pt-stack-pile">${S.stack.map((it, i) => {
      const src = it.src && it.src.name ? it.src.name : it.name, img = src ? imgOf(src) : '';
      return `<div class="pt-stack-card${i === n - 1 ? ' top' : ''}" data-stack="${it.id}" ${it.key ? `data-key="${esc(it.key)}"` : ''} style="--seat:${seat(it.seat) ? seat(it.seat).hue : SEAT_HUES[0]}" ${src ? `data-preview="${esc(src)}"` : ''} title="${esc(who(it.seat))} · ${kind(it)}${aim(it) ? ' → ' + esc(aim(it)) : ''}">
        ${img ? `<img alt="${esc(src)}" draggable="false" src="${esc(img)}">` : `<span class="pt-stack-noimg">${esc(src || kind(it))}</span>`}
        <span class="pt-stack-tag">${esc(who(it.seat))}${it.kind === 'spell' ? '' : ' · ' + kind(it)}</span>
      </div>`;
    }).join('')}</div>
    <div class="pt-stack-cap" style="--seat:${seat(top.seat) ? seat(top.seat).hue : SEAT_HUES[0]}"><b>${esc(who(top.seat))} · ${kind(top)}</b><span>${esc(topSrc || '')}</span>${top.text ? `<i>${rich(top.text)}</i>` : ''}${aim(top) ? `<em>→ ${esc(aim(top))}</em>` : ''}${n > 1 ? `<small>${n} on the stack · this one resolves first</small>` : ''}</div>`;
    sizeStack();
  }
  /** The pile's cards are as large as the panel allows; the more there are, the less of each older one shows. */
  function sizeStack() {
    const el = $('#ptStack'), pile = $('.pt-stack-pile', el), cap = $('.pt-stack-cap', el);
    if (!pile) return;
    const n = S.stack.length, H = el.clientHeight - (cap ? cap.offsetHeight : 0) - 14, W = el.clientWidth - 8;
    const w = Math.max(84, Math.min(W, 250, (H - (n - 1) * 22) / (680 / 488)));
    const peek = n > 1 ? Math.max(12, Math.min(40, w * 0.16, (H - w * (680 / 488)) / (n - 1))) : 0;
    pile.style.setProperty('--w', Math.floor(w) + 'px');
    pile.style.setProperty('--peek', Math.floor(peek) + 'px');
  }
  const stackPush = it => { it.id = ++S.stackSeq; S.stack.push(it); };
  function stackDrop(pred) { for (let i = S.stack.length - 1; i >= 0; i--) if (pred(S.stack[i])) { S.stack.splice(i, 1); return; } }

  // ── operations ──────────────────────────────────────────────────────────────
  const HIDDEN = z => z === 'hand' || z === 'library';
  const pileRect = (n, zone) => { const s = seat(n); if (!s || !s.el) return null; return rect(zone === 'hand' ? (n === S.me ? $('#ptHandZone') : ($('.pt-opphand', s.el.head) || s.el.head)) : (s.el.piles[zone] || s.el.piles.library)); };
  /** Where a hidden card of a seat appears from (its hand or library), as a card-sized place. */
  function originRect(n, zone) {
    const r = pileRect(n, zone);
    if (!r) return null;
    if (zone === 'hand') { const h = n === S.me ? 120 : 34; return { left: r.left + r.width / 2 - h * RATIO / 2, top: r.top + (n === S.me ? 10 : r.height / 2 - h / 2), width: h * RATIO, height: h }; }
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function moveCards(op) {
    for (const ref of op.cards || [op.card]) {
      let c = S.cards.get(ref.key);
      const fs = seat(op.fromSeat), ts = seat(op.toSeat);
      if (HIDDEN(op.from) && fs) fs[op.from] = Math.max(0, fs[op.from] - 1);
      if (op.from === 'stack') stackDrop(x => x.key === ref.key);
      if (HIDDEN(op.to)) {
        if (ts) ts[op.to]++;
        if (c && op.toSeat === S.me && op.to === 'hand') { reset(c); c.zone = 'hand'; c.seat = S.me; c.order = ++S.seq; paint(c); }
        else if (c) leave(c, originRect(op.toSeat, op.to));
        continue;
      }
      if (!op.to || op.to === 'gone') { if (c) leave(c, null); continue; }
      if (!c) c = card(ref, { seat: op.toSeat, zone: op.to, from: op.from ? originRect(op.fromSeat, op.from) : null });
      const leftField = c.zone === 'battlefield' && op.to !== 'battlefield' && op.to !== 'phased';
      if (leftField) {
        const cls = op.to === 'graveyard' && (isCreature(c) || /Planeswalker/.test(typeOf(c))) ? 'pt-dies' : op.to === 'exile' ? 'pt-exiled' : '';
        if (cls && !S.fast) { const el = c.el; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 900); }
        reset(c);
      }
      if (ref.name && ref.name !== c.name) c.name = ref.name;
      c.faceDown = !!ref.faceDown;
      if (!c.faceDown) c.real = null;
      c.zone = op.to; c.seat = op.toSeat; c.order = ++S.seq;
      if (op.to === 'battlefield') c.tapped = !!op.tapped;
      paint(c);
    }
  }
  function reset(c) { c.tapped = false; c.counters = {}; c.attachedTo = null; c.pt = null; c.damage = 0; c.status = []; c.keywords = []; if (S.combat) { S.combat.atk.delete(c.key); S.combat.blocks.delete(c.key); for (const [k, bs] of S.combat.blocks) S.combat.blocks.set(k, bs.filter(b => b !== c.key)); } $('.pt-tag', c.el).hidden = true; c.el.dataset.n = ''; }

  /** One operation of the engine: change the picture, start its animation, and say how long to let it play (ms). */
  function onOp(op) {
    const n = op.seat, s = n != null ? seat(n) : null, mine = n === S.me;
    let d = 0;
    switch (op.type) {
      case 'game_start': build(op.seats); log(op.text, null, 'pt-line-turn'); d = 500; break;
      case 'turn':
        S.turn = { seat: n, round: op.round, step: null }; clearCombat();
        S.stack = S.stack.filter(x => x.key && S.cards.has(x.key) && S.cards.get(x.key).zone === 'stack');
        log(op.text, n, 'pt-line-turn'); banner(mine ? `Turn ${op.round} · your turn` : `Turn ${op.round} · ${short(s.name)}`, s.hue); d = 950; break;
      case 'step':
        S.turn.step = op.step; S.turn.seat = n;
        if (['end_combat', 'main2', 'end', 'cleanup'].includes(op.step)) clearCombat();
        d = ['attackers', 'blockers', 'damage', 'main1', 'main2', 'end'].includes(op.step) ? 160 : 70; break;
      case 'say': log(op.text, n, op.private ? 'pt-line-you' : ''); d = op.weight ? 420 : 0; break;
      case 'draw':
        s.library = Math.max(0, s.library - op.count);
        if (!mine) { s.hand += op.count; ghosts(originRect(n, 'library'), originRect(n, 'hand'), op.count); d = 320 + Math.min(op.count, 7) * 70; }
        log(op.text, n); break;
      case 'drawn':
        op.cards.forEach((ref, i) => { if (!S.cards.has(ref.key)) card(ref, { seat: S.me, zone: 'hand', from: originRect(S.me, op.from || 'library'), delay: i * 80 * S.speed, flip: true }); });
        log(op.text, n, 'pt-line-you'); d = 380 + Math.min(op.cards.length, 7) * 80; break;
      case 'hand': {
        const keep = new Set(op.cards.map(r => r.key));
        for (const c of [...S.cards.values()]) if (c.zone === 'hand' && c.seat === S.me && !keep.has(c.key)) leave(c, originRect(S.me, 'library'));
        op.cards.forEach((ref, i) => {
          const c = card(ref, { seat: S.me, zone: 'hand', from: originRect(S.me, 'library'), flip: true });
          if (c.zone !== 'hand') { c.zone = 'hand'; c.seat = S.me; }
          c.order = i;                                         // the engine's own order of the hand
        });
        seat(S.me).hand = op.cards.length;
        break;
      }
      case 'hidden':
        if (s) { if (HIDDEN(op.from)) s[op.from] = Math.max(0, s[op.from] - op.count); if (HIDDEN(op.to)) s[op.to] += op.count; }
        if (!mine || !HIDDEN(op.to) || op.to !== 'hand') ghosts(originRect(n, HIDDEN(op.from) ? op.from : 'library'), originRect(n, HIDDEN(op.to) ? op.to : 'library'), op.count);
        log(op.text.replace(/ into their gone$/, ' out of the game'), n); d = 320; break;
      case 'shuffle': {
        const p = s.el.piles.library;
        if (!S.fast) { p.classList.remove('pt-shuffling'); void p.offsetWidth; p.classList.add('pt-shuffling'); setTimeout(() => p.classList.remove('pt-shuffling'), 800); }
        log(op.text, n); d = 620; break;
      }
      case 'cast':
        moveCards(op);
        stackPush({ kind: 'spell', key: op.card.key, name: op.card.name, seat: n, text: '', targets: op.targets || [] });
        log(op.text, n, 'pt-line-cast'); d = 900; break;
      case 'move': moveCards(op); log(op.text, n); d = 520; break;
      case 'token':
        for (const t of op.cards) { const c = card({ key: t.key, name: t.name, token: true }, { seat: n, zone: 'battlefield', tok: t, pop: true }); c.tapped = !!t.tapped; if (t.pt) { const [p, q] = t.pt.split('/'); c.pt = { p, t: q }; } badges(c); }
        log(op.text, n); d = 480; break;
      case 'tap': for (const k of op.keys) { const c = S.cards.get(k); if (c) c.tapped = op.tapped; } log(op.text, n, 'pt-line-dim'); d = 240; break;
      case 'counters': { const c = S.cards.get(op.card.key); if (c) { c.counters = Object.assign({}, op.counters); badges(c); pulse(c); } log(op.text, n); d = 300; break; }
      case 'pt': { const c = S.cards.get(op.card.key); if (c) { c.pt = { p: op.power, t: op.toughness }; badges(c); if (op.weight) pulse(c); } d = op.weight ? 160 : 0; break; }
      case 'damage': { const c = S.cards.get(op.card.key); if (c) { c.damage = op.damage; badges(c); if (op.delta > 0) floatText(c.el.getBoundingClientRect(), '−' + op.delta, 'pt-float-dmg'); } d = op.weight ? 140 : 0; break; }
      case 'status': { const c = S.cards.get(op.card.key); if (c) { c.status = op.status || []; badges(c); } log(op.text, n); d = 240; break; }
      case 'keywords': { const c = S.cards.get(op.card.key); if (c) c.keywords = op.keywords || []; break; }
      case 'attach': { const c = S.cards.get(op.card.key); if (c) c.attachedTo = op.to && !/^player:/.test(op.to.key) ? op.to.key : null; log(op.text, n); d = 340; break; }
      case 'transform': { const c = S.cards.get(op.card.key); if (c) { c.name = op.name || c.name; if (op.faceUp) { c.faceDown = false; c.real = null; } if (op.faceDown) c.faceDown = true; paint(c); if (!S.fast) { c.el.classList.add('pt-flip'); setTimeout(() => c.el.classList.remove('pt-flip'), 700); } } log(op.text, n); d = 520; break; }
      case 'facedown': { const c = S.cards.get(op.card.key); if (c) { c.real = op.card.name; c.faceDown = true; paint(c); } log(op.text, n, 'pt-line-you'); break; }
      case 'control': { const c = S.cards.get(op.card.key); if (c) { c.seat = op.toSeat; c.tapped = !!op.tapped; c.counters = Object.assign({}, op.counters || {}); c.order = ++S.seq; badges(c); } log(op.text, n); d = 620; break; }
      case 'life': s.life = op.life; if (op.delta) floatText(rect($('.pt-life', s.el.head) || s.el.head), (op.delta > 0 ? '+' : '−') + Math.abs(op.delta), op.delta > 0 ? 'pt-float-gain' : 'pt-float-dmg'); log(op.text, n); d = 420; break;
      case 'poison': s.poison = op.poison; log(op.text, n); d = 360; break;
      case 'player_counters': s.counters = Object.assign({}, op.counters); log(op.text, n); d = 300; break;
      case 'designations': s.des = { monarch: op.monarch, blessing: op.blessing, initiative: op.initiative, ring: op.ring, dayNight: op.dayNight }; log(op.text, n); d = 300; break;
      case 'cmd_damage': s.cmd[op.fromSeat] = op.total; log(op.text, n, 'pt-line-dim'); d = 200; break;
      case 'trigger': case 'ability':
        stackPush({ kind: op.type, key: null, src: op.card, seat: n, text: op.ability || '', targets: op.targets || [] });
        if (op.card && S.cards.get(op.card.key)) pulse(S.cards.get(op.card.key));
        log(op.text, n, 'pt-line-dim'); d = 620; break;
      case 'resolve': stackDrop(x => x.kind === op.item && (!op.card || (x.src && x.src.key === op.card.key))); log(op.text, n, 'pt-line-dim'); d = 260; break;
      case 'attack': {
        if (!S.combat || S.combat.preview || !op.update) S.combat = { seat: n, atk: new Map(), blocks: new Map() };
        for (const a of op.attackers) { card(a.card, { seat: n, zone: 'battlefield' }); S.combat.atk.set(a.card.key, { def: a.defender, target: a.target }); }
        log(op.text, n, 'pt-line-attack'); d = 1150; break;
      }
      case 'blocks': {
        if (S.combat) {
          for (const [k, a] of S.combat.atk) if (a.def === n) S.combat.blocks.delete(k);
          for (const b of op.blocks) S.combat.blocks.set(b.attacker.key, b.blockers.map(x => x.key));
          S.combat.preview = false;
        }
        log(op.text, n, 'pt-line-attack'); d = op.blocks.length ? 950 : 280; break;
      }
      case 'combat_damage': {
        const c = S.cards.get(op.attacker.key);
        if (c && !S.fast) { const a = S.combat && S.combat.atk.get(c.key); c.el.classList.add(a && a.def === S.me ? 'pt-lunge-down' : 'pt-lunge-up'); setTimeout(() => c.el.classList.remove('pt-lunge-down', 'pt-lunge-up'), 420); }
        for (const x of op.dealt || []) { const b = S.cards.get(x.card.key); if (b && x.damage) floatText(b.el.getBoundingClientRect(), '−' + x.damage, 'pt-float-dmg'); }
        log(op.text, n, 'pt-line-attack'); d = 480; break;
      }
      case 'eliminated':
        s.eliminated = true;
        for (const c of [...S.cards.values()]) if (c.seat === n) leave(c, null);
        log(op.text, n, 'pt-line-turn'); banner(op.text, s.hue); d = 1700; break;
      case 'game_over': log(op.text, null, 'pt-line-turn'); break;
      case 'refused': toast(op.text); log(op.text, n, 'pt-line-you'); break;
      default: if (op.text && op.weight) log(op.text, n); break;
    }
    return d * (mine ? 0.65 : 1);
  }
  function pulse(c) { if (S.fast) return; const el = c.el; el.classList.remove('pt-pulse'); void el.offsetWidth; el.classList.add('pt-pulse'); setTimeout(() => el.classList.remove('pt-pulse'), 600); }

  // ── the stream ──────────────────────────────────────────────────────────────
  function handle(ev) {
    if (ev.cards) for (const [k, v] of Object.entries(ev.cards)) S.info.set(k, v);
    switch (ev.t) {
      case 'hello': S.me = ev.you; if (ev.deck) $('#ptDeckName').textContent = ev.deck; return 0;
      case 'op': return onOp(ev.op);
      case 'ask': openPrompt({ kind: 'ask', id: ev.id, p: ev.prompt }); return 0;
      case 'next': openPrompt({ kind: 'next', id: ev.id, p: ev.ctx }); return 0;
      case 'answered': if (S.prompt && S.prompt.id === ev.id) closePrompt(); return 0;
      case 'over': S.over = ev.result; showOver(); return 0;
      case 'error': cover('The game stopped', ev.text, [{ label: 'Back to deck', primary: true, fn: goBack }]); return 0;
      case 'closed': if (!S.over) cover('This table has closed', ev.why === 'replaced by a new table' ? 'You started another table.' : 'The game was stopped.', [{ label: 'Back to deck', primary: true, fn: goBack }]); return 0;
      default: return 0;
    }
  }
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
      const ev = queue.shift();
      const was = S.fast;
      S.fast = ev.n < S.replayTo;
      $('#ptApp').classList.toggle('pt-fast', S.fast);
      let d = 0;
      try { d = handle(ev) || 0; } catch (e) { console.error('playtable: event failed', ev, e); }
      try { sessionStorage.setItem('pt:' + S.id, String(ev.n + 1)); } catch (_) { /* private window */ }
      if (S.fast && queue.length && queue[0].n < S.replayTo) continue;        // replaying what was already seen: draw once at the end
      if (S.seats.length) { renderHeads(); renderPhases(); renderStack(); layout(); }
      if (was && !S.fast) $('#ptApp').classList.remove('pt-fast');
      if (d > 0 && !S.fast) await sleep(d * S.speed);
    }
    pumping = false;
  }
  function connect(id) {
    S.id = id;
    try { S.replayTo = Number(sessionStorage.getItem('pt:' + id)) || 0; } catch (_) { S.replayTo = 0; }
    const open = () => {
      es = new EventSource(`${API}/${encodeURIComponent(id)}/events?from=${S.got}`);
      es.onmessage = m => {
        let ev; try { ev = JSON.parse(m.data); } catch (_) { return; }
        retry = 0;
        if (ev.t === 'closed') { es.close(); queue.push(ev); pump(); return; }
        if (ev.n < S.got) return;
        S.got = ev.n + 1;
        queue.push(ev); pump();
      };
      es.onerror = () => {
        es.close();
        if (S.over) return;
        if (++retry > 6) { cover('This table is gone', 'The connection to the game was lost. Start a new table from the deck.', [{ label: 'Back to deck', primary: true, fn: goBack }]); return; }
        setTimeout(open, 800 * retry);
      };
    };
    open();
    uncover();
  }
  async function post(path, body) {
    const r = await fetch(`${API}/${encodeURIComponent(S.id)}/${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    let j = null; try { j = await r.json(); } catch (_) { /* no body */ }
    if (!r.ok) throw new Error((j && j.error) || 'The table did not take that.');
    return j;
  }
  /** Answer the open question. */
  function reply(value) {
    const p = S.prompt;
    if (!p) return;
    closePrompt();
    post('act', { reply: p.id, value }).catch(e => toast(e.message));
  }
  const send = ev => post('act', { send: ev }).catch(e => toast(e.message));

  // ── questions ───────────────────────────────────────────────────────────────
  function openPrompt(pr) {
    S.prompt = pr; S.ui = {};
    const p = pr.p;
    S.acts = new Map();
    if (p.stops) S.stops = { mine: p.stops.mine || [], theirs: p.stops.theirs || [] };
    if (pr.kind === 'next' && p.kind !== 'turn') { reply({ type: p.kind === 'manual' ? 'done' : 'pass' }); return; }
    for (const a of p.legal && Array.isArray(p.legal) ? p.legal : []) { if (a && a.card && a.card.key) (S.acts.get(a.card.key) || S.acts.set(a.card.key, []).get(a.card.key)).push(a); }
    if (pr.kind === 'ask' && p.kind === 'priority' && Array.isArray(p.stack)) {
      // the engine's own stack, top first: the picture is made to match it
      S.stack = p.stack.slice().reverse().map(x => ({ id: ++S.stackSeq, kind: x.kind, key: x.kind === 'spell' && x.card ? x.card.key : null, name: x.card && x.card.name, src: x.card, seat: x.seat, text: x.kind === 'spell' ? '' : String(x.label || '').replace(/^[^:]+:\s*/, ''), targets: x.targets || [] }));
    }
    if (pr.kind === 'ask' && p.kind === 'attackers') {
      S.ui = { atk: new Map(), def: (p.defenders[0] || {}).key };
      S.combat = { seat: S.me, atk: new Map(), blocks: new Map(), preview: true };
    }
    if (pr.kind === 'ask' && p.kind === 'blocks') S.ui = { blocks: new Map(), held: null };
    if (pr.kind === 'ask' && p.kind === 'choose') {
      S.ui = { sel: [] };
      const onTable = o => o.kind === 'player' || (S.cards.has(o.key) && ['battlefield', 'hand', 'stack', 'command'].includes(S.cards.get(o.key).zone));
      S.ui.sheet = !p.options.every(onTable);
    }
    if (pr.kind === 'ask' && (p.kind === 'x' || p.kind === 'number')) S.ui = { value: p.default && p.default.value != null ? p.default.value : p.max };
    if (pr.kind === 'ask' && p.kind === 'modes') S.ui = { sel: [] };
    renderPrompt();
    if (S.ui.sheet) openChooseSheet();
  }
  function closePrompt() {
    if (S.prompt && S.prompt.kind === 'ask' && S.prompt.p.kind === 'attackers' && S.combat && S.combat.preview) S.combat = null;
    S.prompt = null; S.ui = null; S.acts = new Map();
    closeSheet(); closePop();
    renderPrompt(); mark();
  }

  const btn = (label, act, cls, title) => `<button type="button" class="btn ${cls || 'btn-outline'} btn-sm" data-act="${act}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
  function renderPrompt() {
    const el = $('#ptPrompt'), pr = S.prompt;
    el.classList.toggle('pt-prompt-on', !!pr);
    if (S.over) { el.innerHTML = `<h2 class="pt-h">Game over</h2><p class="pt-ask">${esc(overLine())}</p>`; return; }
    if (!pr) {
      const t = S.turn;
      el.innerHTML = `<h2 class="pt-h">${t.seat == null ? 'Setting up' : t.seat === S.me ? 'Your turn' : esc(short(seat(t.seat).name)) + '’s turn'}</h2><p class="pt-ask pt-quiet">${t.seat == null ? 'Shuffling and dealing…' : t.step ? esc(STEP_WORD[t.step] || t.step) : ''}</p>`;
      return;
    }
    const p = pr.p;
    let h = '', title = 'Your choice';
    const pool = p.pool && p.pool.length ? `<p class="pt-pool">Floating ${rich(p.pool.map(x => (/^\{/.test(x) ? x : `{${x}}`)).join(''))}</p>` : '';
    const offBoard = () => {
      const xs = [...S.acts.entries()].filter(([k]) => { const c = S.cards.get(k); return !c || !['battlefield', 'hand', 'command'].includes(c.zone) || (c.seat !== S.me && c.zone !== 'battlefield'); }).flatMap(([, as]) => as);
      return xs.length ? `<div class="pt-actlist">${xs.map(a => `<button type="button" class="btn btn-outline btn-sm pt-act" data-action="${esc(a.id)}" data-preview="${esc(a.card.name || '')}"><span>${esc(a.label)}</span>${a.cost ? `<em>${rich(a.cost)}</em>` : ''}</button>`).join('')}</div>` : '';
    };
    if (pr.kind === 'next') {
      title = p.phase === 'main2' ? 'Your second main phase' : 'Your first main phase';
      const n = S.acts.size;
      h = `<p class="pt-ask">${p.mana} mana available${p.landsLeft ? ' · a land drop left' : ''}. ${n ? 'Cards you can play are lit.' : 'Nothing to play right now.'}</p>${pool}${offBoard()}
        <div class="pt-btns">${p.phase === 'main1' ? btn(p.canAttack ? 'To combat' : 'Next phase', 'pass', 'btn-primary') + btn('End turn', 'endturn') : btn('End turn', 'pass', 'btn-primary')}</div>`;
    } else if (p.kind === 'priority') {
      title = p.active === S.me ? 'You have priority' : 'Respond?';
      h = `<p class="pt-ask">${esc(p.text)}</p>${pool}${offBoard()}
        <div class="pt-btns">${btn('Pass', 'pass', 'btn-primary', 'Space')}${btn('Pass until end of turn', 'passturn')}${p.active === S.me ? btn('End turn', 'endturn') : ''}</div>`;
    } else if (p.kind === 'choose') {
      const sel = S.ui.sel, ok = sel.length >= p.min && sel.length <= p.max;
      const chips = S.ui.sheet ? '' : `<div class="pt-chips">${p.options.map(o => `<button type="button" class="pt-optchip${sel.includes(o.key) ? ' on' : ''}" data-opt="${esc(o.key)}" ${o.kind === 'player' ? '' : `data-preview="${esc(o.name || '')}"`}>${esc(optLabel(o))}</button>`).join('')}</div>`;
      h = `<p class="pt-ask">${esc(p.text)}</p><p class="pt-quiet">${p.min === p.max ? `Choose ${p.min}` : `Choose ${p.min} to ${p.max}`}${sel.length ? ` · ${sel.length} chosen` : ''}</p>${chips}
        <div class="pt-btns">${p.min === 1 && p.max === 1 && !S.ui.sheet ? '' : btn(sel.length ? 'Confirm' : (p.min === 0 ? 'Choose none' : 'Confirm'), 'confirm', 'btn-primary' + (ok ? '' : ' pt-disabled'))}${S.ui.sheet ? btn('Show the cards', 'sheet') : ''}${btn('Engine’s pick', 'default', '', 'Take what the AI would choose')}</div>`;
    } else if (p.kind === 'yesno' || p.kind === 'pay' || p.kind === 'discard_or_life') {
      const yes = p.kind === 'pay' ? `Pay ${p.amount != null ? p.amount : ''}`.trim() : p.kind === 'discard_or_life' ? 'Discard' : (p.yesWord || 'Yes');
      const no = p.kind === 'pay' ? 'Don’t pay' : p.kind === 'discard_or_life' ? `Lose ${p.life != null ? p.life + ' ' : ''}life` : (p.noWord || 'No');
      const dy = p.default && (p.default.yes || p.default.pay || p.default.discard);
      h = `<p class="pt-ask">${rich(p.text)}</p><div class="pt-btns">${btn(esc(yes), 'yes', dy ? 'btn-primary' : '')}${btn(esc(no), 'no', dy ? '' : 'btn-primary')}</div>`;
    } else if (p.kind === 'x' || p.kind === 'number') {
      h = `<p class="pt-ask">${rich(p.text)}</p><div class="pt-num"><button type="button" class="btn btn-outline btn-sm" data-act="dec" aria-label="Less">−</button><output id="ptNum">${S.ui.value}</output><button type="button" class="btn btn-outline btn-sm" data-act="inc" aria-label="More">+</button><span class="pt-quiet">${p.min} to ${p.max}</span></div>
        <div class="pt-btns">${btn('Confirm', 'confirm', 'btn-primary')}</div>`;
    } else if (p.kind === 'modes') {
      const sel = S.ui.sel, ok = sel.length >= p.min && sel.length <= p.max;
      h = `<p class="pt-ask">${rich(p.text)}</p><div class="pt-modes">${p.options.map(o => `<button type="button" class="pt-mode${sel.includes(o.index) ? ' on' : ''}" data-mode="${o.index}">${rich(o.text)}</button>`).join('')}</div>
        ${p.max > 1 || p.min !== 1 ? `<div class="pt-btns">${btn('Confirm', 'confirm', 'btn-primary' + (ok ? '' : ' pt-disabled'))}</div>` : ''}`;
    } else if (p.kind === 'mulligan') {
      title = 'Your opening hand';
      h = `<p class="pt-ask">${p.mulligans ? `You have taken ${p.mulligans} mulligan${p.mulligans === 1 ? '' : 's'}. ` : ''}Keep these ${p.hand.length} cards?</p><div class="pt-btns">${btn('Keep', 'keep', 'btn-primary')}${btn('Mulligan', 'mull')}</div>`;
    } else if (p.kind === 'attackers') {
      title = 'Declare attackers';
      const n = S.ui.atk.size;
      h = `${p.error ? `<p class="pt-err">${esc(p.error)}</p>` : ''}<p class="pt-ask">Click your creatures to send them in. ${p.defenders.length > 1 ? 'They attack the player picked here:' : ''}</p>
        ${p.defenders.length > 1 ? `<div class="pt-chips">${p.defenders.map(dv => `<button type="button" class="pt-optchip${S.ui.def === dv.key ? ' on' : ''}" data-def="${esc(dv.key)}">${esc(dv.kind === 'player' ? short(dv.name) + ' · ' + dv.life : short(dv.name) + (dv.loyalty != null ? ' · loyalty ' + dv.loyalty : ''))}${dv.tax ? ` · tax ${dv.tax}` : ''}</button>`).join('')}</div>` : ''}
        <div class="pt-btns">${btn(n ? `Attack with ${n}` : 'No attack', 'confirm', 'btn-primary')}${btn('All in', 'all')}${p.suggested && p.suggested.length ? btn('Engine’s pick', 'suggest') : ''}${n ? btn('Clear', 'clear') : ''}</div>`;
    } else if (p.kind === 'blocks') {
      title = 'Declare blockers';
      const n = [...S.ui.blocks.values()].reduce((a, b) => a + b.length, 0);
      h = `${p.error ? `<p class="pt-err">${esc(p.error)}</p>` : ''}<p class="pt-ask">${S.ui.held ? 'Now click the attacker it blocks.' : 'Click one of your creatures, then the attacker it blocks.'}</p>
        <div class="pt-btns">${btn(n ? `Block with ${n}` : 'No blocks', 'confirm', 'btn-primary')}${p.suggested && p.suggested.length ? btn('Engine’s pick', 'suggest') : ''}${n ? btn('Clear', 'clear') : ''}</div>`;
    } else if (p.kind === 'ninjutsu') {
      title = 'Ninjutsu';
      const pairs = p.ninjas.flatMap(nj => p.unblocked.map(u => ({ nj, u }))).slice(0, 12);
      h = `<p class="pt-ask">${esc(p.text)}</p><div class="pt-modes">${pairs.map((x, i) => `<button type="button" class="pt-mode" data-ninja="${i}">${esc(x.nj.name)} ${rich(x.nj.cost || '')} · return ${esc(x.u.name)}</button>`).join('')}</div><div class="pt-btns">${btn('No', 'no', 'btn-primary')}</div>`;
      S.ui.pairs = pairs;
    } else if (p.kind === 'manual') {
      title = 'A card the engine cannot fully play';
      h = `<p class="pt-ask">${esc(p.card && p.card.name ? p.card.name + ': ' : '')}${esc(String(p.reason || '').replace(/^[a-z_ ]+\([a-z_ ]+\) not read:\s*/i, 'not played: '))}</p><p class="pt-quiet">The engine plays the rest of the card. Fixing the table by hand is not part of this table yet.</p><div class="pt-btns">${btn('Continue', 'default', 'btn-primary')}</div>`;
    } else {
      h = `<p class="pt-ask">${esc(p.text || '')}</p><div class="pt-btns">${btn('Continue', 'default', 'btn-primary')}</div>`;
    }
    el.innerHTML = `<h2 class="pt-h">${esc(title)}</h2>${h}`;
  }
  function optLabel(o) {
    if (o.kind === 'player') return o.seat === S.me ? `You · ${o.life}` : `${short(o.name)} · ${o.life}`;
    return `${o.name || 'Card'}${o.power != null ? ` ${o.power}/${o.toughness}` : ''}${o.seat != null && o.seat !== S.me && o.zone === 'battlefield' ? ` (${short(seat(o.seat).name)})` : ''}`;
  }

  /** Light what the open question is about on the table itself. */
  function mark() {
    const pr = S.prompt, p = pr && pr.p, ui = S.ui || {};
    const top = S.stack[S.stack.length - 1];
    const aimed = new Set((top && top.targets || []).map(t => t.key));
    for (const s of S.seats) if (s && s.el) { s.el.head.classList.remove('pt-opt', 'pt-on'); s.el.head.classList.toggle('pt-aimed', aimed.has('player:' + s.seat)); }
    const lit = new Map();                                                  // key → class list
    const add = (k, cls) => lit.set(k, (lit.get(k) || '') + ' ' + cls);
    if (pr) {
      for (const k of S.acts.keys()) add(k, 'pt-can');
      if (pr.kind === 'next' || p.kind === 'priority') {
        // the person's own untapped mana sources may be tapped ahead of a payment
        for (const c of S.cards.values()) if (c.seat === S.me && c.zone === 'battlefield' && !c.tapped && isManaSource(c)) add(c.key, 'pt-mana');
      }
      if (p.kind === 'choose') for (const o of p.options) {
        if (o.kind === 'player') { const s = seat(o.seat); if (s && s.el) { s.el.head.classList.add('pt-opt'); s.el.head.classList.toggle('pt-on', ui.sel.includes(o.key)); } }
        else add(o.key, 'pt-opt' + (ui.sel.includes(o.key) ? ' pt-on' : ''));
      }
      if (p.kind === 'mulligan') for (const c of p.hand) add(c.key, 'pt-show');
      if (p.kind === 'attackers') { for (const a of p.attackers) add(a.key, 'pt-opt' + (ui.atk.has(a.key) ? ' pt-on' : '')); for (const dv of p.defenders) if (dv.kind === 'player' && seat(dv.seat)) { seat(dv.seat).el.head.classList.add('pt-opt'); seat(dv.seat).el.head.classList.toggle('pt-on', ui.def === dv.key); } else if (dv.kind !== 'player') add(dv.key, 'pt-opt' + (ui.def === dv.key ? ' pt-on' : '')); }
      if (p.kind === 'blocks') {
        const used = new Set([...ui.blocks.values()].flat());
        for (const b of p.blockers) add(b.key, 'pt-opt' + (ui.held === b.key ? ' pt-held' : '') + (used.has(b.key) ? ' pt-on' : ''));
        for (const a of p.attackers) if (!ui.held || (p.legal[a.key] || []).includes(ui.held)) add(a.key, ui.held ? 'pt-opt pt-foe' : 'pt-foe');
      }
    }
    for (const c of S.cards.values()) {
      const want = (lit.get(c.key) || '') + (aimed.has(c.key) ? ' pt-aimed' : '') + (S.combat && S.combat.atk.has(c.key) ? ' pt-atk' : '') + (S.combat && [...S.combat.blocks.values()].some(b => b.includes(c.key)) ? ' pt-blk' : '');
      if (c.lit === want) continue;
      for (const k of (c.lit || '').split(' ')) if (k) c.el.classList.remove(k);
      for (const k of want.split(' ')) if (k) c.el.classList.add(k);
      c.lit = want;
    }
    for (const el of $$('#ptStack .pt-stack-card[data-key]')) {
      const c = S.cards.get(el.dataset.key), cl = c ? c.el.classList : null;
      for (const k of ['pt-opt', 'pt-on', 'pt-aimed', 'pt-can']) el.classList.toggle(k, !!cl && cl.contains(k));
    }
  }
  /**
   * Whether a permanent has a mana ability of its own to tap for: a basic land type, or ": Add" in its own rules text.
   * Reminder text and quoted text are not its own (a card that makes Treasures is no mana source), and a land with
   * neither (a fetch land) is not one either.
   */
  const isManaSource = c => {
    const own = String((info(c.name) || {}).text || '').replace(/\([^)]*\)/g, ' ').replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ');
    return /\b(Plains|Island|Swamp|Mountain|Forest|Wastes)\b/.test(typeOf(c)) || /: Add /.test(own);
  };

  function act(a, extra) { reply(Object.assign({ type: a.type, id: a.id }, extra || {})); }
  function endTurn() {
    const pr = S.prompt;
    if (!pr) return;
    if (pr.kind === 'next') { reply({ type: 'pass', until: 'end_of_turn' }); return; }
    send({ type: 'settings', passUntil: 'end_of_turn', main: true });
    reply({ type: 'pass', until: 'end_of_turn' });
  }
  function previewCombat() {
    const p = S.prompt.p, ui = S.ui;
    if (p.kind === 'attackers') {
      const atk = new Map();
      for (const [k, dk] of ui.atk) { const dv = p.defenders.find(x => x.key === dk); if (dv) atk.set(k, { def: dv.seat, target: dv }); }
      S.combat = { seat: S.me, atk, blocks: new Map(), preview: true };
    } else if (p.kind === 'blocks' && S.combat) {
      for (const a of p.attackers) S.combat.blocks.delete(a.key);
      for (const [k, bs] of ui.blocks) if (bs.length) S.combat.blocks.set(k, bs.slice());
    }
    renderPrompt(); layout();
  }

  function onCardClick(c, ev) {
    const pr = S.prompt;
    if (!pr) return;
    const p = pr.p, ui = S.ui;
    if (pr.kind === 'ask' && p.kind === 'choose') {
      if (p.options.some(o => o.key === c.key)) toggleOpt(c.key);
      return;
    }
    if (pr.kind === 'ask' && p.kind === 'attackers') {
      const dv = p.defenders.find(x => x.key === c.key);
      if (dv) { ui.def = dv.key; renderPrompt(); mark(); return; }
      if (!p.attackers.some(a => a.key === c.key)) return;
      if (ui.atk.has(c.key)) ui.atk.delete(c.key); else ui.atk.set(c.key, ui.def);
      previewCombat(); return;
    }
    if (pr.kind === 'ask' && p.kind === 'blocks') {
      if (p.blockers.some(b => b.key === c.key)) {
        if (ui.held && ui.held !== c.key) {
          // a creature already blocking stands on its attacker: clicking it with another in hand means "this attacker too"
          const on = [...ui.blocks].find(([, bs]) => bs.includes(c.key));
          if (on && (p.legal[on[0]] || []).includes(ui.held)) { ui.blocks.set(on[0], on[1].concat(ui.held)); ui.held = null; previewCombat(); return; }
        }
        let was = false;
        for (const [k, bs] of ui.blocks) if (bs.includes(c.key)) { ui.blocks.set(k, bs.filter(x => x !== c.key)); was = true; }
        if (was) { ui.held = null; previewCombat(); return; }
        const can = p.attackers.filter(a => (p.legal[a.key] || []).includes(c.key));
        if (!can.length) { toast(firstWhy(p, c.key) || `${c.name} cannot block any of these attackers.`); return; }
        if (can.length === 1) { ui.blocks.set(can[0].key, (ui.blocks.get(can[0].key) || []).concat(c.key)); ui.held = null; previewCombat(); return; }
        ui.held = ui.held === c.key ? null : c.key; renderPrompt(); mark(); return;
      }
      if (p.attackers.some(a => a.key === c.key) && ui.held) {
        if (!(p.legal[c.key] || []).includes(ui.held)) { toast((p.why && p.why[c.key] && p.why[c.key][ui.held]) || 'That creature cannot block this attacker.'); return; }
        ui.blocks.set(c.key, (ui.blocks.get(c.key) || []).concat(ui.held)); ui.held = null; previewCombat();
      }
      return;
    }
    if (pr.kind === 'next' || p.kind === 'priority') {
      const as = S.acts.get(c.key) || [];
      const items = as.map(a => ({ label: a.label, cost: a.cost, fn: () => act(a) }));
      if (c.seat === S.me && c.zone === 'battlefield' && !c.tapped && isManaSource(c)) items.push({ label: 'Tap for mana', fn: () => reply({ type: 'tap_mana', card: { key: c.key, name: c.name } }) });
      if (!items.length) return;
      if (items.length === 1 && as.length === 1) { items[0].fn(); return; }
      if (items.length === 1 && isLand(c)) { items[0].fn(); return; }
      openPop(c.el.getBoundingClientRect(), items);
    }
  }
  function firstWhy(p, bk) { for (const a of p.attackers) { const w = p.why && p.why[a.key] && p.why[a.key][bk]; if (w) return w; } return null; }
  function toggleOpt(key) {
    const p = S.prompt.p, ui = S.ui;
    const i = ui.sel.indexOf(key);
    if (i >= 0) ui.sel.splice(i, 1);
    else { if (p.max === 1) ui.sel.length = 0; if (ui.sel.length < p.max) ui.sel.push(key); }
    if (p.min === 1 && p.max === 1 && ui.sel.length === 1 && !ui.sheet) { reply({ choose: ui.sel.slice() }); return; }
    renderPrompt(); mark(); if (ui.sheet) paintSheet();
  }

  function onPromptClick(e) {
    const pr = S.prompt;
    if (!pr) return;
    const p = pr.p, ui = S.ui, t = e.target.closest('button');
    if (!t || t.classList.contains('pt-disabled')) return;
    if (t.dataset.action) { const a = [...S.acts.values()].flat().find(x => x.id === t.dataset.action); if (a) act(a); return; }
    if (t.dataset.opt) { toggleOpt(t.dataset.opt); return; }
    if (t.dataset.def) { ui.def = t.dataset.def; renderPrompt(); mark(); return; }
    if (t.dataset.mode != null) {
      const i = +t.dataset.mode, at = ui.sel.indexOf(i);
      if (at >= 0) ui.sel.splice(at, 1); else { if (p.max === 1) ui.sel.length = 0; if (ui.sel.length < p.max) ui.sel.push(i); }
      if (p.min === 1 && p.max === 1 && ui.sel.length === 1) { reply({ modes: ui.sel.slice() }); return; }
      renderPrompt(); return;
    }
    if (t.dataset.ninja != null) { const x = ui.pairs[+t.dataset.ninja]; reply({ ninja: x.nj.key, returning: x.u.key }); return; }
    switch (t.dataset.act) {
      case 'pass': reply({ type: 'pass' }); break;
      case 'passturn': reply({ type: 'pass', until: 'end_of_turn' }); break;
      case 'endturn': endTurn(); break;
      case 'default': reply(null); break;
      case 'sheet': openChooseSheet(); break;
      case 'yes': reply(p.kind === 'pay' ? { pay: true } : p.kind === 'discard_or_life' ? { discard: true } : { yes: true }); break;
      case 'no': reply(p.kind === 'pay' ? { pay: false } : p.kind === 'discard_or_life' ? { discard: false } : p.kind === 'ninjutsu' ? { ninja: null } : { yes: false }); break;
      case 'keep': reply({ keep: true }); break;
      case 'mull': reply({ keep: false }); break;
      case 'inc': ui.value = Math.min(p.max, ui.value + 1); $('#ptNum').textContent = ui.value; break;
      case 'dec': ui.value = Math.max(p.min, ui.value - 1); $('#ptNum').textContent = ui.value; break;
      case 'all': for (const a of p.attackers) ui.atk.set(a.key, ui.def); previewCombat(); break;
      case 'clear': if (p.kind === 'attackers') ui.atk.clear(); else { ui.blocks.clear(); ui.held = null; } previewCombat(); break;
      case 'suggest':
        if (p.kind === 'attackers') { ui.atk.clear(); for (const x of p.suggested) ui.atk.set(x.card, x.target); }
        else { ui.blocks.clear(); for (const b of p.suggested) ui.blocks.set(b.attacker, b.blockers.slice()); }
        previewCombat(); break;
      case 'confirm':
        if (p.kind === 'choose') reply({ choose: ui.sel.slice() });
        else if (p.kind === 'x' || p.kind === 'number') reply({ value: ui.value });
        else if (p.kind === 'modes') reply({ modes: ui.sel.slice() });
        else if (p.kind === 'attackers') { const attacks = [...ui.atk].map(([cardKey, target]) => ({ card: cardKey, target })); if (S.combat) S.combat.preview = false; reply({ attacks }); }
        else if (p.kind === 'blocks') reply({ blocks: [...ui.blocks].filter(([, bs]) => bs.length).map(([attacker, blockers]) => ({ attacker, blockers })) });
        break;
      default: break;
    }
  }

  // ── small floating things: a card's menu, the big preview, sheets ───────────
  function openPop(r, items) {
    const el = $('#ptPop');
    el.innerHTML = items.map((it, i) => `<button type="button" class="pt-pop-item" data-i="${i}"><span>${esc(it.label)}</span>${it.cost ? `<em>${rich(it.cost)}</em>` : ''}</button>`).join('');
    el.hidden = false;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    el.style.top = Math.max(8, r.top - h - 8 > 8 ? r.top - h - 8 : Math.min(innerHeight - h - 8, r.bottom + 8)) + 'px';
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { const f = items[+b.dataset.i].fn; closePop(); f(); } };
    hidePreview();
  }
  function closePop() { $('#ptPop').hidden = true; }

  let prevTimer = null;
  let hov = null, zoom = false;                              // what the pointer is on; Alt held: read it large
  function showPreview(name, anchor, c) {
    clearTimeout(prevTimer);
    hov = { name, anchor, c };
    prevTimer = setTimeout(() => {
      const el = $('#ptPreview'), i = info(name) || {};
      const tok = c && c.tok && !c.tok.copy && !i.img && !c.art ? c.tok : null;
      const facts = [];
      if (c) {
        if (c.pt && isCreature(c)) facts.push(`${c.pt.p}/${c.pt.t}${c.damage ? ` · ${c.damage} damage` : ''}`);
        for (const [k, n] of Object.entries(c.counters || {})) if (n) facts.push(`${n} ${k}`);
        for (const st of c.status || []) facts.push(st);
        if ((c.keywords || []).length) facts.push(c.keywords.join(', '));
        if (c.faceDown && c.real) facts.push('face down: only you see this');
      }
      el.innerHTML = `${tok ? `<div class="pt-prev-tok pt-tok pt-tok-${(tok.colors || []).length === 1 ? tok.colors[0] : (tok.colors || []).length > 1 ? 'M' : 'C'}"><b>${esc(name)}</b><i>${esc(tok.typeLine || '')}</i><p>${rich(tok.text || '')}</p><em>${esc(tok.pt || '')}</em></div>` : ((c && c.art) || imgOf(name) ? `<img alt="${esc(name)}" src="${esc((c && c.art) || imgOf(name))}">` : `<div class="pt-prev-none"><b>${esc(name)}</b><i>${esc(i.type || '')}</i><p>${rich(i.text || '')}</p></div>`)}
        <div class="pt-prev-text"><b>${esc(name)}</b>${(c && c.tok && c.tok.typeLine) || i.type ? `<i>${esc((c && c.tok && c.tok.typeLine) || i.type)}</i>` : ''}${facts.length ? `<span>${facts.map(esc).join(' · ')}</span>` : ''}</div>`;
      el.hidden = false;
      const w = zoom ? Math.round(Math.max(300, Math.min(560, (innerHeight - 90) * 488 / 680))) : 270;
      el.style.width = w + 'px';
      el.classList.toggle('pt-zoom', zoom);
      const r = anchor.getBoundingClientRect(), h = el.offsetHeight || 420;
      const left = r.left + r.width / 2 < innerWidth / 2 ? Math.min(innerWidth - w - 10, r.right + 14) : Math.max(10, r.left - w - 14);
      // a card in the bottom sheet is read above the sheet, so its neighbours stay in view
      const sheet = anchor.closest('.pt-sheet');
      if (sheet) {
        el.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2)) + 'px';
        el.style.top = Math.max(10, sheet.getBoundingClientRect().top - h - 10) + 'px';
        return;
      }
      el.style.left = left + 'px';
      el.style.top = Math.max(10, Math.min(innerHeight - h - 10, r.top + r.height / 2 - h / 2)) + 'px';
    }, zoom ? 0 : 260);
  }
  function hidePreview() { clearTimeout(prevTimer); hov = null; $('#ptPreview').hidden = true; }
  function setZoom(on) { if (zoom === on) return; zoom = on; if (hov && hov.anchor.isConnected) showPreview(hov.name, hov.anchor, hov.c); else if (!on) $('#ptPreview').classList.remove('pt-zoom'); }

  /** A sheet of cards: to look through a pile, or to choose among cards that are not on the table. */
  function openSheet(o) {
    const el = $('#ptSheet');
    S.sheet = o;
    el.hidden = false;
    paintSheet();
  }
  function paintSheet() {
    const o = S.sheet, el = $('#ptSheet');
    if (!o) return;
    const sel = o.choose ? S.ui.sel : [];
    const p = o.choose ? S.prompt.p : null;
    const ok = p ? sel.length >= p.min && sel.length <= p.max : true;
    el.innerHTML = `<div class="pt-sheet-in" role="dialog" aria-label="${esc(o.title)}">
      <div class="pt-sheet-head"><h2>${esc(o.title)}</h2><span class="pt-quiet">${p ? (p.min === p.max ? `Choose ${p.min}` : `Choose ${p.min} to ${p.max}`) + ` · ${sel.length} chosen` : `${o.items.length} card${o.items.length === 1 ? '' : 's'}`}</span>
        <span class="pt-sheet-btns">${p ? `<button type="button" class="btn btn-outline btn-sm" data-sheet="hide">Look at the table</button><button type="button" class="btn btn-primary btn-sm${ok ? '' : ' pt-disabled'}" data-sheet="ok">${sel.length || p.min ? 'Confirm' : 'Choose none'}</button>` : `<button type="button" class="btn btn-ghost btn-sm btn-icon" data-sheet="close" aria-label="Close">${ICON.x}</button>`}</span></div>
      <div class="pt-sheet-grid">${o.items.length ? o.items.map(it => `<button type="button" class="pt-thumb${sel.includes(it.key) ? ' on' : ''}" data-key="${esc(it.key)}" data-preview="${esc(it.name)}" ${o.choose ? '' : 'tabindex="-1"'}>${imgOf(it.name) ? `<img alt="${esc(it.name)}" loading="lazy" src="${esc(imgOf(it.name))}">` : '<span class="pt-thumb-none"></span>'}<span>${esc(it.name)}${it.sub ? ' · ' + esc(it.sub) : ''}</span>${sel.includes(it.key) ? `<b>${sel.indexOf(it.key) + 1}</b>` : ''}</button>`).join('') : '<p class="pt-quiet">No cards here.</p>'}</div>
    </div>`;
  }
  function closeSheet() { S.sheet = null; $('#ptSheet').hidden = true; }
  function openChooseSheet() {
    const p = S.prompt.p;
    openSheet({ title: p.text, choose: true, items: p.options.map(o => ({ key: o.key, name: o.kind === 'player' ? (o.seat === S.me ? 'You' : short(o.name)) : (o.name || 'Card'), sub: o.kind === 'player' ? 'player' : (o.zone && o.zone !== 'library' ? o.zone : '') })) });
  }
  function openPile(n, zone) {
    const cards = [...S.cards.values()].filter(c => c.zone === zone && c.seat === n).sort((a, b) => b.order - a.order);
    openSheet({ title: `${n === S.me ? 'Your' : short(seat(n).name) + '’s'} ${zone}`, items: cards.map(c => ({ key: c.key, name: c.faceDown && !c.real ? 'Face-down card' : (c.real || c.name) })) });
  }

  // ── the cover: setup, waiting, the end ──────────────────────────────────────
  function cover(title, text, buttons, extra) {
    const el = $('#ptCover');
    el.innerHTML = `<div class="pt-cover-card"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${extra || ''}<div class="pt-btns">${(buttons || []).map((b, i) => `<button type="button" class="btn ${b.primary ? 'btn-primary' : 'btn-outline'}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    el.hidden = false;
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) buttons[+b.dataset.i].fn(); };
  }
  function uncover() { $('#ptCover').hidden = true; }
  const overLine = () => { const r = S.over; return !r ? '' : r.humanWon ? `You won after ${r.rounds} rounds.` : r.winnerName ? `${short(r.winnerName)} won after ${r.rounds} rounds.` : `No winner after ${r.rounds} rounds.`; };
  function showOver() {
    const r = S.over;
    renderPrompt();
    cover(r.humanWon ? 'You won' : r.winnerName ? `${short(r.winnerName)} wins` : 'Game over', `${overLine()} ${r.reason ? '(' + r.reason + ')' : ''}`, [
      { label: 'Play again', primary: true, fn: () => { location.href = location.pathname + (qs.get('deck') ? '?deck=' + encodeURIComponent(qs.get('deck')) + (qs.get('name') ? '&name=' + encodeURIComponent(qs.get('name')) : '') : ''); } },
      { label: 'Look at the table', fn: uncover },
      { label: 'Back to deck', fn: goBack },
    ]);
  }
  function goBack() {
    if (S.id && !S.over) { try { navigator.sendBeacon(`${API}/${encodeURIComponent(S.id)}/leave`, new Blob(['{}'], { type: 'application/json' })); } catch (_) { /* the table ends by itself */ } }
    if (window.parent !== window) { window.parent.postMessage({ source: 'playtable', type: 'leave' }, location.origin); return; }
    location.href = '/';
  }

  const PREFS = 'playtable.setup';
  function prefs() { let p = null; try { p = JSON.parse(localStorage.getItem(PREFS) || 'null'); } catch (_) { p = null; } return { opponents: p && [1, 2, 3].includes(+p.opponents) ? +p.opponents : 3, bracket: p && ['1', '2', '3', '4'].includes(String(p.bracket)) ? String(p.bracket) : '' }; }
  function showSetup(deckId, problem) {
    const pf = prefs(), name = qs.get('name') || 'your deck';
    const seg = (key, items, cur) => `<div class="view-toggle pt-seg" data-seg="${key}" role="group">${items.map(([v, label, title]) => `<button type="button" class="${String(v) === String(cur) ? 'active' : ''}" data-v="${v}" title="${esc(title)}">${label}</button>`).join('')}</div>`;
    cover(`Playtest ${name}`, problem || 'The rules engine plays every seat: it shuffles, deals, checks every play, and runs the AI players.', [
      { label: 'Start', primary: true, fn: () => start(deckId, pf) },
      { label: 'Back to deck', fn: goBack },
    ], `<div class="pt-setup"><div class="pt-setup-row"><span>Opponents</span>${seg('opponents', [[1, '1', 'One AI opponent'], [2, '2', 'Two AI opponents'], [3, '3', 'Three AI opponents']], pf.opponents)}</div>
      <div class="pt-setup-row"><span>Bracket</span>${seg('bracket', [['', 'Any', 'Opponents of any bracket'], [1, '1', 'Bracket 1'], [2, '2', 'Bracket 2'], [3, '3', 'Bracket 3'], [4, '4', 'Bracket 4']], pf.bracket)}</div></div>`);
    $('#ptCover').addEventListener('click', e => {
      const b = e.target.closest('.pt-seg button');
      if (!b) return;
      for (const x of b.parentElement.children) x.classList.toggle('active', x === b);
      pf[b.parentElement.dataset.seg] = b.parentElement.dataset.seg === 'opponents' ? +b.dataset.v : b.dataset.v;
    });
  }
  async function start(deckId, pf) {
    try { localStorage.setItem(PREFS, JSON.stringify(pf)); } catch (_) { /* private window */ }
    cover('Preparing your table', `Choosing ${pf.opponents === 1 ? 'an opponent' : pf.opponents + ' opponents'} and shuffling up…`, [], '<div class="pt-progress"><i></i></div>');
    try {
      const r = await fetch(`${API}/start`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deckId, opponents: pf.opponents, bracket: pf.bracket ? +pf.bracket : null }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.id) { showSetup(deckId, r.status === 401 ? 'Sign in to MTG Archive first, then start the table again.' : (j && j.error) || 'Could not set up the table right now.'); return; }
      if (j.note) toast(j.note);
      const u = new URL(location.href);
      u.searchParams.set('t', j.id);
      history.replaceState(null, '', u);
      connect(j.id);
    } catch (e) { showSetup(deckId, 'Could not reach MTG Archive. Check your connection and try again.'); }
  }

  // ── the bar: speed, stops, auto-pass, concede ───────────────────────────────
  function renderStops() {
    const steps = ['upkeep', 'draw', 'main1', 'combat', 'attackers', 'blockers', 'damage', 'main2', 'end'];
    $('#ptStopsMenu').innerHTML = `<div class="pt-stops-head"><span></span><span>My turn</span><span>Their turns</span></div>` + steps.map(st => `<div class="pt-stops-row"><span>${esc(STEP_WORD[st])}</span>${['mine', 'theirs'].map(w => `<button type="button" class="pt-check${S.stops[w].includes(st) ? ' on' : ''}" data-step="${st}" data-whose="${w}" role="switch" aria-checked="${S.stops[w].includes(st)}" aria-label="Stop at ${esc(STEP_WORD[st])}, ${w === 'mine' ? 'my turn' : 'their turns'}"></button>`).join('')}</div>`).join('');
  }
  function wire() {
    $('#ptBack').addEventListener('click', goBack);
    wireLog();
    $('#ptSpeed').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.speed = +b.dataset.v; for (const x of $('#ptSpeed').children) x.classList.toggle('active', x === b); try { localStorage.setItem('playtable.speed', b.dataset.v); } catch (_) { /* private window */ } $('#ptApp').style.setProperty('--speed', S.speed); });
    try { const v = localStorage.getItem('playtable.speed'); const b = v && $(`#ptSpeed [data-v="${v}"]`); if (b) b.click(); } catch (_) { /* default speed */ }
    $('#ptStopsBtn').addEventListener('click', e => { e.stopPropagation(); const m = $('#ptStopsMenu'); m.hidden = !m.hidden; $('#ptStopsBtn').setAttribute('aria-expanded', String(!m.hidden)); if (!m.hidden) renderStops(); });
    $('#ptStopsMenu').addEventListener('click', e => {
      e.stopPropagation();
      const b = e.target.closest('.pt-check'); if (!b || !S.id) return;
      const w = b.dataset.whose, st = b.dataset.step, on = !S.stops[w].includes(st);
      S.stops[w] = on ? S.stops[w].concat(st) : S.stops[w].filter(x => x !== st);
      // (not while the engine waits for a play: the setting would answer that question and it would be asked again)
      post('act', { send: { type: 'settings', stop: { step: st, whose: w, on } } }).catch(err => toast(err.message));
      renderStops();
    });
    $('#ptAutoBtn').addEventListener('click', () => { if (!S.id) return; S.auto = !S.auto; $('#ptAutoBtn').classList.toggle('active', S.auto); $('#ptAutoBtn').setAttribute('aria-pressed', String(S.auto)); send({ type: 'settings', respond: S.auto ? 'stops' : 'able' }); });
    $('#ptConcede').addEventListener('click', () => {
      if (!S.id || S.over) return;
      cover('Concede this game?', 'The AI players play on to the end without you.', [{ label: 'Concede', primary: true, fn: () => { uncover(); if (S.prompt) { const p = S.prompt; closePrompt(); post('act', { reply: p.id, value: { type: 'concede' } }).catch(() => send({ type: 'concede' })); } else send({ type: 'concede' }); } }, { label: 'Keep playing', fn: uncover }]);
    });
    $('#ptPrompt').addEventListener('click', onPromptClick);
    $('#ptCards').addEventListener('click', e => { const el = e.target.closest('.pt-card'); const c = el && S.cards.get(el.dataset.key); if (!c) return; if ((c.zone === 'graveyard' || c.zone === 'exile') && !(S.acts.get(c.key) || []).length && !(S.prompt && S.prompt.p.kind === 'choose')) { openPile(c.seat, c.zone); return; } onCardClick(c, e); });
    $('#ptTable').addEventListener('click', e => {
      const pile = e.target.closest('.pt-pile');
      if (pile && (pile.dataset.zone === 'graveyard' || pile.dataset.zone === 'exile')) { openPile(+pile.dataset.seat, pile.dataset.zone); return; }
      const head = e.target.closest('.pt-head.pt-opt');
      if (head && S.prompt) {
        const p = S.prompt.p, key = 'player:' + head.dataset.player;
        if (p.kind === 'choose') toggleOpt(key);
        else if (p.kind === 'attackers') { S.ui.def = key; renderPrompt(); mark(); }
      }
    });
    $('#ptSheet').addEventListener('click', e => {
      const o = S.sheet; if (!o) return;
      const b = e.target.closest('[data-sheet]'), t = e.target.closest('.pt-thumb');
      if (b) { if (b.classList.contains('pt-disabled')) return; if (b.dataset.sheet === 'ok') reply({ choose: S.ui.sel.slice() }); else closeSheet(); return; }
      if (t && o.choose) { toggleOpt(t.dataset.key); return; }
      if (e.target === $('#ptSheet') && !o.choose) closeSheet();
    });
    // the big preview: any card, and anything that names one
    document.addEventListener('pointerover', e => {
      const el = e.target.closest('.pt-card, [data-preview]');
      if (!el) { hidePreview(); return; }
      if (el.classList.contains('pt-card')) { const c = S.cards.get(el.dataset.key); if (!c || (c.faceDown && !c.real)) { hidePreview(); return; } showPreview(c.real || c.name, el, c); }
      else if (el.dataset.preview) showPreview(el.dataset.preview, el, null);
    });
    document.addEventListener('pointerdown', e => { hidePreview(); if (!e.target.closest('#ptPop')) closePop(); if (!e.target.closest('.pt-menu-wrap')) { $('#ptStopsMenu').hidden = true; $('#ptStopsBtn').setAttribute('aria-expanded', 'false'); } });
    // Alt, held: the card under the pointer is shown large enough to read, as on the tabletop
    $('#ptLogToggle').addEventListener('click', () => setLogOpen($('#ptLogPanel').classList.contains('closed')));
    try { if (localStorage.getItem('playtable.log') === 'open') setLogOpen(true); } catch (_) { /* closed */ }
    document.addEventListener('keydown', e => { if (e.key === 'Alt') { e.preventDefault(); setZoom(true); } });
    document.addEventListener('keyup', e => { if (e.key === 'Alt') { e.preventDefault(); setZoom(false); } });
    window.addEventListener('blur', () => setZoom(false));
    document.addEventListener('pointermove', e => { if (zoom !== e.altKey) setZoom(e.altKey); }, { passive: true });
    $('#ptStack').addEventListener('click', e => { const el = e.target.closest('.pt-stack-card[data-key]'); const c = el && S.cards.get(el.dataset.key); if (c) onCardClick(c, e); });
    document.addEventListener('keydown', e => {
      if (e.target.matches('input,textarea')) return;
      if (e.key === 'Escape') { closePop(); if (S.sheet && !S.sheet.choose) closeSheet(); $('#ptStopsMenu').hidden = true; return; }
      if (e.code === 'Space' || e.key === 'Enter') {
        if (!$('#ptCover').hidden) return;
        const b = S.sheet && S.sheet.choose ? $('#ptSheet [data-sheet="ok"]:not(.pt-disabled)') : $('#ptPrompt .btn-primary:not(.pt-disabled)');
        if (b) { e.preventDefault(); b.click(); }
      }
    });
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.seats.length) layout(); }, 60); });
    $('#ptStack').addEventListener('scroll', () => { if (S.seats.length) layout(); }, { passive: true });
    window.addEventListener('message', e => { if (e.origin === location.origin && e.data && e.data.source === 'archive' && e.data.type === 'leave') goBack(); });
  }

  // for the page's own tests: feed events by hand (playtable.html?debug=1)
  if (qs.get('debug')) window.__pt = { S, feed: ev => { queue.push(ev); return pump(); }, layout: () => layout(), reply: v => reply(v) };

  function boot() {
    try { const t = localStorage.getItem('mtg_theme') || 'dark'; const light = t === 'light' || (t === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches); if (light) document.documentElement.setAttribute('data-theme', 'light'); } catch (_) { /* dark */ }
    if (window.parent !== window) document.body.classList.add('pt-framed');
    wire();
    renderPrompt();
    const t = qs.get('t'), deck = qs.get('deck');
    if (qs.get('name')) $('#ptDeckName').textContent = qs.get('name');
    if (t) { connect(t); return; }
    if (qs.get('debug') && !deck) { uncover(); return; }
    if (!deck) { cover('No deck chosen', 'Open a deck in MTG Archive and choose Playtest table from its menu.', [{ label: 'Back to MTG Archive', primary: true, fn: goBack }]); return; }
    showSetup(deck);
  }
  boot();
})();
