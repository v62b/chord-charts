// Reads a picture of a chart. Everything runs on the device, using Tesseract compiled for the browser.
import { loosen, marksOf } from './rows.js';
import { mightBeChords, looksLikeChords, settle, apart, commonChords, strangeness, keyFrom, cleanLyric, readings } from './ocr-fix.js';

const here = p => new URL(p, import.meta.url).href;
let boot;
function engine() {
  return boot ||= (async () => {
    const { default: T } = await import('./vendor/ocr/tesseract.js');
    return T.createWorker('eng', 1, { workerPath: here('./vendor/ocr/worker.js'), corePath: here('./vendor/ocr/core.js'), langPath: here('./vendor/ocr'), workerBlobURL: false, cacheMethod: 'none' });
  })().catch(e => { boot = null; throw e; });
}
// The reader holds a lot of memory, so let go of it as soon as an import is done.
export async function stopReader() { const w = boot; boot = null; try { await (await w)?.terminate(); } catch { /* already gone */ } }

// The picture is handed over ready-made. Left to itself the reader asks for it with toBlob, which Chrome can hold back for a second each time.
async function look(image, mode, dx = 0, dy = 0) {
  const w = await engine();
  await w.setParameters({ tessedit_pageseg_mode: String(mode), user_defined_dpi: '300' });
  const { data } = await w.recognize(image.toDataURL('image/png'), {}, { blocks: true, text: false });
  return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(l => ({
    slope: l.bbox.x1 - l.bbox.x0 > 300 ? (l.baseline.y1 - l.baseline.y0) / (l.baseline.x1 - l.baseline.x0) : null,
    words: l.words.filter(v => v.text.trim()).map(v => ({
      t: v.text.trim(), conf: v.confidence, x: v.bbox.x0 + dx, x1: v.bbox.x1 + dx, top: v.bbox.y0 + dy, bottom: v.bbox.y1 + dy,
      base: dy + l.baseline.y0 + (l.baseline.y1 - l.baseline.y0) * ((v.bbox.x0 + v.bbox.x1) / 2 - l.baseline.x0) / ((l.baseline.x1 - l.baseline.x0) || 1),
      cx: v.symbols?.length === v.text.trim().length ? v.symbols.map(s => s.bbox.x0 + dx) : null,
    })),
  })).filter(l => l.words.length);
}

const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
// Letter heights give the type size: capitals and tall letters are about 0.72 of it, more with a tail below the line.
function sizeOf(words) {
  const hs = words.filter(w => /[A-Zbdfhklt0-9]/.test(w.t) && !/[|()\/]/.test(w.t)).map(w => (w.bottom - w.top) / (/[gjpqy,;]/.test(w.t) ? 0.93 : 0.73));
  return hs.length ? median(hs) : null;
}

// The dark marks on the page, as { width, height, at(x, y) }. "Dark" is judged against the paper, so grey scans work too.
function inkOf(canvas) {
  const { width, height } = canvas, px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
  const lum = new Uint8Array(width * height), tally = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) { lum[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10; tally[lum[i]]++; }
  let paper = 255; for (let seen = 0; paper > 0 && seen < lum.length * 0.3; paper--) seen += tally[paper];
  return { width, height, cut: paper * 0.62, lum, at: (x, y) => x >= 0 && y >= 0 && x < width && y < height && lum[y * width + x] < paper * 0.62 };
}

