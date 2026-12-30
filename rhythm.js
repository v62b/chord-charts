// Rhythms: a bar or two to lock in with, drawn as boxes to count or as notes to read.
// A pattern has one letter for each sixteenth: x starts a note, m starts a muted one, - holds it, and . is silence.
import { h } from './ui.js';

// { bar: sixteenths in a bar, groups: how they fall into beats, count: what to say on each }
export function meter(sig) {
  const [, a, b] = /^(\d+)\/(\d+)$/.exec((sig || '').trim()) || [0, 4, 4], n = Number(a), eighths = b == 8, bar = b == 2 ? n * 8 : eighths ? n * 2 : n * 4;
  if (![2, 4, 8].includes(Number(b)) || bar < 4 || bar > 32) return meter('4/4');
  const groups = [];
  if (eighths) for (let left = bar; left > 0;) { const g = n % 3 === 0 || left === 6 ? 6 : Math.min(4, left); groups.push(g); left -= g; }
  else for (let i = 0; i < bar; i += 4) groups.push(4);
  return { bar, groups, eighths, count: i => eighths ? (i % 2 ? '&' : String(i / 2 + 1)) : i % 4 ? 'e&a'[i % 4 - 1] : String(i / 4 + 1) };
}
// Makes a saved pattern safe to draw: whole bars only, and nothing held that never started.
export function tidy(p, sig) {
  const { bar } = meter(sig), bars = Math.max(1, Math.min(2, Math.ceil(p.length / bar))); let on = false;
  return [...p.padEnd(bars * bar, '.').slice(0, bars * bar)].map(c => { if (c === 'x' || c === 'm') on = true; else if (c !== '-' || !on) { on = false; return '.'; } return c; }).join('');
}
const starts = c => c === 'x' || c === 'm';
const lengthAt = (p, i) => { let n = 1; while (p[i + n] === '-') n++; return n; };
// Tapping a box puts a note there. It stops short of the next note rather than covering it, and cuts off one that was still ringing.
// Tapping the start of the same note takes it away.
export function tapStep(p, i, len, kind) {
  const c = [...p], old = starts(c[i]) ? lengthAt(p, i) : 0; let room = 1;
  if (!old && c[i] === '-') for (let j = i; c[j] === '-'; j++) c[j] = '.';
  if (old) for (let j = i; j < i + old; j++) c[j] = '.';
  while (room < len && i + room < c.length && !starts(c[i + room])) room++;
  if (old === room && p[i] === kind) return c.join('');
  for (let j = i; j < i + room; j++) c[j] = j === i ? kind : '-';
  return c.join('');
}
export const fillWith = (size, len, kind) => Array.from({ length: size }, (_, i) => i % len ? '-' : kind).join('');
// "1, 3 e": what a screen reader says, and the name of a rhythm that wasn't given one.
export function sayRhythm(p, sig) {
  const m = meter(sig); let at = -1, out = '';
  [...p].forEach((c, i) => {
    if (!starts(c)) return;
    let b = 0, beat = 0; const k = i % m.bar; while (beat + m.groups[b] <= k) beat += m.groups[b++];
    const own = Math.floor(i / m.bar) * 99 + b, lead = own !== at ? (at < 0 ? '' : ', ') + (k !== beat && !m.eighths ? `(${m.count(beat)}) ` : '') : ' ';
    out += lead + m.count(k); at = own;
  });
  return out || 'rest';
}

function boxes(p, m) {
  return Array.from({ length: p.length / m.bar }, (_, b) => {
    let i = b * m.bar;
    return h('div', { class: 'rbar' }, m.groups.map(size => h('div', { class: 'rbeat' }, Array.from({ length: size }, (_, j) => {
      const c = p[i], k = i++ - b * m.bar;
      return h('div', { class: 'rc' + (starts(c) ? ' on' : '') + (c === 'm' ? ' mu' : c === '-' ? ' ho' : '') + (starts(c) && p[i] === '-' ? ' long' : '') }, h('i'), h('b', null, starts(c) || !j ? m.count(k) : ''));
    }))));
  });
}

