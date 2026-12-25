'use strict';
// Earthbend N (701.66a): "Target land you control becomes a 0/0 land creature with haste that's still a land. Put N +1/+1
// counters on it. When it dies or is put into exile, return it to the battlefield tapped under your control."
//
// The data spells one earthbend several ways: a put_counter / grant_ability / grant_keyword with the keyword or the words
// "earthbend N", or the reminder text cut into its pieces (change_type, set_pt, grant_keyword haste, put_counter,
// grant_ability "when it dies or is exiled …"), sometimes with no piece naming earthbend at all. This reader finds, in one
// ability's effect list, one head effect per "earthbend N" of the printed words and claims the pieces around it:
//   head.rdEb  = { n, x }   n: the number, or null with x: the amount's words ("where X is …", read/amount.js)
//   piece.rdBy = 'earthbend' (runList and the announce walk skip it)
// The handler (effects.js earthbend) reads only these fields: the target land is chosen as the ability goes on the stack,
// "that land" after it is ctx.last. A wording it does not read is { unread } (keyword.js SPECIAL.earthbend parks it).
const AMOUNT = require('./amount');

const EB_TEXT = /\bearthbend\b/i;
const PIECE_OPS = new Set(['change_type', 'set_pt', 'grant_keyword', 'put_counter', 'grant_ability']);
const PIECE_TEXT = /^(?:|.*\b0\/0 creature\b.*|.*\bdies or is (?:put into )?exiled\b.*|put (?:\w+|x) \+1\/\+1 counters? on it\.?|haste)$/i;