// Two-column pages are read one column at a time, or the reader runs the columns together.
function areas(ink) {
  const { width: W, height: H } = ink, all = [{ whole: true, x: 0, y: 0, w: W, h: H }], step = 3, mid = Math.round(H * 0.4);
  let best = null;
  // For each possible gutter, how far a clear strip runs up and down from the middle of the page.
  const strip = Math.round(W * 0.006), rowInk = (x0, x1, y) => { for (let x = x0; x < x1; x += 2) if (ink.at(x, y)) return true; return false; };
  for (let x = Math.round(W * 0.32); x < W * 0.68; x += 5) {
    if (rowInk(x, x + strip, mid)) continue;
    let y0 = mid, y1 = mid;
    while (y0 > 0 && !rowInk(x, x + strip, y0 - step)) y0 -= step;
    while (y1 < H && !rowInk(x, x + strip, y1 + step)) y1 += step;
    if (y1 - y0 < H * 0.3) continue;
    if (!best || y1 - y0 > best.y1 - best.y0 + H * 0.02) best = { x, y0, y1 };
  }
  if (!best) return all;
  const c = best.x + (strip >> 1), y0 = Math.max(0, best.y0), y1 = Math.min(H, best.y1);
  let left = 0, right = 0, flush = new Map();
  for (let y = y0; y < y1; y += step) {
    if (rowInk(0, c, y)) left++;
    for (let x = c; x < W; x += 2) if (ink.at(x, y)) { right++; const k = Math.round(x / 12); flush.set(k, (flush.get(k) || 0) + 1); break; }
  }
  // A real second column has plenty in it, and its lines share a left edge.
  if (right < left * 0.2 || right * step < H * 0.075 || Math.max(...[...flush].map(([k, n]) => n + (flush.get(k + 1) || 0))) < right * 0.4) return all;
  return [{ x: 0, y: 0, w: W, h: y0 }, { x: 0, y: y0, w: c, h: y1 - y0 }, { x: c, y: y0, w: W - c, h: y1 - y0 }, { x: 0, y: y1, w: W, h: H - y1 }].filter(a => a.h > 30);
}
function cut(canvas, a) {
  const c = document.createElement('canvas'); c.width = a.w; c.height = a.h;
  c.getContext('2d').drawImage(canvas, -a.x, -a.y);
  return c;
}

// Cuts a row into separate chords by the white space between them, following the tilt of the page.
function chop(ink, row, skew, em) {
  // A word's box can be drawn too tall and catch the next line, so the row's own baseline has the last say.
  const foot = median(row.map(w => w.base - skew * (w.x + w.x1) / 2)), top = Math.max(foot - em * 1.15, Math.min(...row.map(w => w.top - skew * w.x)) - em * 0.12), height = Math.min(foot + em * 0.28, Math.max(...row.map(w => w.bottom - skew * w.x)) + em * 0.1) - top;
  const from = Math.max(0, Math.round(Math.min(...row.map(w => w.x)) - em)), to = Math.min(ink.width, Math.round(Math.max(...row.map(w => w.x1)) + em)), out = [];
  for (let x = from, cur = null; x < to; x++) {
    let n = 0, hi = 1e9, lo = -1;
    for (let y = Math.round(top + skew * x), e = y + height; y < e; y++) if (ink.at(x, y)) { n++; if (y < hi) hi = y; if (y > lo) lo = y; }
    if (n < 2) continue;
    if (cur && x - cur.x1 < em * 0.25) { cur.x1 = x + 1; cur.top = Math.min(cur.top, hi); cur.bottom = Math.max(cur.bottom, lo + 1); cur.ink += n; }
    else out.push(cur = { x, x1: x + 1, top: hi, bottom: lo + 1, ink: n });
  }
  return trim(ink, out, skew).filter(b => b.bottom - b.top > em * 0.42 && b.ink > em * 1.2);
}
// The strip a row is cut from can catch the tops of the lyrics below, or the feet of the line above. Keeps only the chord itself.
function trim(ink, spots, skew) {
  const runs = b => {
    const out = [];
    for (let y = b.top; y < b.bottom; y++) {
      let n = 0; for (let x = b.x; x < b.x1; x++) if (ink.at(x, y)) n++;
      if (!n) continue;
      const r = out.at(-1);
      if (r && y - r.bottom < 2) { r.bottom = y + 1; r.ink += n; } else out.push({ top: y, bottom: y + 1, ink: n });
    }
    return out;
  };
  const cutTo = (b, top, bottom) => {
    let x = 1e9, x1 = -1, y0 = 1e9, y1 = -1, n = 0;
    for (let y = Math.max(b.top, Math.round(top)); y < Math.min(b.bottom, Math.round(bottom)); y++) for (let i = b.x; i < b.x1; i++) if (ink.at(i, y)) { n++; if (i < x) x = i; if (i >= x1) x1 = i + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
    return n ? { x, x1, top: y0, bottom: y1, ink: n } : { ...b, ink: 0 };
  };
  const main = spots.map(b => { const rs = runs(b); return rs.length ? rs.reduce((p, r) => r.ink > p.ink ? r : p) : b; });
  // Where most of the row's marks sit, for the ones that touch their neighbours and have no white gap to cut at.
  const mids = spots.map(b => skew * (b.x + b.x1) / 2), big = main.map((r, i) => [r.top - mids[i], r.bottom - mids[i], r.ink]).filter(r => r[2] > 20).sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]));
  const usual = big.length > 2 ? big[big.length >> 1] : null;
  return spots.map((b, i) => {
    const r = main[i], h = usual && usual[1] - usual[0];
    if (usual && r.bottom - r.top > h * 1.25) return cutTo(b, usual[0] + mids[i] - h * 0.12, usual[1] + mids[i] + h * 0.08);
    return cutTo(b, r.top, r.bottom);
  });
}

