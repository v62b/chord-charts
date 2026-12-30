// Finds the chords that change when something comes around again: Chorus 2 with a different ending than Chorus 1,
// or the last line of a verse that starts like the others and then goes somewhere else.
import { parseChord } from './music.js';

// "CHORUS 2B (softly)" and "Chorus" are the same section coming around.
const family = text => text.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(?:repeat|x\s*\d+|\d+\s*x)\b/g, ' ').replace(/[\d]+\s*[a-z]?\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
const plain = sym => { const c = parseChord(sym); return c ? (c.root + c.qual + (c.bass && c.bass !== c.root ? '/' + c.bass : '')).replace(/\bmin\b/, 'm') : sym; };
// The chords on a line, each with its place among everything drawn as a chord there.
const chordsOn = l => (l.type === 'lyric' ? l.chords.map((c, i) => ({ sym: c.sym, i, skip: c.mark })) : l.type === 'chords' ? l.items.filter(x => x.c).map((x, i) => ({ sym: x.c, i })) : []).filter(c => !c.skip && parseChord(c.sym)).map(c => ({ i: c.i, sym: plain(c.sym) }));

// Lines the second progression up with the first at the least cost, and returns the chords in b that don't line up.
// The first may come around again for free, so singing a chorus twice through isn't a change, and neither is striking the same chord again.
function changed(a, b) {
  const n = a.length, cost = [], from = [];
  const settle = j => { for (let pass = 0; pass < 2; pass++) { if (cost[j][n] < cost[j][0]) { cost[j][0] = cost[j][n]; from[j][0] = ['skip', n]; } for (let i = 0; i < n; i++) if (cost[j][i] + 1 < cost[j][i + 1]) { cost[j][i + 1] = cost[j][i] + 1; from[j][i + 1] = ['skip', i]; } } };
  cost[0] = Array(n + 1).fill(Infinity); cost[0][0] = 0; from[0] = []; settle(0);
  for (let j = 0; j < b.length; j++) {
    cost[j + 1] = Array(n + 1).fill(Infinity); from[j + 1] = [];
    const again = b[j].sym === b[j - 1]?.sym;
    for (let i = 0; i <= n; i++) {
      const put = (to, c, how) => { if (cost[j][i] + c < cost[j + 1][to]) { cost[j + 1][to] = cost[j][i] + c; from[j + 1][to] = [how, i]; } };
      if (i < n && a[i].sym === b[j].sym) put(i + 1, 0, 'same');
      if (i < n && a[i].sym !== b[j].sym) put(i + 1, 1.1, 'new');
      put(i, again ? 0.2 : 1.1, again ? 'same' : 'new');
    }
    settle(j + 1);
  }
  let i = cost[b.length].reduce((m, c, k, all) => c <= all[m] ? k : m, 0); const out = [];
  for (let j = b.length; j > 0;) { const [how, k] = from[j][i]; if (how !== 'skip') { if (how === 'new') out.unshift(b[j - 1]); j--; } i = k; }
  return out;
}

export function alternates(lines) {
  const chords = new Map(), tags = new Map(), sections = [];
  const flag = (at, i) => { if (!chords.has(at)) chords.set(at, new Set()); chords.get(at).add(i); };
  lines.forEach((l, at) => {
    if (l.type === 'section') sections.push({ at, name: l.text, family: family(l.text), rows: [] });
    else { const row = chordsOn(l); if (row.length) { if (!sections.length) sections.push({ at: -1, name: '', family: '', rows: [] }); sections.at(-1).rows.push(row.map(c => ({ ...c, at }))); } }
  });
  const first = new Map();
  for (const s of sections) {
    const all = s.rows.flat();
    if (!s.family || !all.length) continue;
    const before = first.get(s.family) || [];
    first.set(s.family, [...before, s]);
    if (!before.length) continue;
    const tries = before.map(was => ({ was, diff: changed(was.rows.flat(), all) })), mostly = t => t.diff.length > all.length * 0.5;
    // Mostly different means it's another progression. Marking every chord would say nothing, so the heading says it, or names the later one it matches.
    let use = tries[0];
    if (mostly(use)) { use = tries.reduce((a, t) => t.diff.length < a.diff.length ? t : a); tags.set(s.at, mostly(use) ? 'different chords' : `chords like ${use.was.name}`); }
    if (!mostly(use)) for (const c of use.diff) flag(c.at, c.i);
  }
  // Within a section: a line that sets out like an earlier one and then turns off.
  const turned = new Set();
  for (const s of sections) s.rows.forEach((row, n) => {
    if (row.length < 3) return;
    const say = r => r.map(c => c.sym).join(' '), earlier = s.rows.slice(0, n);
    const twin = earlier.find(r => say(r) === say(row));
    if (twin) { twin.forEach((c, k) => { if (turned.has(c)) { turned.add(row[k]); flag(row[k].at, row[k].i); } }); return; }
    let best = null;
    for (const r of earlier) {
      if (r.length < 3) continue;
      let same = 0; while (same < r.length && r[same].sym === row[same]?.sym) same++;
      if (same >= 2 && same < row.length && same < r.length && (!best || same > best.same)) best = { r, same };
    }
    if (best) { const diff = changed(best.r, row); if (diff.length <= row.length * 0.5) for (const c of diff) { turned.add(c); flag(c.at, c.i); } }
  });
  return { chords, tags };
}