/* ---------- Notes ---------- */

// Shapes from Bravura, the music font by Steinberg (SIL Open Font License, see fonts/bravura-LICENSE.txt). One unit is a staff space.
const GLYPHS = {
  whole: 'M0.86 -0.5C0.33 -0.5 0 -0.28 0 -0.01C0 0.26 0.23 0.5 0.82 0.5C1.48 0.5 1.69 0.27 1.69 -0.01C1.69 -0.29 1.24 -0.5 0.86 -0.5ZM0.44 -0.25C0.49 -0.39 0.64 -0.41 0.76 -0.41C1.04 -0.41 1.26 -0.12 1.26 0.12C1.26 0.25 1.2 0.36 1.07 0.39C1.03 0.4 0.99 0.41 0.95 0.41C0.8 0.41 0.66 0.31 0.57 0.2C0.49 0.11 0.43 -0.03 0.43 -0.16C0.43 -0.19 0.44 -0.22 0.44 -0.25Z',
  half: 'M0.39 0.5C1.05 0.5 1.18 -0.04 1.18 -0.17C1.18 -0.37 1.02 -0.5 0.78 -0.5C0.19 -0.5 0 -0.04 0 0.17C0 0.38 0.17 0.5 0.39 0.5ZM0.3 0.35C0.22 0.35 0.17 0.3 0.14 0.26C0.13 0.23 0.12 0.2 0.12 0.18C0.12 -0.02 0.7 -0.34 0.88 -0.34C0.96 -0.34 1 -0.3 1.03 -0.25C1.04 -0.23 1.06 -0.2 1.06 -0.18C1.06 0 0.49 0.35 0.3 0.35Z',
  head: 'M0.39 0.5C0.74 0.5 1.18 0.17 1.18 -0.17C1.18 -0.37 1.02 -0.5 0.79 -0.5C0.35 -0.5 0 -0.18 0 0.17C0 0.38 0.17 0.5 0.39 0.5Z',
  x: 'M1.14 0.4 0.66 0 1.14 -0.4C1.15 -0.41 1.16 -0.43 1.16 -0.44C1.16 -0.48 1.13 -0.5 1.11 -0.5C1.1 -0.5 1.09 -0.5 1.08 -0.49L0.58 -0.07L0.08 -0.49C0.07 -0.5 0.06 -0.5 0.05 -0.5C0.02 -0.5 0 -0.47 0 -0.45C0 -0.43 0.01 -0.41 0.02 -0.4L0.5 0L0.02 0.4C0 0.41 0 0.42 0 0.44C0 0.47 0.02 0.5 0.05 0.5C0.06 0.5 0.07 0.5 0.08 0.49L0.58 0.07L1.08 0.49C1.09 0.5 1.1 0.5 1.11 0.5C1.14 0.5 1.16 0.47 1.16 0.44C1.16 0.42 1.15 0.41 1.14 0.4Z',
  flag8: 'M0.95 3.16C0.95 3.16 1.06 2.78 1.06 2.47C1.06 1.97 0.85 1.5 0.6 1.1C0.39 0.78 0.22 0.44 0.16 0.05C0.15 -0.01 0.12 -0.04 0.08 -0.04C0.03 -0.04 0 -0.02 0 0.02V0.98C0.26 1.03 0.64 1.57 0.79 1.91C0.85 2.05 0.88 2.28 0.88 2.51C0.88 2.69 0.86 2.88 0.79 3.06C0.78 3.08 0.78 3.1 0.78 3.12C0.78 3.18 0.82 3.22 0.84 3.24C0.86 3.25 0.93 3.23 0.95 3.16Z',
  flag16: 'M1.09 3.18C1.1 3.16 1.12 2.94 1.12 2.74V2.66C1.12 2.49 1.07 2.32 1 2.18C1 2.16 1 2.16 1 2.14C1 2.13 1 2.12 1 2.11C1.01 2.09 1.1 1.85 1.1 1.6C1.1 1.55 1.1 1.51 1.09 1.46C1.05 1.19 0.94 1.08 0.66 0.76C0.44 0.53 0.22 0.47 0.15 0.04C0.14 0 0.09 -0.01 0.07 -0.01C0.04 -0.01 0 0 0 0.03V1.58H0.02C0.27 1.59 0.55 1.6 0.83 2.16C0.92 2.35 0.96 2.55 0.96 2.76C0.96 2.87 0.94 2.99 0.92 3.11C0.92 3.13 0.92 3.14 0.92 3.15C0.92 3.2 0.95 3.25 1.01 3.25C1.04 3.25 1.06 3.24 1.09 3.18ZM0.84 1.84C0.77 1.74 0.7 1.66 0.62 1.56C0.43 1.34 0.25 1.25 0.16 0.92C0.16 0.92 0.16 0.91 0.16 0.91C0.16 0.89 0.18 0.87 0.22 0.87H0.25C0.49 0.87 0.71 1.09 0.84 1.29C0.91 1.39 0.95 1.52 0.95 1.64C0.95 1.67 0.95 1.7 0.94 1.72C0.94 1.76 0.94 1.8 0.92 1.83C0.91 1.84 0.88 1.85 0.86 1.85C0.85 1.85 0.84 1.85 0.84 1.84Z',
  r16: 'M-0.4 -0.08C-0.44 -0.08 -0.47 -0.05 -0.47 -0.01C-0.47 0.03 -0.44 0.06 -0.4 0.06H0V0.44C0 0.49 0.04 0.54 0.1 0.54H1.02C1.08 0.54 1.13 0.49 1.13 0.44V0.07C1.13 0.06 1.13 0.06 1.52 0.06C1.56 0.06 1.6 0.03 1.6 -0.01C1.6 -0.05 1.56 -0.08 1.52 -0.08Z',
  r8: 'M1.52 0.05C1.56 0.05 1.6 0.02 1.6 -0.02C1.6 -0.06 1.56 -0.09 1.52 -0.09C1.13 -0.09 1.13 -0.09 1.13 -0.1V-0.46C1.13 -0.52 1.08 -0.57 1.02 -0.57H0.1C0.04 -0.57 0 -0.52 0 -0.46V-0.09H-0.4C-0.44 -0.09 -0.47 -0.06 -0.47 -0.02C-0.47 0.02 -0.44 0.05 -0.4 0.05Z',
  r4: 'M0.31 0.15C0.38 0.23 0.43 0.31 0.48 0.39C0.49 0.41 0.51 0.44 0.51 0.45C0.51 0.45 0.51 0.46 0.5 0.46C0.5 0.48 0.48 0.48 0.46 0.48C0.44 0.48 0.41 0.48 0.4 0.47C0.39 0.47 0.38 0.47 0.38 0.47L0.35 0.46C0.14 0.46 0 0.65 0 0.84C0 1.04 0.18 1.24 0.47 1.46C0.5 1.49 0.54 1.5 0.57 1.5C0.6 1.5 0.63 1.49 0.63 1.48C0.64 1.46 0.64 1.46 0.64 1.45C0.64 1.41 0.61 1.38 0.58 1.35C0.52 1.35 0.48 1.24 0.47 1.21C0.46 1.18 0.46 1.14 0.46 1.1C0.46 0.94 0.54 0.81 0.71 0.81C0.82 0.81 0.96 0.86 1.02 0.88L1.03 0.88C1.04 0.89 1.05 0.89 1.06 0.89C1.07 0.89 1.08 0.88 1.08 0.87C1.08 0.82 0.98 0.69 0.93 0.64C0.78 0.46 0.66 0.31 0.66 0.09C0.66 0.08 0.66 0.08 0.66 0.08L0.66 0.05C0.66 0.04 0.66 0.04 0.66 0.04C0.68 -0.2 0.82 -0.39 0.92 -0.55C0.94 -0.57 0.94 -0.59 0.94 -0.61C0.94 -0.65 0.92 -0.69 0.92 -0.69C0.92 -0.69 0.33 -1.39 0.26 -1.46C0.24 -1.48 0.22 -1.49 0.19 -1.49C0.15 -1.49 0.11 -1.46 0.11 -1.41C0.11 -1.39 0.12 -1.37 0.13 -1.34C0.14 -1.3 0.37 -1.1 0.37 -0.81C0.37 -0.66 0.31 -0.49 0.13 -0.3C0.09 -0.26 0.08 -0.22 0.08 -0.18C0.08 -0.13 0.12 -0.09 0.12 -0.09Z',
  r2: 'M0.54 -0.43C0.54 -0.58 0.42 -0.7 0.27 -0.7C0.12 -0.7 0 -0.58 0 -0.43C0 -0.34 0.05 -0.27 0.11 -0.22C0.17 -0.18 0.25 -0.16 0.32 -0.16C0.38 -0.16 0.44 -0.17 0.48 -0.18C0.54 -0.2 0.57 -0.22 0.62 -0.24C0.63 -0.25 0.64 -0.25 0.64 -0.25C0.66 -0.25 0.66 -0.23 0.66 -0.21C0.66 -0.2 0.66 -0.18 0.66 -0.17C0.65 -0.11 0.36 0.69 0.29 0.95C0.29 1 0.38 1 0.4 1C0.45 1 0.5 1 0.54 0.96C0.56 0.96 0.95 -0.45 0.95 -0.45C0.96 -0.52 0.98 -0.58 0.99 -0.6C0.99 -0.64 0.95 -0.66 0.94 -0.67C0.93 -0.67 0.92 -0.67 0.9 -0.65C0.87 -0.63 0.67 -0.39 0.54 -0.39Z',
  r1: 'M0.83 -0.44C0.83 -0.6 0.71 -0.72 0.56 -0.72C0.41 -0.72 0.29 -0.6 0.29 -0.44C0.29 -0.28 0.46 -0.17 0.61 -0.17C0.72 -0.17 0.83 -0.21 0.92 -0.26C0.93 -0.26 0.94 -0.27 0.95 -0.27C0.96 -0.27 0.97 -0.26 0.97 -0.24C0.97 -0.18 0.76 0.42 0.74 0.48C0.7 0.56 0.6 0.6 0.54 0.6C0.54 0.59 0.54 0.58 0.54 0.56C0.54 0.41 0.42 0.29 0.27 0.29C0.12 0.29 0 0.41 0 0.56C0 0.73 0.17 0.84 0.32 0.84C0.42 0.84 0.53 0.8 0.62 0.75C0.63 0.75 0.64 0.76 0.64 0.78L0.63 0.78C0.63 0.78 0.63 0.78 0.63 0.78L0.25 1.92C0.25 1.92 0.25 1.92 0.25 1.92L0.25 1.92C0.25 1.96 0.28 2 0.37 2C0.49 2 0.51 1.95 0.52 1.91L0.99 0.38C1.09 0.04 1.17 -0.22 1.17 -0.22C1.17 -0.22 1.27 -0.58 1.28 -0.63C1.28 -0.64 1.28 -0.64 1.28 -0.64C1.28 -0.67 1.25 -0.68 1.24 -0.69C1.22 -0.69 1.21 -0.68 1.2 -0.67C1.17 -0.65 0.97 -0.41 0.83 -0.4Z',
};
const NS = 'http://www.w3.org/2000/svg', STEM = 3.3, WIDE = { 1: 1.85, 2: 2.3, 3: 3.1, 4: 3, 6: 3.8, 8: 4, 12: 5, 16: 5.5, 24: 6 };
const make = (tag, at) => { const el = document.createElementNS(NS, tag); for (const k in at) el.setAttribute(k, at[k]); return el; };