function crop(canvas, b, edge, k = 1) {
  const c = document.createElement('canvas'), w = b.x1 - b.x + 6, hgt = b.bottom - b.top + 6, g = c.getContext('2d');
  c.width = Math.round(w * k) + edge * 2; c.height = Math.round(hgt * k) + edge * 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(canvas, b.x - 3, b.top - 3, w, hgt, edge, edge, w * k, hgt * k);
  return c;
}
// Many charts print the 7 or maj7 of a chord small and raised, too small to read well. Redraws such a chord with everything full size on one line.
function flatten(canvas, ink, b) {
  const w = b.x1 - b.x, hgt = b.bottom - b.top, lum = new Uint8Array(w * hgt).fill(255);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) if (ink.at(b.x + x, b.top + y)) lum[y * w + x] = 0;
  const all = marksOf({ width: w, height: hgt, lum, cut: 128 }).marks.filter(m => m.n > 6).sort((p, q) => p.x - q.x), first = all.find(m => m.bottom - m.top > hgt * 0.45);
  if (!first) return null;
  const cap = first.bottom - first.top, foot = first.bottom, parts = []; let any = false;
  // Letters, left to right, with dots joined to whatever they sit over.
  for (const m of all) { const p = parts.at(-1); if (p && m.x < p.x1 - (m.x1 - m.x) * 0.5) { p.x1 = Math.max(p.x1, m.x1); p.top = Math.min(p.top, m.top); p.bottom = Math.max(p.bottom, m.bottom); } else parts.push({ x: m.x, x1: m.x1, top: m.top, bottom: m.bottom }); }
  const groups = [];
  for (const p of parts) {
    const h = p.bottom - p.top, up = p.x > first.x1 - cap * 0.2 && h > cap * 0.28 && h < cap * 0.85 && (p.bottom < foot - cap * 0.17 || (groups.at(-1)?.up && p.bottom < foot - cap * 0.05 && p.top < foot - cap * 0.5 && h < cap * 0.75));
    if (groups.at(-1)?.up === up) groups.at(-1).parts.push(p); else groups.push({ up, parts: [p] });
  }
  for (const g of groups) {
    g.x = g.parts[0].x; g.x1 = Math.max(...g.parts.map(p => p.x1)); g.k = 1; g.foot = foot;
    if (!g.up) continue;
    g.foot = median(g.parts.map(p => p.bottom));
    const hs = g.parts.map(p => g.foot - p.top), tall = Math.max(...hs), low = g.parts.length > 2 && Math.min(...hs) > tall * 0.8;   // "sus" has no tall letters
    if (g.parts.length === 1 && tall < cap * 0.42) { g.up = false; g.foot = foot; continue; }   // a degree sign or a dash
    g.k = (low ? 0.73 : 1) * cap / tall; any = true;
  }
  if (!any) return null;
  const c = document.createElement('canvas'), g2 = c.getContext('2d', { willReadFrequently: true }), pad = 6, gap = Math.max(2, Math.round(cap * 0.07));
  c.width = Math.round(groups.reduce((n, g) => n + (g.x1 - g.x) * g.k + gap * 2, 0)) + pad * 2 + 8; c.height = Math.round(cap * 2) + pad * 2;
  g2.fillStyle = '#fff'; g2.fillRect(0, 0, c.width, c.height);
  let x = pad; const line = Math.round(cap * 1.4) + pad;
  for (const [i, g] of groups.entries()) {
    if (i) x += g.up || groups[i - 1].up ? gap : g.x - groups[i - 1].x1;
    g2.save(); g2.beginPath(); g2.rect(x - 1, 0, (g.x1 - g.x) * g.k + 2, c.height); g2.clip();
    g2.drawImage(canvas, b.x + g.x - 1, b.top - 1, g.x1 - g.x + 2, hgt + 2, x - g.k, line - (g.foot + 1) * g.k, (g.x1 - g.x + 2) * g.k, (hgt + 2) * g.k); g2.restore();
    x += (g.x1 - g.x) * g.k;
  }
  const flat = inkOf(c); let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  flat.cut = ink.cut; flat.at = (i, j) => i >= 0 && j >= 0 && i < flat.width && j < flat.height && flat.lum[j * flat.width + i] < ink.cut;
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (flat.at(i, j)) { x0 = Math.min(x0, i); x1 = Math.max(x1, i + 1); y0 = Math.min(y0, j); y1 = Math.max(y1, j + 1); }
  return x1 > x0 ? { canvas: c, ink: flat, x: x0, x1, top: y0, bottom: y1 } : null;
}
async function readSpot(canvas, b) {
  const tries = [], go = async (mode, edge, k) => {
    const ws = (await look(b.flat ? crop(b.flat.canvas, b.flat, edge, k) : crop(canvas, b, edge, k), mode)).flatMap(l => l.words);
    tries.push({ t: ws.map(w => w.t).join(''), conf: ws.length ? Math.min(...ws.map(w => w.conf)) : 0 });
  };
  await go(7, 24); await go(10, 12);
  // Not clearly the same chord twice? Look again at other sizes, which catches small raised 7s and thin slashes.
  const [p, q] = tries.map(t => readings(t.t)[0]);
  if (!p || !q || p[0] !== q[0] || p[1] > 0.3 || tries[0].conf < 80) { await go(7, 30, 1.7); await go(7, 16, 0.7); }
  return tries;
}