const strip = t => String(t || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const named = e => EB_TEXT.test(String(e.keyword || '')) || EB_TEXT.test(String(e.text || ''));
const piece = e => PIECE_OPS.has(e.op) && (named(e) || PIECE_TEXT.test(String(e.text || '').trim()) || (e.op === 'grant_keyword' && /^haste$/i.test(String(e.keyword || '').trim())));

/** The "earthbend N" / "earthbend X, where X is …" clauses of the printed words, in order: [{ n, x } | { unread }]. */
function clauses(text) {
  const out = [], re = /\bearthbend (\d+|x)\b(?:, where x is ([^.]+))?/gi;
  let m;
  while ((m = re.exec(text))) {
    if (/^\d+$/.test(m[1])) { out.push({ n: +m[1], x: null }); continue; }
    if (!m[2]) { out.push({ unread: m[0] }); continue; }
    const a = AMOUNT.read({ kind: 'variable', formula: m[2].trim() });
    out.push(!a || a.unread || a.what === 'probe' ? { unread: m[0] } : { n: null, x: m[2].trim() });
  }
  return out;
}

/**
 * Read one effect list against its words: marks heads and pieces. Returns [{ n, x }|{ unread }] per earthbend found,
 * or [] when the words name none.
 */
function readList(es, text) {
  const t = strip(text), want = clauses(t);
  if (!want.length) return [];
  // Words this reader leaves to no one: the land changed further ("That land becomes an Island"), its power read by a
  // later clause ("that land's power"), an earthbend inside a delayed trigger or a choice the list does not hold.
  // e2 (The Legend of Kyoshi): "… That land becomes an Island in addition to its other types." with a word-less change_type
  // last in the list: that effect gets the sentence (read/change_type.js reads "that land" as ctx.last, the land earthbent)
  let t2 = t;
  { const m = /\s*that land becomes (an? [a-z]+) in addition to its other types\.?$/i.exec(t), last = (es || [])[(es || []).length - 1];
    if (m && last && last.op === 'change_type' && (!String(last.text || '').trim() || String(last.text).trim() === 'That land becomes ' + m[1] + ' in addition to its other types.') && (es || []).length > 1) {   // (mix18: a second read finds the sentence it filed already)
      last.text = 'That land becomes ' + m[1] + ' in addition to its other types.'; if (last.rd) delete last.rd; t2 = t.slice(0, m.index); } }
  const t2w = t2; t2 = t2.replace(/\s*then each creature you control with power less than or equal to that land's power gains [a-z ,]+? until end of turn\.?/i, ' '); const landKw = t2 !== t2w;   // e2 (Earthshape): filter.js reads that land (ctx.earthLand)
  if (/\bthat land becomes\b|\bthat land's power\b|\bwhen that creature dies\b|\bchoose up to x\b/i.test(t2)) return [{ unread: t.slice(0, 120) }];
  const heads = [];
  let run = null;                                   // the earthbend whose pieces follow
  for (const e of es || []) {
    if (!e || !e.op) { run = null; continue; }
    // (e2 Earthshape: the keywords of the "that land's power" sentence, the data's word-less second one included, are not earthbend's)
    if (landKw && e.op === 'grant_keyword' && !/^haste$/i.test(String(e.keyword || '')) && (/^then each creature you control with power less than or equal to that land's power\b/i.test(String(e.text || '').trim()) || !String(e.text || '').trim())) { run = null; continue; }
    const isNamed = named(e) && PIECE_OPS.has(e.op);
    if (isNamed && (!run || run.namedHead)) { run = { head: e, namedHead: true, ops: new Set([e.op]), pieces: [] }; heads.push(run); continue; }
    if (piece(e)) {
      if (!run) { run = { head: e, namedHead: isNamed, ops: new Set([e.op]), pieces: [] }; heads.push(run); continue; }
      if (run.ops.has(e.op) && e.op !== 'grant_ability') { run = null; continue; }
      if (isNamed) run.namedHead = true;
      run.ops.add(e.op); run.pieces.push(e); continue;
    }
    run = null;
  }
  if (heads.length !== want.length) return [{ unread: t.slice(0, 120) }];
  return heads.map((h, i) => {
    const w = want[i];
    if (w.unread) return w;
    h.head.rdEb = { n: w.n, x: w.x };
    h.head.rd = { form: 'earthbend', n: w.n, x: w.x };
    for (const p of h.pieces) { p.rdBy = 'earthbend'; p.rd = { form: 'by', by: 'earthbend' }; }
    return { n: w.n, x: w.x };
  });
}

/** Every earthbend of a card's abilities (modes included), read and marked. [{ n, x }|{ unread }] */
function ofDef(def) {
  const out = [];
  for (const k of ['triggers', 'statics', 'activated']) for (const r of (def && def[k]) || []) {
    const a = r.a || r;
    if (!EB_TEXT.test(strip(a.text))) continue;
    const es = a.effects || [];
    const isModal = e => e && e.op === 'modal' && e.modes && e.modes.options;
    // (T326, Bumi, King of Three Trials: the modal filed inside a repeat_for_each of "choose up to X, where X is …", read/repeat_for_each.js once)
    const modal = es.find(isModal) || (es.length === 1 && es[0] && es[0].op === 'repeat_for_each' && (es[0].sub || []).length === 1 && isModal(es[0].sub[0]) ? es[0].sub[0] : null);
    if (modal) {
      // "Choose one — … • Earthbend 3.": each mode's list against its own line
      const lines = strip(a.text).split(/\s*•\s*/).slice(1);
      let found = 0;
      modal.modes.options.forEach((opt, i) => { if (lines[i] && EB_TEXT.test(lines[i])) { const r1 = readList(opt, lines[i]); found += r1.length; out.push(...r1); } });
      if (found < lines.filter(l => EB_TEXT.test(l)).length) out.push({ unread: strip(a.text).slice(0, 120) });
      continue;
    }
    // e2 (Fatal Fissure): "Choose target creature. When that creature dies this turn, you earthbend 4.": the earthbend is the delayed
    // trigger's (a branch on that condition, effects.js whenDies: its target land chosen as that trigger is put on the stack)
    { const br = es.length === 1 && es[0] && es[0].op === 'branch' && es[0].condition && /^when that creature dies this turn$/i.test(String(es[0].condition.text || '').trim()) && Array.isArray(es[0].sub) ? es[0] : null;
      const cm = br && /^choose target creature\. when that creature dies this turn, (you earthbend (?:\d+|x)\.?)$/i.exec(strip(a.text).trim());
      if (cm) { const r2 = readList(br.sub, cm[1]); out.push(...(r2.length ? r2 : [{ unread: strip(a.text).slice(0, 120) }])); continue; } }
    const r1 = readList(es, a.text);
    out.push(...(r1.length ? r1 : [{ unread: strip(a.text).slice(0, 120) }]));
  }
  return out;
}

module.exports = { ofDef, readList, clauses };
