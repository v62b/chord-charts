// Drawing on a chart with Apple Pencil or a finger.
// A chart is laid out again whenever its key, text size, or columns change, so a drawing can't remember where it was on the screen.
// Instead each mark belongs to the word it was drawn at, and is measured from that word in text heights. It moves and scales with the word.
// On an original page nothing moves, so there a mark is measured from the corner of the page.
import { inkLine, lineMark } from './store.js';

export const COLORS = { yellow: '#ffd84d', red: '#ff6f61', green: '#5fe08a', white: '#ffffff' };
const PAGE_UNITS = 36, NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };

const words = ln => { const all = ln.querySelectorAll('.w, .c, .t'); return all.length ? [...all] : [ln.querySelector('.body')]; };
const lines = page => [...page.querySelectorAll('.ln[data-i]:not(.gap):not(.credit)')];
const gapTo = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

// Where a mark's own zero is on the screen now, or null if its line isn't on this page.
function originOf(m, page, song, em) {
  if (m.pg) {
    const c = page.n === m.pg && page.el.querySelector('canvas');
    if (!c) return null;
    const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, em: r.width / PAGE_UNITS };
  }
  if (page.n) return null;
  const ln = page.el.querySelector(`.ln[data-i="${inkLine(m, song)}"]:not(.gap):not(.credit)`);
  if (!ln) return null;
  const all = words(ln), r = all[Math.min(m.w, all.length - 1)].getBoundingClientRect();
  return { x: r.left, y: r.bottom, em };
}
// The word nearest to the middle of what was just drawn.
function anchorAt(x, y, page, song, em) {
  if (page.n) { const c = page.el.querySelector('canvas'), r = c?.getBoundingClientRect(); return r && { m: { pg: page.n }, o: { x: r.left, y: r.top, em: r.width / PAGE_UNITS } }; }
  let best = null;
  for (const ln of lines(page.el)) words(ln).forEach((el, w) => {
    const r = el.getBoundingClientRect(), d = gapTo(r, x, y);
    if (!best || d < best.d) best = { d, m: { at: Number(ln.dataset.i), w }, o: { x: r.left, y: r.bottom, em } };
  });
  if (best) best.m.line = lineMark(song.lines[best.m.at]);
  return best;
}

/* The highlighter doesn't keep the stroke. It keeps which words or chords were highlighted, { at, w, to, r }, and draws neat bars behind them,
   so a shaky hand still gives a straight line, and the bar follows the words when they wrap. r is 'ch' for chords only, 'all' for words with their chords. */

const join = (a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
const midY = r => (r.top + r.bottom) / 2;
// The box around a word's letters, without its chord or the space after it.
function letters(el) {
  if (!el.matches('.w')) return el.matches('.body') && !el.textContent ? null : el.getBoundingClientRect();
  let box = null;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode, text = t.data, end = text.trimEnd().length, start = text.length - text.trimStart().length;
    if (end <= start || t.parentNode.closest('.ch')) continue;
    const range = document.createRange(); range.setStart(t, start); range.setEnd(t, end);
    const r = range.getBoundingClientRect(); box = box ? join(box, r) : join(r, r);
  }
  return box;
}
// Everything on a line that can be highlighted: its words, or its chords.
const parts = (ln, kind) => (kind === 'ch' ? [...ln.querySelectorAll('.ch')].map(el => el.getBoundingClientRect()) : words(ln).map(letters)).map((r, i) => r && { ...join(r, r), i }).filter(Boolean);
const closest = (list, x, y) => list.reduce((a, r) => { const d = gapTo(r, x, y); return !a || d < a.d ? { ...r, d } : a; }, null);