// A small, size-free fingerprint of a mark, for spotting the same chord elsewhere on the page.
const GW = 40, GH = 20;
function print(ink, b) {
  const g = new Float32Array(GW * GH), w = (b.x1 - b.x) / GW, h = (b.bottom - b.top) / GH;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    let n = 0, d = 0;
    for (let y = Math.floor(b.top + j * h); y < b.top + (j + 1) * h; y++) for (let x = Math.floor(b.x + i * w); x < b.x + (i + 1) * w; x++) { n++; d += ink.at(x, y) ? 1 : 0; }
    g[j * GW + i] = n ? d / n : 0;
  }
  return g;
}
// Drawing a chord and comparing it with the page is the best check there is. Different builds of the same letters are close enough.
const FACES = ['Arial, Helvetica, "Liberation Sans"', 'Inter', 'Verdana, "DejaVu Sans"', '"Times New Roman", "Liberation Serif"', '"Courier New", "Liberation Mono"', 'Calibri, Carlito, "Gill Sans"', '"Trebuchet MS", "Avenir Next"', 'Georgia'];
const STYLES = FACES.flatMap(f => [700, 400].flatMap(w => [false, true].map(signs => ({ f, w, signs, made: new Map() }))));
const pad2 = 20;
let easel;
function drawn(sym, style) {
  let p = style.made.get(sym);
  if (p) return p;
  easel ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const px = 64, font = n => `${style.w} ${n}px ${style.f}`;
  easel.canvas.width = 460; easel.canvas.height = 130;
  easel.fillStyle = '#fff'; easel.fillRect(0, 0, 460, 130); easel.fillStyle = '#000'; easel.font = font(px); easel.fillText(style.signs ? sym.replace(/#/g, '♯').replace(/(?<=[A-G])b/g, '♭') : sym, pad2, 90);
  const { data } = easel.getImageData(0, 0, 460, 130), ink = { at: (i, j) => i >= 0 && j >= 0 && i < 460 && j < 130 && data[(j * 460 + i) * 4] < 150 };
  let x0 = 460, x1 = 0, y0 = 130, y1 = 0;
  for (let j = 0; j < 130; j++) for (let i = 0; i < 460; i++) if (ink.at(i, j)) { if (i < x0) x0 = i; if (i >= x1) x1 = i + 1; if (j < y0) y0 = j; if (j >= y1) y1 = j + 1; }
  p = { x: x0, x1, top: y0, bottom: y1 }; p.print = print(ink, p);
  style.made.set(sym, p);
  return p;
}
function unlike(b, p) {
  const box = b.flat || b, ra = (box.x1 - box.x) / (box.bottom - box.top), rb = (p.x1 - p.x) / (p.bottom - p.top), stretch = Math.abs(Math.log(ra / rb));
  if (stretch > 0.3) return 1;
  let d = 0, n = 0; for (let i = 0; i < b.print.length; i++) { d += Math.abs(b.print[i] - p.print[i]); n += b.print[i] + p.print[i]; }
  return d / (n || 1) + stretch * 0.8;
}
// Which typeface are this page's chords set in? Judged on the marks that were read without any doubt.
function typeface(spots) {
  const known = spots.filter(b => { const r = b.tries.slice(0, 2).map(t => readings(t.t)[0]); return r[0] && r[1] && r[0][0] === r[1][0] && r[0][1] <= 0.5; }).map(b => [b, readings(b.tries[0].t)[0][0]]).slice(0, 24);
  if (known.length < 3) return null;
  const best = STYLES.map(s => [median(known.map(([b, sym]) => unlike(b, drawn(sym, s)))), known.reduce((n, [b, sym]) => n + unlike(b, drawn(sym, s)), 0) / known.length, s]).sort((p, q) => p[0] + p[1] - q[0] - q[1])[0];
  return best[0] < 0.3 ? best[2] : null;
}
// Compares a mark with every chord it might be. Returns the best two different answers.
function lookalike(b, style, pool) {
  const all = new Set([...pool, ...b.tries.flatMap(t => readings(t.t).map(r => r[0]))]), read = new Set(b.tries.map(t => readings(t.t)[0]?.[0]));
  const ranked = [...all].map(sym => [unlike(b, drawn(sym, style)) - (read.has(sym) ? 0.03 : 0), sym]).sort((p, q) => p[0] - q[0]);
  return { sym: ranked[0][1], d: ranked[0][0], gap: (ranked[1]?.[0] ?? 1) - ranked[0][0], read: read.has(ranked[0][1]) };
}

// Marks the page pass walked right past, usually a lone chord with white space all around it.
function overlooked(ink, words, em) {
  const step = Math.max(4, Math.round(em / 8)), W = Math.ceil(ink.width / step), H = Math.ceil(ink.height / step), on = new Uint8Array(W * H);
  for (let y = 0; y < ink.height; y += 2) for (let x = 0; x < ink.width; x += 2) if (ink.lum[y * ink.width + x] < ink.cut) on[((y / step) | 0) * W + ((x / step) | 0)] = 1;
  for (const w of words) for (let y = Math.max(0, ((w.top - em * 0.2) / step) | 0); y <= Math.min(H - 1, (w.bottom + em * 0.2) / step); y++) for (let x = Math.max(0, ((w.x - em * 0.15) / step) | 0); x <= Math.min(W - 1, (w.x1 + em * 0.15) / step); x++) on[y * W + x] = 0;
  const out = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    let x0 = W, x1 = 0, y0 = H, y1 = 0; const todo = [i]; on[i] = 0;
    while (todo.length) {
      const j = todo.pop(), x = j % W, y = (j / W) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const a = x + dx, b = y + dy; if (a >= 0 && b >= 0 && a < W && b < H && on[b * W + a]) { on[b * W + a] = 0; todo.push(b * W + a); } }
    }
    const b = { x: x0 * step, x1: (x1 + 1) * step, top: y0 * step, bottom: (y1 + 1) * step }, h = b.bottom - b.top;
    if (h > em * 0.5 && h < em * 1.5 && b.x1 - b.x < em * 5 && b.x1 - b.x > em * 0.3) out.push(b);
  }
  return out.slice(0, 80);
}

