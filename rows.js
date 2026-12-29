// Finds the rows of type on a page from the shapes alone, and pulls apart rows that sit too close together.
// Charts often set chords tight against the lyrics, and a text reader then runs the two into one line of nonsense.

const middle = a => [...a].sort((x, y) => x - y)[a.length >> 1];

// Every separate mark on the page: { x, x1, top, bottom, n }, plus a map saying which mark each dark dot belongs to.
export function marksOf(ink) {
  const { width: W, height: H, lum, cut } = ink, label = new Int32Array(W * H), up = [0];
  const root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (lum[i] >= cut) continue;
    let l = x && label[i - 1];
    if (y) for (const j of [x ? i - W - 1 : -1, i - W, x < W - 1 ? i - W + 1 : -1]) {
      const m = j >= 0 && label[j]; if (!m) continue;
      if (!l) l = m; else { const a = root(l), b = root(m); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); }
    }
    if (!l) { l = up.length; up.push(l); }
    label[i] = l;
  }
  const seen = new Map(), marks = [];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (label[i]) {
    const r = root(label[i]); let m = seen.get(r);
    if (!m) { seen.set(r, m = { x, x1: x + 1, top: y, bottom: y + 1, n: 0, id: marks.length + 1 }); marks.push(m); }
    if (x < m.x) m.x = x; if (x >= m.x1) m.x1 = x + 1; m.bottom = y + 1; m.n++; label[i] = m.id;
  }
  return { marks, label };
}

// How far the page leans, from how sharply the feet of the letters line up.
function leanOf(marks, h) {
  let best = [0, 0];
  for (let s = -0.03; s <= 0.0301; s += 0.001) {
    const t = new Map(); for (const m of marks) { const k = Math.round((m.bottom - s * (m.x + m.x1) / 2) / Math.max(2, h * 0.08)); t.set(k, (t.get(k) || 0) + 1); }
    let v = 0; for (const n of t.values()) v += n * n;
    v *= 1 - Math.abs(s) * 2; if (v > best[0]) best = [v, s];
  }
  return best[1];
}

// Sorts marks into rows. Returns [{ base, cap, marks }], top to bottom, with positions measured along the lean.
function rowsIn(marks, lean, h) {
  for (const m of marks) { const d = lean * (m.x + m.x1) / 2; m.t = m.top - d; m.b = m.bottom - d; }
  let left = marks.filter(m => m.b - m.t > h * 0.7 && m.b - m.t < h * 5 && m.x1 - m.x < h * 12); const rows = [];
  while (left.length) {
    const feet = left.map(m => m.b).sort((a, b) => a - b), reach = h * 0.16; let best = [0, 0];
    for (let i = 0, j = 0; i < feet.length; i++) { while (feet[i] - feet[j] > reach) j++; if (i - j + 1 > best[0]) best = [i - j + 1, middle(feet.slice(j, i + 1))]; }
    const base = best[1], own = left.filter(m => Math.abs(m.b - base) <= reach), tall = own.map(m => m.b - m.t).sort((a, b) => a - b), plain = tall.filter(t => t < h * 1.65), cap = (plain.length ? plain : tall).at(-1);
    rows.push({ base, cap, usual: middle(tall), marks: [] });
    // Tails, raised numbers and slashes belong to this row, so they don't start one of their own.
    left = left.filter(m => { const o = Math.min(m.b, base) - Math.max(m.t, base - cap * 1.1); return !own.includes(m) && (o < (m.b - m.t) * 0.5 || (m.b - m.t > cap * 1.2 && m.b > base + cap * 0.38)); });
  }
  rows.sort((a, b) => a.base - b.base);
  // Small raised letters, as in a chord's sus4, can outnumber the chords and look like a row of their own. They're part of the row they sit in.
  for (let i = rows.length - 2; i >= 0; i--) if (rows[i + 1].base - rows[i].base < rows[i + 1].cap * 0.75 && rows[i].usual < rows[i + 1].cap * 0.85) rows.splice(i, 1);
  for (const m of marks) {
    let to = null, score = -1e9;
    for (const r of rows) {
      const a = r.base - r.cap * 1.05, o = Math.min(m.b, r.base) - Math.max(m.t, a), foot = Math.abs(m.b - r.base) < h * 0.16 ? h : 0, s = o + foot;
      if (s > score) { score = s; to = r; }
    }
    to?.marks.push(m);
  }
  return rows.filter(r => r.marks.length);
}

