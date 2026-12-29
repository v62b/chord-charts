// Reads a picture of a chart. Everything runs on the device, using Tesseract compiled for the browser.
import { mightBeChords, looksLikeChords, settle, keyFrom, cleanLyric, readings } from './ocr-fix.js';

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

async function look(image, mode, dx = 0, dy = 0) {
  const w = await engine();
  await w.setParameters({ tessedit_pageseg_mode: String(mode), user_defined_dpi: '300' });
  const { data } = await w.recognize(image, {}, { blocks: true, text: false });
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
  if (right < left * 0.2 || right * step < H * 0.06 || Math.max(...[...flush].map(([k, n]) => n + (flush.get(k + 1) || 0))) < right * 0.25) return all;
  return [{ x: 0, y: 0, w: W, h: y0 }, { x: 0, y: y0, w: c, h: y1 - y0 }, { x: c, y: y0, w: W - c, h: y1 - y0 }, { x: 0, y: y1, w: W, h: H - y1 }].filter(a => a.h > 30);
}
function cut(canvas, a) {
  const c = document.createElement('canvas'); c.width = a.w; c.height = a.h;
  c.getContext('2d').drawImage(canvas, -a.x, -a.y);
  return c;
}

// Cuts a row into separate chords by the white space between them, following the tilt of the page.
function chop(ink, row, skew, em) {
  const top = Math.min(...row.map(w => w.top - skew * w.x)) - em * 0.12, height = Math.max(...row.map(w => w.bottom - skew * w.x)) + em * 0.1 - top;
  const from = Math.max(0, Math.round(Math.min(...row.map(w => w.x)) - em)), to = Math.min(ink.width, Math.round(Math.max(...row.map(w => w.x1)) + em)), out = [];
  for (let x = from, cur = null; x < to; x++) {
    let n = 0, hi = 1e9, lo = -1;
    for (let y = Math.round(top + skew * x), e = y + height; y < e; y++) if (ink.at(x, y)) { n++; if (y < hi) hi = y; if (y > lo) lo = y; }
    if (n < 2) continue;
    if (cur && x - cur.x1 < em * 0.25) { cur.x1 = x + 1; cur.top = Math.min(cur.top, hi); cur.bottom = Math.max(cur.bottom, lo + 1); cur.ink += n; }
    else out.push(cur = { x, x1: x + 1, top: hi, bottom: lo + 1, ink: n });
  }
  return out.filter(b => b.bottom - b.top > em * 0.42 && b.ink > em * 1.2);
}

function crop(canvas, b, edge) {
  const c = document.createElement('canvas'), w = b.x1 - b.x + 6, hgt = b.bottom - b.top + 6, g = c.getContext('2d');
  c.width = w + edge * 2; c.height = hgt + edge * 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(canvas, b.x - 3, b.top - 3, w, hgt, edge, edge, w, hgt);
  return c;
}
async function readSpot(canvas, b) {
  const tries = [];
  for (const [mode, edge] of [[7, 24], [10, 12]]) {
    const ws = (await look(crop(canvas, b, edge), mode)).flatMap(l => l.words);
    tries.push({ t: ws.map(w => w.t).join(''), conf: Math.min(...ws.map(w => w.conf), 100) * (ws.length ? 1 : 0) });
  }
  return tries;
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

// Returns { width, height, items } in the same shape a text PDF gives, so both go through the same chart builder.
export async function readPicture(canvas) {
  const ink = inkOf(canvas), lines = [];
  for (const [i, a] of areas(ink).entries()) for (const l of await look(a.whole ? canvas : cut(canvas, a), 4, a.x, a.y)) lines.push({ ...l, area: i });
  const skew = median(lines.map(l => l.slope).filter(s => s != null)) || 0;
  const body = median(lines.map(l => sizeOf(l.words)).filter(Boolean)) || 40, items = [];
  const put = (w, t, size, extra) => items.push({ str: t, x: w.x, y: w.base - skew * w.x, w: w.x1 - w.x, size, cx: w.cx?.length === t.length ? w.cx : null, ...extra });
  const rows = [];
  const judge = async l => {
    if (!mightBeChords(l.words)) return false;
    const spots = chop(ink, l.words, skew, body);
    if (!spots.length) return false;
    for (const b of spots) {
      b.tries = await readSpot(canvas, b);
      // The page pass gets a vote too, when it saw exactly this one mark as one word.
      const over = l.words.filter(w => Math.min(w.x1, b.x1) - Math.max(w.x, b.x) > 3);
      if (over.length === 1 && spots.filter(o => Math.min(over[0].x1, o.x1) - Math.max(over[0].x, o.x) > 3).length === 1) b.tries.push({ t: over[0].t, conf: over[0].conf });
      const best = b.tries.reduce((p, q) => q.conf > p.conf ? q : p); b.t = best.t; b.conf = best.conf;
    }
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
  const extra = [];
  for (const b of overlooked(ink, lines.flatMap(l => l.words), body)) {
    b.tries = await readSpot(canvas, b);
    if (looksLikeChords([{ t: b.tries[0].t, conf: b.tries[0].conf }]) && /[A-G]/.test(b.tries[0].t)) extra.push(b);
  }
  const key = keyFrom(lines.map(l => l.words.map(w => w.t).join(' ')), rows.flatMap(l => l.spots.flatMap(w => readings(w.t)[0]?.[0] || [])));
  for (const l of kept) {
    const size = sizeOf(l.words) || body;
    if (!l.spots) { l.words.forEach((w, i) => put(w, cleanLyric(w.t, i, l.words), size, { area: l.area })); continue; }
    const base = median(l.words.map(w => w.base - skew * w.x));
    for (const b of l.spots) {
      b.base = base + skew * b.x;
      if (/^[|\[\]!lI1:]{1,2}$/.test(b.t) && b.x1 - b.x < body * 0.3) { put(b, '|', body, { area: l.area }); continue; }
      if (/^(\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?n\.?c\.?\)?|[-–—.]+)$/i.test(b.t)) { put(b, b.t, body, { area: l.area }); continue; }
      const c = settle(b.tries, key);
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