// Cuts one bar into written notes and rests, so that every beat can be seen.
export function written(p, m) {
  const out = [], edges = []; let e = 0; for (const g of m.groups) { edges.push([e, g]); e += g; }
  const cut = (at, left, kind) => {
    const [from, size] = edges.find(([f, g]) => at < f + g), off = at - from, rest = kind === '.', full = at === 0 && left === m.bar;
    if (rest && full) return m.bar;
    if (!off && left > size && !rest) {               // notes over several beats
      if (size === 6) { for (const n of [24, 12]) if (left >= n && at % n === 0) return n; }
      else if (!m.eighths) for (const n of [16, 12, 8]) if (left >= n) return n;
    }
    if (rest && !off && !m.eighths && left >= 8 && at % 8 === 0) return 8;
    if (!rest && !m.eighths && !off && left === 6) return 6;
    if (!rest && !m.eighths && at % 8 === 2 && left >= 4) return 4;       // an eighth, a quarter, an eighth
    const here = Math.min(left, size - off);
    if (rest) return !off && here === size ? size : here >= 4 && !off ? 4 : here >= 2 && off % 2 === 0 ? 2 : 1;
    return [6, 4, 3, 2, 1].find(n => n <= here && (n < 4 || off % 2 === 0) && (n !== 6 || !off));
  };
  for (let i = 0; i < p.length;) {
    const kind = p[i]; let len = 1;
    while (i + len < p.length && p[i + len] === (kind === '.' ? '.' : '-')) len++;
    for (let at = i, left = len; left;) { const n = cut(at, left, kind); out.push({ at, n, kind: kind === '-' ? 'x' : kind, tie: kind !== '.' && left > n, full: kind === '.' && n === m.bar, beat: edges.findIndex(([f, g]) => at < f + g) }); at += n; left -= n; }
    i += len;
  }
  return out;
}
const value = n => n >= 16 ? 'whole' : n >= 8 ? 'half' : 'head', dotted = n => [3, 6, 12, 24].includes(n);
function score(list, x = 0) {
  const g = make('g', {}), put = (name, x, y) => g.append(make('path', { d: GLYPHS[name], transform: `translate(${x} ${y})` })), bar = (x1, x2, y) => g.append(make('path', { d: `M${x1} ${y}H${x2}v.5H${x1}z` }));
  const short = o => o && o.kind !== '.' && o.n < 4, joins = (a, b) => short(a) && short(b) && a.beat === b.beat;
  list.forEach((o, i) => { o.x = x; x += o.full ? 5 : WIDE[o.n] + (short(o) && !joins(o, list[i + 1]) && !joins(o, list[i - 1]) ? .7 : 0); });   // room for a flag
  list.forEach((o, i) => {
    if (o.kind === '.') {
      const name = o.full || o.n >= 16 ? 'r16' : o.n >= 8 ? 'r8' : o.n >= 4 ? 'r4' : o.n >= 2 ? 'r2' : 'r1';
      put(name, o.x + (o.full ? 1.6 : 0), o.full ? -2 : -1.5);
      if (!o.full && dotted(o.n)) g.append(make('circle', { cx: o.x + 1.65, cy: -2, r: .23 }));
      return;
    }
    put(o.kind === 'm' && o.n < 8 ? 'x' : value(o.n), o.x, 0);
    if (o.kind === 'm' && o.n >= 8) put('x', o.x, 0);
    if (dotted(o.n)) g.append(make('circle', { cx: o.x + 1.7, cy: -.35, r: .23 }));
    if (o.n < 16) g.append(make('path', { d: `M${o.x + 1.05} ${-STEM}h.13V${o.kind === 'm' ? -.4 : -.15}h-.13z` }));
    const next = list[i + 1] || o.over;
    if (o.tie && next) g.append(make('path', { d: `M${o.x + .7} .75Q${(o.x + next.x) / 2 + .6} 1.6 ${next.x + .5} .75Q${(o.x + next.x) / 2 + .6} 1.3 ${o.x + .7} .75z` }));
  });
  // Notes shorter than a beat are joined within it, unless a rest comes between.
  for (let i = 0; i < list.length; i++) {
    const run = [], can = o => o && o.kind !== '.' && o.n < 4;
    while (can(list[i]) && (!run.length || list[i].beat === run[0].beat)) run.push(list[i++]);
    if (!run.length) continue;
    i--;
    if (run.length === 1) { put(run[0].n === 1 ? 'flag16' : 'flag8', run[0].x + 1.05, -STEM); continue; }
    const s = o => o.x + 1.05; bar(s(run[0]), s(run.at(-1)) + .13, -STEM);
    run.forEach((o, j) => {
      if (o.n !== 1) return;
      const y = -STEM + .75, after = run[j + 1];
      if (after?.n === 1) bar(s(o), s(after) + .13, y);
      else if (run[j - 1]?.n !== 1) j ? bar(s(o) - .85, s(o) + .13, y) : bar(s(o), s(o) + .98, y);
    });
  }
  return { g, end: x };
}
function framed(g, width) { const top = STEM + .1, tall = top + 1.1, el = make('svg', { viewBox: `-.5 ${-top} ${width} ${tall}`, class: 'score', 'aria-hidden': 'true', style: `width:${width / tall * 1}em;height:1em` }); el.append(g); return el; }
function notes(p, m) {
  return Array.from({ length: p.length / m.bar }, (_, b) => {
    const part = p.slice(b * m.bar, (b + 1) * m.bar), carried = part[0] === '-', list = written(part, m), { g, end } = score(list, carried ? 1.2 : 0), last = list.at(-1);
    // A note held over the bar line is tied out of one bar and into the next.
    if (carried) g.append(make('path', { d: 'M.1 .75Q1 1.5 1.7 .75Q1 1.2 .1 .75z' }));
    if (last.kind !== '.' && p[(b + 1) * m.bar] === '-') g.append(make('path', { d: `M${last.x + .7} .75Q${(last.x + end) / 2 + .4} 1.6 ${end} .75Q${(last.x + end) / 2 + .4} 1.3 ${last.x + .7} .75z` }));
    return h('div', { class: 'rbar' }, framed(g, end + .5));
  });
}
// many: 8ths and 16ths as a joined group, the way a run of them is written. A whole note has no stem, so it's drawn larger to match the rest.
export function noteIcon(n, many) {
  const count = many && n < 4 ? 4 / n : 1, { g } = score(Array.from({ length: count }, () => ({ n, kind: 'x', beat: 0 })));
  if (n < 16) return framed(g, count > 1 ? WIDE[n] * (count - 1) + 2.2 : n < 4 ? 2.9 : 2.2);
  const el = make('svg', { viewBox: '-.1 -.85 1.9 1.7', class: 'score', 'aria-hidden': 'true', style: `width:${1.9 / 1.7}em;height:1em` }); el.append(g); return el;
}

// The same note over and over, which is what most sections want. It only needs its name.
export const STEADY = [[16, 'Whole', 'Whole'], [8, 'Half', 'Half'], [4, 'Quarters', 'Quarters'], [2, '8ths', '8ths'], [1, '16ths', '16ths']];
export const steadyFor = (n, sig) => { const { bar } = meter(sig); return fillWith(bar, n === 16 ? bar : n, 'x'); };
const steadyOf = q => STEADY.find(([n]) => { const one = steadyFor(n, q.sig); return q.p === one || q.p === one + one; });

export function rhythmEl(q, as, tag = 'div') {
  const p = tidy(q.p, q.sig), m = meter(q.sig), same = as !== 'full' && steadyOf({ p, sig: q.sig });
  if (same) return h(tag, { class: 'rh steady', role: 'img', 'aria-label': 'Rhythm: ' + same[1] }, noteIcon(same[0], true), h('span', null, same[1]));
  if (as === 'full') as = 'notes';
  return h(tag, { class: 'rh ' + (as === 'notes' ? 'asnotes' : 'asboxes'), role: 'img', 'aria-label': 'Rhythm: ' + sayRhythm(p, q.sig) }, as === 'notes' ? notes(p, m) : boxes(p, m));
}