// Works out what a stroke was meant to highlight. p holds screen points: x, y, x, y…
function highlighted(p, page, song, em) {
  const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), y = [...ys].sort((a, b) => a - b)[ys.length >> 1], all = lines(page.el);
  const find = (x, y) => { let best = null; for (const ln of all) for (const kind of ['', 'ch']) { const c = closest(parts(ln, kind), x, y); if (c && (!best || c.d < best.d)) best = { ...c, ln, kind }; } return best; };
  const mark = (ln, w, to, r) => { const at = Number(ln.dataset.i); return { at, w, to, line: lineMark(song.lines[at]), ...(r ? { r } : {}) }; };
  let from = find(xs[0], ys[0]), until = find(xs.at(-1), ys.at(-1));
  // Dragged down across rows: like selecting text, from the first word to the last.
  if (from && until && Math.abs(ys.at(-1) - ys[0]) > em * 1.6 && Math.abs(midY(from) - midY(until)) > em * 1.6 && Math.min(from.d, until.d) < em * 1.2) {
    if (ys[0] > ys.at(-1)) [from, until] = [until, from];
    const r = from.kind === 'ch' ? 'all' : '', word = c => c.kind === 'ch' ? closest(parts(c.ln, ''), (c.left + c.right) / 2, c.bottom)?.i ?? 0 : c.i;
    const a = all.indexOf(from.ln), b = all.indexOf(until.ln);
    return all.slice(a, b + 1).map((ln, n) => { const last = words(ln).length - 1, w = n ? 0 : word(from), to = a + n === b ? word(until) : last; return mark(ln, Math.min(w, to), Math.max(w, to), r); });
  }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), hit = [x0, (x0 + x1) / 2, x1].map(x => find(x, y)).filter(Boolean).sort((a, b) => a.d - b.d)[0];
  if (!hit || hit.d > em * 1.2) return [];
  const touched = kind => {
    const row = parts(hit.ln, kind), near = kind === hit.kind ? hit : closest(row, (x0 + x1) / 2, y);
    const over = near ? row.filter(r => Math.abs(midY(r) - midY(near)) < em * 0.6 && Math.min(x1, r.right) - Math.max(x0, r.left) > Math.min(r.right - r.left, em * 2) * 0.35) : [];
    return over.length ? over : near ? [near] : [];
  };
  const got = touched(hit.kind), chords = hit.kind ? got : touched('ch'), sung = hit.kind ? touched('') : got;
  // A stroke tall enough to cover both rows takes the words and their chords.
  const both = chords.length && sung.length && Math.min(...ys) < midY(chords[0]) && Math.max(...ys) > midY(sung[0]) && midY(sung[0]) - midY(chords[0]) < em * 2;
  const use = both ? sung : got;
  return [mark(hit.ln, use[0].i, use.at(-1).i, both ? 'all' : hit.kind)];
}
// The bars for a highlight, one for each row its words sit on now.
function barsFor(m, page, song, em) {
  const ln = !page.n && page.el.querySelector(`.ln[data-i="${inkLine(m, song)}"]:not(.gap):not(.credit)`);
  if (!ln) return [];
  const all = parts(ln, m.r === 'ch' ? 'ch' : ''), top = all.at(-1)?.i ?? 0, w = Math.min(m.w, top), to = Math.min(m.to, top), rows = [];
  const el = m.r === 'all' ? words(ln) : null;
  for (const r of all) {
    if (r.i < w || r.i > to) continue;
    let box = r; if (el) for (const c of el[r.i].querySelectorAll('.ch')) box = join(box, c.getBoundingClientRect());
    const row = rows.find(o => Math.abs(o.bottom - box.bottom) < em * 0.5);
    if (row) Object.assign(row, join(row, box)); else rows.push({ ...box });
  }
  const pad = em * 0.12;
  return rows.map(r => ({ left: r.left - pad, top: r.top, right: r.right + pad, bottom: r.bottom }));
}
const barEl = (r, base, color, em) => svg('rect', { x: (r.left - base.left).toFixed(1), y: (r.top - base.top).toFixed(1), width: (r.right - r.left).toFixed(1), height: (r.bottom - r.top).toFixed(1), rx: (em * 0.16).toFixed(1), fill: COLORS[color] || COLORS.yellow });