// A tail that touches the chord under it makes one mark out of two. Cuts such a mark just above the lower row.
function uncouple(rows, marks, label, W, lean, h) {
  for (const [i, r] of rows.entries()) for (const m of i ? [...r.marks] : []) {
    const above = rows[i - 1], line = r.base - r.cap * 1.08;
    if (m.b - m.t < r.cap * 1.35 || m.b - m.t > h * 5 || m.t > above.base || m.b < r.base - r.cap * 0.5) continue;
    const cut = Math.round(line + lean * (m.x + m.x1) / 2), top = { x: 1e9, x1: 0, top: 1e9, bottom: 0, n: 0, id: marks.length + 1 }, low = { ...top, id: m.id };
    for (let y = m.top; y < m.bottom; y++) for (let x = m.x; x < m.x1; x++) if (label[y * W + x] === m.id) {
      const k = y < cut ? top : low; k.n++; label[y * W + x] = k.id;
      if (x < k.x) k.x = x; if (x >= k.x1) k.x1 = x + 1; if (y < k.top) k.top = y; if (y >= k.bottom) k.bottom = y + 1;
    }
    if (!top.n || !low.n) { if (top.n) { for (let y = m.top; y < m.bottom; y++) for (let x = m.x; x < m.x1; x++) if (label[y * W + x] === top.id) label[y * W + x] = m.id; } continue; }
    Object.assign(m, low); marks.push(top); above.marks.push(top);
    for (const k of [m, top]) { const d = lean * (k.x + k.x1) / 2; k.t = k.top - d; k.b = k.bottom - d; }
  }
  return rows;
}

// Returns { canvas, rows, lean }: the same page with at least a little air above every row.
export function loosen(canvas, ink, places) {
  const { marks, label } = marksOf(ink), sized = marks.filter(m => m.bottom - m.top > ink.height * 0.004 && m.bottom - m.top < ink.height * 0.03).map(m => m.bottom - m.top);
  if (sized.length < 8 || marks.length > 30000) return { canvas, rows: [], lean: 0 };
  const h = middle(sized), lean = leanOf(marks.filter(m => m.bottom - m.top > h * 0.7 && m.bottom - m.top < h * 2.5), h), want = Math.round(h * 0.75), out = [], shift = [];
  const moved = new Map(); let start = 0, deepest = 0, tight = 0;
  for (const [i, a] of places.entries()) {
    const inside = marks.filter(m => { const x = (m.x + m.x1) / 2, y = (m.top + m.bottom) / 2; return a.whole || (x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h); });
    // Columns side by side both start from the same place; whatever is under them starts below the longer one.
    if (!i || a.y !== places[i - 1].y) start = deepest;
    let down = start, last = null; moved.set(i, start);
    for (const r of uncouple(rowsIn(inside, lean, h), marks, label, ink.width, lean, h)) {
      const real = r.marks.filter(m => m.bottom - m.top < h * 5), top = Math.min(...real.map(m => m.t)), bottom = Math.max(...real.map(m => m.b));
      if (last != null && real.length) { const gap = top - last; if (gap < want) { down += Math.min(Math.round(want - gap), h * 2 | 0); tight++; } }
      if (real.length) last = bottom;
      for (const m of r.marks) shift[m.id] = down;
      const xs = real.map(m => m.x), x0 = Math.min(...xs), x1 = Math.max(...real.map(m => m.x1));
      if (real.length) out.push({ area: i, x: x0, x1, top: top + down, bottom: bottom + down, base: r.base + down, cap: r.cap, marks: real.map(m => ({ x: m.x, x1: m.x1, top: m.top + down, bottom: m.bottom + down })) });
    }
    deepest = Math.max(deepest, down);
  }
  if (!tight) return { canvas, rows: out, lean };
  const W = ink.width, H = ink.height + deepest, page = new Uint8Array(W * H).fill(255), src = ink.lum;
  for (const m of marks) for (let y = Math.max(0, m.top - 2); y < Math.min(ink.height, m.bottom + 2); y++) for (let x = Math.max(0, m.x - 2); x < Math.min(W, m.x1 + 2); x++) {
    const i = y * W + x; if (label[i] && label[i] !== m.id) continue;
    const j = i + shift[m.id] * W; if (src[i] < page[j]) page[j] = src[i];
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }), d = g.createImageData(W, H), px = new Uint32Array(d.data.buffer);
  for (let i = 0; i < page.length; i++) px[i] = 0xff000000 | page[i] * 0x10101;
  g.putImageData(d, 0, 0);
  return { canvas: c, rows: out, lean, places: places.map((a, i) => ({ ...a, whole: a.whole, y: a.y + moved.get(i), h: (a.whole ? H : a.h + Math.max(0, ...out.filter(r => r.area === i).map(() => deepest - moved.get(i)))) })).map(a => ({ ...a, h: Math.min(a.h, H - a.y) })) };
}
