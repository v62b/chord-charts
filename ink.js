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
  page.el.querySelector('.ink')?.remove();
  const found = [], layer = svg('svg', { class: 'ink', 'aria-hidden': 'true' }), base = page.el.getBoundingClientRect();
  for (const home of homes) for (const m of home.ink || []) {
    const o = originOf(m, page, song, em);
    if (!o) continue;
    m.s.forEach((s, i) => {
      const px = s.map((v, j) => +((j % 2 ? o.y - base.top : o.x - base.left) + v / 100 * o.em).toFixed(1)), el = pathFor(m.k, m.c, o.em);
      el.setAttribute('d', curve(px)); layer.append(el); found.push({ home, m, i, px, el });
    });
  }
  page.el.append(layer);
  return found;
}

// Follows one pen or finger over the page. `pad` says what's being drawn on: { page, song, em, tool, color, home, homes, saved(home, before), blocked() }.
export function inkPad(view, takes, pad) {
  let live = null, last = null;
  const point = e => { const b = live.base; return [+(e.clientX - b.left).toFixed(1), +(e.clientY - b.top).toFixed(1)]; };
  const near = (p, x, y, reach) => { for (let i = 0; i < p.length; i += 2) { const x1 = p[i], y1 = p[i + 1], x2 = p[i + 2] ?? x1, y2 = p[i + 3] ?? y1, len = (x2 - x1) ** 2 + (y2 - y1) ** 2, t = len ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / len)) : 0; if (Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1)) < reach) return true; } return false; };
  function erase(x, y) {
    const at = pad();
    for (const f of live.found) {
      if (f.gone || !near(f.px, x, y, f.m.k === 'hl' ? at.em * 0.5 : 12)) continue;
      if (f.home !== at.home) { live.other = true; continue; }
      f.gone = true; f.el.remove();
    }
  }
  view.addEventListener('pointerdown', e => {
    if (!takes(e) || live) return;
    e.preventDefault();
    const at = pad();
    try { view.setPointerCapture(e.pointerId); } catch {}
    live = { id: e.pointerId, base: at.page.el.getBoundingClientRect(), p: [], page: at.page };
    const [x, y] = point(e); live.p.push(x, y);
    if (at.tool === 'erase') { live.found = drawInk(at.page, at.homes, at.song, at.em); erase(x, y); return; }
    const em = at.page.n ? (at.page.el.querySelector('canvas')?.getBoundingClientRect().width || 0) / PAGE_UNITS : at.em;
    live.el = pathFor(at.tool, at.color, em || at.em); live.el.setAttribute('d', curve(live.p)); at.page.el.querySelector('.ink')?.append(live.el);
  });
  view.addEventListener('pointermove', e => {
    if (!live || e.pointerId !== live.id) return;
    const more = e.getCoalescedEvents?.(); 
    for (const c of more?.length ? more : [e]) {
      const [x, y] = point(c), n = live.p.length;
      if (Math.hypot(x - live.p[n - 2], y - live.p[n - 1]) < 1.5) continue;
      live.p.push(x, y); if (live.found) erase(x, y);
    }
    live.el?.setAttribute('d', curve(live.p));
  });
  const drop = e => { if (live && e.pointerId === live.id) { const at = pad(); live = null; drawInk(at.page, at.homes, at.song, at.em); } };
  view.addEventListener('pointercancel', drop);
  view.addEventListener('pointerup', e => {
    if (!live || e.pointerId !== live.id) return;
    const { p, base, found, other, page } = live, at = pad(); live = null;
    if (page !== at.page) return;
    const before = at.home.ink || [];
    if (found) {
      const gone = found.filter(f => f.gone);
      if (!gone.length) { if (other) at.blocked(); return; }
      at.home.ink = before.map(m => { const out = new Set(gone.filter(f => f.m === m).map(f => f.i)); return out.size ? { ...m, s: m.s.filter((_, i) => !out.has(i)) } : m; }).filter(m => m.s.length);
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