const isBar = (b, em) => /^[|\[\]!lI1:]{1,2}$/.test(b.t) && b.x1 - b.x < em * 0.3, isMark = b => /^(\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?n\.?c\.?\)?|[-–—.]+)$/i.test(b.t);
// F and F#, or Bbm and Bm: the same chord but for a sharp or flat, which is the easiest part to lose.
const signOnly = (a, b) => a.replace(/(?<=[A-G])[#b]/g, '') === b.replace(/(?<=[A-G])[#b]/g, '');
// Returns { width, height, items } in the same shape a text PDF gives, so both go through the same chart builder.
export async function readPicture(picture) {
  let ink = inkOf(picture), places = areas(ink); const lines = [];
  const air = loosen(picture, ink, places), canvas = air.canvas;
  if (canvas !== picture) { ink = inkOf(canvas); places = air.places; }
  for (const [i, a] of places.entries()) for (const l of await look(a.whole ? canvas : cut(canvas, a), 4, a.x, a.y)) lines.push({ ...l, area: i });
  const skew = median(lines.map(l => l.slope).filter(s => s != null)) || 0;
  const body = median(lines.map(l => sizeOf(l.words)).filter(Boolean)) || 40, items = [];
  const put = (w, t, size, extra) => items.push({ str: t, x: w.x, y: w.base - skew * w.x, w: w.x1 - w.x, size, cx: w.cx?.length === t.length ? w.cx : null, ...extra });
  const rows = [];
  const judge = async l => {
    if (!mightBeChords(l.words)) return false;
    const spots = chop(ink, l.words, skew, body);
    if (!spots.length) return false;
    for (let i = 0; i < spots.length; i++) {
      let b = spots[i];
      b.flat = flatten(canvas, ink, b); b.tries = await readSpot(canvas, b);
      // A loosely spaced "Ab 13" is one chord.
      const p = spots[i - 1];
      if (p && b.x - p.x1 < body * 0.6 && b.tries.every(t => /^(6|7|9|11|13)$/.test(t.t)) && p.tries.some(t => /^[A-G]/.test(t.t))) {
        spots.splice(i - 1, 2, b = { ...b, x: p.x, top: Math.min(p.top, b.top), bottom: Math.max(p.bottom, b.bottom), ink: p.ink + b.ink }); i--;
        b.flat = flatten(canvas, ink, b); b.tries = await readSpot(canvas, b);
      }
      // The page pass gets a vote too, when it saw exactly this one mark as one word.
      const over = l.words.filter(w => Math.min(w.x1, b.x1) - Math.max(w.x, b.x) > 3);
      if (!b.flat && over.length === 1 && spots.filter(o => Math.min(over[0].x1, o.x1) - Math.max(over[0].x, o.x) > 3).length === 1) b.tries.push({ t: over[0].t, conf: over[0].conf });
      const clean = b.tries.filter(t => readings(t.t)[0]?.[1] <= 0.5 || /^[|x\d()]+$/.test(t.t)), best = (clean.length ? clean : b.tries).reduce((p, q) => q.conf > p.conf ? q : p); b.t = best.t; b.conf = best.conf;
    }
    l.maybe = spots;
    if (!looksLikeChords(spots) && !looksLikeChords(l.words)) return false;
    l.spots = spots; rows.push(l);
    return true;
  };
  const kept = [];
  for (const l of lines) {
    kept.push(l);
    if (await judge(l)) continue;
    // Two columns can come back as one line, so judge the pieces on either side of a wide gap separately.
    const parts = [];
    for (const w of [...l.words].sort((a, b) => a.x - b.x)) parts.length && w.x - parts.at(-1).words.at(-1).x1 < body * 1.6 ? parts.at(-1).words.push(w) : parts.push({ words: [w], area: l.area });
    if (parts.length > 1) { kept.pop(); for (const p of parts) { await judge(p); kept.push(p); } }
  }
  // A whole row can be walked past too. Any row of marks with next to nothing read on it gets judged by itself.
  for (const r of air.rows) {
    const on = r.marks.filter(m => m.bottom - m.top > body * 0.4), got = on.filter(m => lines.some(l => l.words.some(w => Math.min(w.x1, m.x1) > Math.max(w.x, m.x) && Math.min(w.bottom, m.bottom) - Math.max(w.top, m.top) > (m.bottom - m.top) * 0.5)));
    if (!on.length || got.length > on.length * 0.4 || r.x1 - r.x < body * 0.3) continue;
    const l = { area: r.area, words: [{ t: '', conf: 0, x: r.x, x1: r.x1, top: r.top + skew * r.x, bottom: r.bottom + skew * r.x, base: r.base + skew * (r.x + r.x1) / 2 }] };
    if (await judge(l)) { l.words[0].x = r.x; lines.push(l); kept.push(l); }
  }
  const extra = [];
  for (const b of overlooked(ink, [...lines.flatMap(l => l.words), ...rows.flatMap(l => l.spots)], body)) {
    b.tries = await readSpot(canvas, b);
    if (looksLikeChords([{ t: b.tries[0].t, conf: b.tries[0].conf }]) && /[A-G]/.test(b.tries[0].t)) extra.push(b);
  }
  const key = keyFrom(lines.map(l => l.words.map(w => w.t).join(' ')), rows.flatMap(l => l.spots.flatMap(w => readings(w.t)[0]?.[0] || [])));
  const real = b => !isBar(b, body) && !isMark(b), pool = commonChords(key);
  for (const l of kept) for (const b of l.maybe || []) b.print = print(b.flat?.ink || ink, b.flat || b);
  const style = typeface(rows.flatMap(l => l.spots).filter(real));
  if (style) for (const l of kept) if (l.maybe) {
    for (const b of l.maybe) if (real(b)) b.like = lookalike(b, style, pool);
    // A row the letters alone couldn't settle still counts if it looks like chords.
    const marks = l.maybe.filter(b => b.like);
    if (!l.spots && marks.length && marks.every(b => b.like.d < 0.2)) { l.spots = l.maybe; rows.push(l); }
  }
  for (const l of rows) l.spots = l.spots.flatMap(b => {
    b.got = settle(b.tries, key);
    const k = b.like;
    // Nobody saw a clear sharp or flat, and the drawn chord says it is the other one, which also suits the key.
    if (k && b.got && k.d < 0.5 && k.gap > 0.03 && k.sym !== b.got.sym && signOnly(k.sym, b.got.sym) && !b.tries.some(t => t.t.includes('#')) && strangeness(k.sym, key) < strangeness(b.got.sym, key)) b.got = { ...b.got, sym: k.sym, unsure: k.gap < 0.05 };
    else if (k && b.got && k.sym === b.got.sym && (k.d < 0.24 || (b.got.firm >= 0.5 && k.gap > 0.005) || (k.d < 0.4 && k.gap > 0.05))) b.got.unsure = false;
    else if (k && !(b.got?.firm >= 0.25 && k.sym[0] !== b.got.sym[0] && !(k.d < 0.2 && k.gap > 0.08)) && k.d < 0.3 && k.gap > 0.015 && (((k.d < 0.15 && k.gap > 0.04 && b.got && strangeness(k.sym, key) < strangeness(b.got.sym, key)) || (k.gap > 0.08 && ((k.d < 0.2 && (k.read || b.tries.length < 3) && !(b.got?.firm === 1)) || (k.d < 0.3 && b.got && signOnly(k.sym, b.got.sym) && strangeness(k.sym, key) < strangeness(b.got.sym, key))))) || (b.got?.unsure !== false && !(b.got?.firm >= 0.6)))) b.got = { sym: k.sym, cost: 0, firm: 0.6, unsure: !(k.d < 0.24 && ((k.read && k.gap > 0.03) || k.gap > 0.07)) };
    if (b.got && b.got.cost <= 1) return [b];
    const two = b.tries.map(t => apart(t.t)).find(Boolean);
    if (!two) return [b];
    const at = b.x + (b.x1 - b.x) * two[0].length / (two[0].length + two[1].length);
    return [{ ...b, x1: at - body * 0.4, t: two[0], got: { sym: readings(two[0])[0][0], unsure: true } }, { ...b, x: at, t: two[1], got: { sym: readings(two[1])[0][0], unsure: true } }];
  });
  // A chord that was clear somewhere on the page, and is most likely here too, needs no second opinion.
  const clear = new Set(rows.flatMap(l => l.spots).filter(b => b.got && !b.got.unsure).map(b => b.got.sym));
  for (const l of rows) for (const b of l.spots) if (b.got?.unsure && clear.has(b.got.sym) && (b.got.firm >= 0.5 || (strangeness(b.got.sym, key) < 0.5 && (b.got.firm > 0 || b.like?.sym === b.got.sym)))) b.got.unsure = false;
  for (const l of kept) {
    const size = sizeOf(l.words) || body;
    if (!l.spots) { l.words.forEach((w, i) => put(w, cleanLyric(w.t, i, l.words), size, { area: l.area })); continue; }
    const base = median(l.words.map(w => w.base - skew * w.x));
    for (const b of l.spots) {
      b.base = base + skew * b.x;
      if (isBar(b, body)) { put(b, '|', body, { area: l.area }); continue; }
      if (isMark(b)) { put(b, b.t, body, { area: l.area }); continue; }
      const c = b.got;
      // Something chord-like that can't be made out stays visible, in brackets, rather than vanishing.
      put(b, c ? c.sym : `(${b.t.replace(/[()\s]/g, '') || '?'}?)`, body, { area: l.area, unsure: c ? c.unsure : true });
    }
  }
  for (const b of extra) {
    b.base = b.bottom;
    const near = kept.reduce((p, l) => { const w = l.words[0], d = Math.abs(w.top - b.top) + Math.max(0, w.x - b.x1); return d < p.d ? { d, area: l.area } : p; }, { d: 1e9, area: 0 });
    put(b, settle(b.tries, key).sym, body, { area: near.area, unsure: true });
  }
  return { width: canvas.width, height: canvas.height, items, areas: Math.max(0, ...kept.map(l => l.area)) + 1 };
}