// A smooth line through the points, by curving between their midpoints.
function curve(p) {
  if (p.length < 4) return `M${p[0]} ${p[1]}l.01 0`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${((p[i] + p[i + 2]) / 2).toFixed(1)} ${((p[i + 1] + p[i + 3]) / 2).toFixed(1)}`;
  return d + `L${p.at(-2)} ${p.at(-1)}`;
}
const pathFor = (k, color, em) => svg('path', { fill: 'none', stroke: COLORS[color] || COLORS.yellow, 'stroke-width': (em * (k === 'hl' ? 0.95 : 0.11)).toFixed(2), 'stroke-linecap': k === 'hl' ? 'butt' : 'round', 'stroke-linejoin': 'round', ...(k === 'hl' ? { opacity: 0.36 } : {}) });

// Draws every mark that belongs on this page. Returns what's there, for the eraser.
export function drawInk(page, homes, song, em) {
  for (const old of page.el.querySelectorAll('.ink')) old.remove();
  const found = [], layer = svg('svg', { class: 'ink', 'aria-hidden': 'true' }), under = svg('svg', { class: 'ink under', 'aria-hidden': 'true' }), base = page.el.getBoundingClientRect();
  for (const home of homes) for (const m of home.ink || []) {
    if (['cue', 'hot', 'beat'].includes(m.k)) continue;   // part of the line itself, see marks.js
    if (!m.s) {
      const bars = barsFor(m, page, song, em), g = svg('g', {});
      g.append(...bars.map(r => barEl(r, base, m.c, em))); if (bars.length) { under.append(g); found.push({ home, m, bars: bars.map(r => ({ left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top })), el: g }); }
      continue;
    }
    const o = originOf(m, page, song, em);
    if (!o) continue;
    m.s.forEach((s, i) => {
      const px = s.map((v, j) => +((j % 2 ? o.y - base.top : o.x - base.left) + v / 100 * o.em).toFixed(1)), el = pathFor(m.k, m.c, o.em);
      el.setAttribute('d', curve(px)); layer.append(el); found.push({ home, m, i, px, el });
    });
  }
  page.el.prepend(under); page.el.append(layer);
  return found;
}

// There are no words to snap to on an original page, so a highlight that runs across is made level instead.
function level(live, at) {
  const p = live.p, xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2);
  if (at.tool !== 'hl' || !at.page.n || Math.max(...xs) - Math.min(...xs) < (Math.max(...ys) - Math.min(...ys)) * 2) return p;
  const y = [...ys].sort((a, b) => a - b)[ys.length >> 1];
  return [Math.min(...xs), y, Math.max(...xs), y];
}

// Follows one pen or finger over the page. `pad` says what's being drawn on: { page, song, em, tool, color, home, homes, saved(home, before), blocked() }.
export function inkPad(view, takes, pad) {
  let live = null, last = null;
  const point = e => { const b = live.base; return [+(e.clientX - b.left).toFixed(1), +(e.clientY - b.top).toFixed(1)]; };
  const near = (p, x, y, reach) => { for (let i = 0; i < p.length; i += 2) { const x1 = p[i], y1 = p[i + 1], x2 = p[i + 2] ?? x1, y2 = p[i + 3] ?? y1, len = (x2 - x1) ** 2 + (y2 - y1) ** 2, t = len ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / len)) : 0; if (Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1)) < reach) return true; } return false; };
  function erase(x, y) {
    const at = pad();
    for (const f of live.found) {
      if (f.gone || !(f.bars ? f.bars.some(r => gapTo(r, x, y) < 3) : near(f.px, x, y, f.m.k === 'hl' ? at.em * 0.5 : 12))) continue;
      if (f.home !== at.home) { live.other = true; continue; }
      f.gone = true; f.el.remove();
    }
  }
  // On a chart the highlighter shows the words it has caught while the pen is still moving.
  const snap = at => highlighted(live.p.map((v, i) => v + (i % 2 ? live.base.top : live.base.left)), at.page, at.song, at.em);
  function preview() {
    const at = pad(); live.marks = snap(at);
    live.g.replaceChildren(...live.marks.flatMap(m => barsFor(m, at.page, at.song, at.em)).map(r => barEl(r, live.base, at.color, at.em)));
  }
  view.addEventListener('pointerdown', e => {
    if (!takes(e) || live) return;
    e.preventDefault();
    const at = pad();
    try { view.setPointerCapture(e.pointerId); } catch {}
    live = { id: e.pointerId, base: at.page.el.getBoundingClientRect(), p: [], page: at.page };
    const [x, y] = point(e); live.p.push(x, y);
    if (at.tool === 'erase') { live.found = drawInk(at.page, at.homes, at.song, at.em); erase(x, y); return; }
    if (at.tool === 'hl' && !at.page.n) { live.g = svg('g', {}); at.page.el.querySelector('.ink.under')?.append(live.g); preview(); return; }
    const em = at.page.n ? (at.page.el.querySelector('canvas')?.getBoundingClientRect().width || 0) / PAGE_UNITS : at.em;
    live.el = pathFor(at.tool, at.color, em || at.em); live.el.setAttribute('d', curve(live.p)); at.page.el.querySelector('.ink:not(.under)')?.append(live.el);
  });
  view.addEventListener('pointermove', e => {
    if (!live || e.pointerId !== live.id) return;
    const more = e.getCoalescedEvents?.(); 
    for (const c of more?.length ? more : [e]) {
      const [x, y] = point(c), n = live.p.length;
      if (Math.hypot(x - live.p[n - 2], y - live.p[n - 1]) < 1.5) continue;
      live.p.push(x, y); if (live.found) erase(x, y);
    }
    if (live.g) preview();
    live.el?.setAttribute('d', curve(level(live, pad())));
  });
  const drop = e => { if (live && e.pointerId === live.id) { const at = pad(); live = null; drawInk(at.page, at.homes, at.song, at.em); } };
  view.addEventListener('pointercancel', drop);
  view.addEventListener('pointerup', e => {
    if (!live || e.pointerId !== live.id) return;
    const { base, found, other, page, marks } = live, at = pad(), p = level(live, at); live = null;
    if (page !== at.page) return;
    const before = at.home.ink || [];
    if (marks) {
      if (!marks.length) { drawInk(at.page, at.homes, at.song, at.em); return at.missed(); }
      const covers = (n, m) => !m.s && m.k === 'hl' && inkLine(m, at.song) === n.at && (m.r || '') === (n.r || '') && m.w >= n.w && m.to <= n.to;
      at.home.ink = [...before.filter(m => !marks.some(n => covers(n, m))), ...marks.map(m => ({ ...m, k: 'hl', c: at.color }))];
      last = null; at.saved(at.home, before); return;
    }
    if (found) {
      const gone = found.filter(f => f.gone);
      if (!gone.length) { if (other) at.blocked(); return; }
      at.home.ink = before.map(m => { const out = new Set(gone.filter(f => f.m === m).map(f => f.i)); return out.size && m.s ? { ...m, s: m.s.filter((_, i) => !out.has(i)) } : m; }).filter(m => m.s ? m.s.length : !gone.some(f => f.m === m));
      last = null; at.saved(at.home, before); return;
    }
    const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const store = o => p.map((v, i) => Math.round(((i % 2 ? v + base.top - o.y : v + base.left - o.x) / o.em) * 100));
    // Strokes made right after each other, close together, are one word or shape, so they stay together when the chart moves.
    const near2 = last && last.home === at.home && before.at(-1) === last.m && last.m.k === at.tool && last.m.c === at.color && e.timeStamp - last.t < 1500 && box[0] < last.box[2] + at.em * 2 && box[2] > last.box[0] - at.em * 2 && box[1] < last.box[3] + at.em && box[3] > last.box[1] - at.em;
    const o = near2 && originOf(last.m, at.page, at.song, at.em);
    let m;
    if (o) { m = { ...last.m, s: [...last.m.s, store(o)] }; at.home.ink = [...before.slice(0, -1), m]; }
    else {
      const a = anchorAt((box[0] + box[2]) / 2 + base.left, (box[1] + box[3]) / 2 + base.top, at.page, at.song, at.em);
      if (!a) return drawInk(at.page, at.homes, at.song, at.em);
      m = { ...a.m, k: at.tool, c: at.color, s: [store(a.o)] }; at.home.ink = [...before, m];
    }
    last = { m, home: at.home, t: e.timeStamp, box: o ? [Math.min(box[0], last.box[0]), Math.min(box[1], last.box[1]), Math.max(box[2], last.box[2]), Math.max(box[3], last.box[3])] : box };
    at.saved(at.home, before);
  });
  // Keeps iPadOS from selecting text or starting a long press under the pen.
  for (const t of ['touchstart', 'touchmove']) view.addEventListener(t, e => { if (pad().on) e.preventDefault(); }, { passive: false });
}
