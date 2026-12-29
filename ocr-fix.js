// Cleans up what the reader saw. Pure functions, no DOM.
import { parseChord, parseKey, guessKey, numberBar } from './music.js';

// Slips the reader makes on chords: "/" as I, "#" as 4 or H, "b" as 6 or h, and so on. Cost says how big a stretch each is.
const SWAPS = [
  [/^([A-G])[a-g](?=$|\/|[Il1|](?=[A-G]))/, (m, a) => m[1] === a.toLowerCase() ? a : m, 0.2],
  [/^[£€]/, m => m === '£' ? 'E' : 'C', 1], [/^8/, 'B', 1], [/^6/, 'G', 1], [/^[0OQ]/, 'D', 2], [/^[oO0]$/, 'C', 1.5], [/^c/, 'C', 1], [/^f/, 'F', 1], [/^e/, 'E', 1.5],
  [/\/[Il1i|!]+(?=[A-Gc])/, '/', 0.5], [/(?<=.)[Il1i|!\\]\/?(?=[A-Gc][#b]?$)/, '/', 0.5], [/(?<=\/)[ce]$/, m => m.toUpperCase(), 1], [/(?<=[A-G][#b]?m?7?)[Il1i|]e$/, '/E', 1], [/(?<=^[A-G][#b]?)(?=[A-G][#b]?$)/, '/', 1.6], [/(?<=.)7(?=[A-G][#b]?$)/, '/', 1.5],
  [/(?<=^[A-G]|\/[A-G])(?:[H¥¢%]|tt|ft|ff|\+t|ti|4#|#4)/, '#', 1], [/(?<=^[FCGDA]|\/[FCGDA])4/, '#', 1.5],
  [/(?<=^[BEADG]|\/[BEADG])(?:[hþ]|[6D°o]|[lI]o)(?!im)/, 'b', 1], [/(?:5us|su5|sys|sts|svs)/, 'sus', 0.5], [/(?:[éè®]6?|(\d)\1)$/, (m, d) => d || '6', 0.5], [/susd/, 'sus4', 0.5], [/(?<=[A-G][#b]?)(?:rn|nn|M(?!aj|\d))/, 'm', 0.5],
  [/[.,;:'"`’‘_~-]+$/, '', 0.3], [/^[.,;:'"`’‘_~|-]+/, '', 0.3], [/(?<=[A-Gmb#])[?’”'"]$/, '7', 0.4], [/(?<=[A-Gmb#])[zZ]$/, '7', 1],
];
export function readings(t) {
  const best = new Map([[t, 0]]), todo = [t];
  while (todo.length && best.size < 80) {
    const s = todo.shift();
    for (const [re, to, cost] of SWAPS) {
      const n = s.replace(re, to), c = best.get(s) + cost;
      if (n !== s && n && c <= 3 && !(best.get(n) <= c)) { best.set(n, c); todo.push(n); }
    }
  }
  return [...best].filter(([s]) => parseChord(s)).sort((a, b) => a[1] - b[1]);
}

const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] }, MINORS = { major: [2, 4, 9], minor: [0, 5, 7] };
const pc = n => parseKey(n).pc;
// 0 for a chord that belongs to the key, more for one that doesn't.
export function strangeness(sym, keyName) {
  const c = parseChord(sym), key = parseKey(keyName);
  if (!c || !key) return 0;
  const mode = key.minor ? 'minor' : 'major', deg = n => (pc(n) - key.pc + 12) % 12, inKey = n => SCALE[mode].includes(deg(n));
  let s = 0;
  if (c.root && !inKey(c.root)) s += deg(c.root) === 10 ? 0.5 : 1;
  else if (c.root && MINORS[mode].includes(deg(c.root)) !== /^m(?!aj)/.test(c.qual) && !/^(7|sus|5|2|dim|°)/.test(c.qual)) s += 0.5;
  if (c.bass && !inKey(c.bass)) s += 0.7;
  if (/^(6|4|11|13)$/.test(c.qual)) s += 0.4;
  if (/^m?b\d|77|66/.test(c.qual)) s += 1.5;
  return s;
}

// "CC/E" is two chords printed close together. Returns the pieces, or null.
export function apart(t) {
  if (readings(t).some(r => r[1] <= 1)) return null;
  const cuts = [...t.matchAll(/(?<=.)(?<!\/)[A-G]/g)].map(m => m.index);
  for (const i of cuts) { const a = t.slice(0, i), b = t.slice(i); if (readings(a)[0]?.[1] <= 0.5 && readings(b)[0]?.[1] <= 0.5) return [a, b]; }
  return null;
}

// tries: several looks at the same spot, as [{ t, conf }]. Agreement between looks is what earns trust.
export function settle(tries, key) {
  const seen = new Map();
  tries.forEach((r, i) => {
    for (const [s, cost] of readings(r.t)) {
      const e = seen.get(s) || { s, cost: 9, votes: 0, by: new Set() };
      if (!e.by.has(i)) { e.by.add(i); e.votes += Math.max(0, 1 - cost * 0.35); }
      e.cost = Math.min(e.cost, cost); seen.set(s, e);
    }
  });
  if (!seen.size) return null;
  const rank = e => e.cost + strangeness(e.s, key) * 1.1 - e.votes * 1.2;
  const [top, next] = [...seen.values()].sort((x, y) => rank(x) - rank(y));
  const sure = top.by.size === tries.length && tries.length > 1 && top.cost <= 0.5 && Math.max(...tries.map(t => t.conf)) > 55 && (!next || rank(next) - rank(top) > 0.5);
  return { sym: top.s, unsure: !sure || strangeness(top.s, key) >= 1, cost: top.cost };
}

// Chords worth comparing a hard-to-read mark against.
export function commonChords(keyName) {
  const bar = numberBar(keyName).map(b => b.chord.replace('°', '')), roots = [...new Set(bar.map(c => c.replace('m', '')))], out = new Set(bar);
  for (const r of roots) for (const q of ['', 'm', '7', 'm7', 'maj7', 'sus4', 'sus', '2', 'sus2']) out.add(r + q);
  for (const c of bar) for (const b of roots) if (c.replace('m', '') !== b) out.add(`${c}/${b}`);
  return out;
}

const BAR = /^[|\[\]lI!:]{1,2}$/, EXTRA = /^(?:\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?N\.?C\.?\)?|[-–—.|/]+)$/i;
// Is this row of words chords, allowing for misread letters? Lyrics such as "A" or "Am I" must not count.
export const mightBeChords = words => !words.some(w => /[a-z]{4}/.test(w.t.replace(/s[uvy]s|maj|min|dim|add/g, '')));
export function looksLikeChords(words) {
  let chords = 0, exact = 0, other = 0;
  for (const w of words) {
    if (BAR.test(w.t) || EXTRA.test(w.t)) continue;
    const r = readings(w.t.replace(/^\||\|$/g, ''));
    if (r.length && r[0][1] <= 2) { chords++; if (r[0][1] <= 0.5) exact++; } else if (w.t.split('|').length > 1 && w.t.split('|').every(x => !x || readings(x).length)) { chords++; exact++; } else other += w.conf < 40 && w.t.length < 3 ? 0.3 : 1;
  }
  return chords > 0 && exact >= chords * 0.4 && other <= (exact > 1 ? Math.max(1, chords * 0.34) : 0);
}

export function keyFrom(texts, chords) {
  for (const t of texts) { const m = /\bkey(?:\s+of)?\s*[-–:=]*\s*\[?([A-G][#b♭♯]?m?)\b/i.exec(t); if (m && parseKey(m[1])) return parseKey(m[1]).name; }
  return guessKey(chords);
}

export function cleanLyric(t, i, row) {
  if (/^[|l]$/.test(t)) return i && /^(verse|chorus|bridge|tag|v)$/i.test(row[i - 1].t) ? '1' : 'I';
  return t.replace(/^["“‘](?=T(?:was|is|il)\b)/, "'").replace(/^\|(?=['’])/, 'I').replace(/^[|](?=[a-z])/, 'l').replace(/\|/g, 'l');
}
