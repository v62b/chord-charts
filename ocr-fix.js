// Cleans up what the reader saw. Pure functions, no DOM.
import { parseChord, parseKey, guessKey, numberBar } from './music.js';

// Slips the reader makes on chords: "/" as I, "#" as 4 or H, "b" as 6 or h, and so on. Cost says how big a stretch each is.
const SWAPS = [
  [/^([A-G])[a-g](?=$|\/|[Il1|](?=[A-G]))/, (m, a) => m[1] === a.toLowerCase() ? a : m, 0.2],
  [/^[£€]/, m => m === '£' ? 'E' : 'C', 1], [/(?<=sus)[?]$/, '2', 0.6], [/^FF$/, 'F', 0.3], [/^([EFCDAB])G$/, '$16', 1.2], [/^8/, 'B', 1], [/^6/, 'G', 1], [/^[0OQ]/, 'D', 2], [/^[oO0]$/, 'C', 1.5], [/^c/, 'C', 0.4], [/^f/, 'F', 1], [/^e/, 'E', 1.5],
  [/\/[Il1i|!]+(?=[A-Gc])/, '/', 0.5], [/(?<=.)[Il1i|!\\]\/?(?=[A-Gc](?:[#bh46]|[^A-Ga-z\d\/(]|[tizsfeépjr]|b)?$)/, '/', 0.5], [/(?<=\/)[ce]$/, m => m.toUpperCase(), 1], [/(?<=[A-G][#b]?m?7?)[Il1i|]e$/, '/E', 1], [/(?<=^[A-G][#b]?)(?=[A-G][#b]?$)/, '/', 1.6], [/(?<=.)7(?=[A-G][#b]?$)/, '/', 1.5],
  [/(?<=^[A-G]|\/[A-G])(?:[H¥¢%]|tt|ft|ff|\+t|ti|4#|#4)/, '#', 1], [/(?<=^[FCGDA]|\/[FCGDA])4/, '#', 1.5],
  [/(?<=^[BEADG]|\/[BEADG])(?:[hþ]|[6D°o]|[lI]o)(?!im)/, 'b', 1], [/(?<=^[A-G][#b]?(?:m?\d{0,2}))(?:[sS5E]{1,2}[uUvVyt]{1,2}[sS5]{1,2})/, 'sus', 0.5], [/m[aA](?:[il!1|j]?['’]?|j['’])(?=[679?zZ]|1[13])/, 'maj', 0.4], [/mai$/, 'maj', 0.6], [/(?<=^[A-G][#b]?)g(?=ma)/, '', 0.6], [/ma(?:ij|ji|jj|ii|lj|jl)(?=[679?zZ]|1[13])/, 'maj', 0.4], [/(?<=add)[gsSq]$/, '9', 0.6], [/(?:[éè®]6?|([2-9])\1)$/, (m, d) => d || '6', 0.5], [/susd/, 'sus4', 0.5], [/(?<=[A-G][#b]?)(?:rn|nn|M(?!aj|\d))/, 'm', 0.5],
  [/(?<=[A-G])(?:H#|#H|##|&#|#°)/, '#', 0.4],
  [/(?<=^[A-G][#b]?(?:m|maj|7|9))(?:[1Il!]|[1Il|!]{2,3})$/, '11', 0.4], [/(?<=^[A-G][#b]?(?:m|maj|7|9))[1Il|!]{1,2}(?=\/)/, '11', 0.5], [/(?<=^[A-G][#b]?(?:m|maj)?)[Il|!]3$/, '13', 0.4],
  // Charts with real sharp and flat signs: the reader only knows # and b, so a sign comes out as whatever letter it most resembles.
  [/(?<=^[A-G]|\/[A-G])[tizsfeé£ZFC:;=+¥%®¢*xXHYy2&c§$]{1,2}(?=m|\d|sus|add|maj|\(|\/|[Il|1](?=[A-G]))/, '#', 0.8], [/(?<=^[A-G]|\/[A-G])[tizsfeé£Z:;=+¥%®¢*xXHYy&c§$24]{1,2}$/, '#', 0.8],
  [/(?<=^[BEADG]|\/[BEADG])[-»›>pjhþ°r,L]{1,2}(?=m|\d|sus|add|maj|\(|\/|[Il|1](?=[A-G])|$)/, 'b', 0.8], [/(?<=^[BEADG]|\/[BEADG])o(?=m|sus|add|maj|\/)/, 'b', 0.8], [/(?<=^[BEADG])o$/, 'b', 1.2], [/(?<=[A-G]#)[tizsfeé£¢Z:=]{1,2}(?=m|\d|\/|$)/, '', 0.4], [/\?(?=7)/, '', 0.3], [/(?<=^[A-G]\S{0,3}m)[iIl|]ll?$/, '11', 0.5], [/(?<=^[BEADG])ob$/, 'b6', 1], [/(?<=^[ACDFG])[24zZ](?=[Il|]?\/?[A-G])/, '#', 0.9], [/(?<=^[ACDFG])[4zZ]$/, '#', 1], [/£1?(?=11|5|9)/, '#', 0.6], [/(?<=maj[79]\()(?=11)/, '#', 0.6], [/(?<=\(?)[4¥](?=11\)?$)/, '#', 0.8],
  // Endings: maj, sus, add and their numbers.
  [/(?<=^[A-G][#b]?)m?M(?:[aA]|3a?)(?=[ijlI!'’]*[\dTogqz?])/, 'ma', 0.4], [/(?<=add)\?{1,2}$/, '2', 1], [/(?<=ma)[ijlI!]{0,2}[ogqed]$/, 'j9', 0.6], [/(?<=ma)[ijlI!]{0,2}[TzZ?]$/, 'j7', 0.4], [/(?<=m)7?T$/, '7', 0.5], [/(?<=m)[?’”'"](?=\/)/, '7', 0.4], [/(?<=[Ss]us)[aA]$/, '4', 0.5], [/(?<=[Ss]us|add)[zZ]$/, '2', 0.5], [/(?<=add)[odeygsqSOa]$/, '9', 0.6], [/(?<=\d)a$/, '', 0.6], [/(?<=^[A-G][#b]?)Di?(?=m(?:in|n)?aj)/, '', 1], [/(?<=^[A-G][#b]?)i(?=maj)/, '', 0.6], [/(?<=m)[vVyY]$/, '7', 0.8],
  [/(?<=^[A-G][#b]?\d?)(?:[sS5EeiF]{0,2}(?:LI|L1|lI|l1|Ll|LJ|[uU])[sS5]{1,2})(?=\d|[az]$|$)/, 'sus', 0.6], [/(?<=[A-G][#b]?)[®@]dd/, 'add', 0.5], [/(?<=^[A-G][#b]?)[lI|1[{(]a[d@]d(\d)\)?$/, (m, d) => `(add${d})`, 0.6], [/(?<=\(add)\?(?=\d)/, '', 0.3],
  [/[.,;:'"`’‘_~-]+$/, '', 0.3], [/^[.,;:'"`’‘_~|-]+/, '', 0.3], [/(?<=[A-Gmb#j])[?’”'"]$/, '7', 0.4], [/(?<=[mb#j])[zZ]$/, '7', 1], [/(?<=[A-G])[zZ]$/, '7', 1.3], [/(?<=[a-z#]\d)[?’”'"]$/, '', 0.3], [/^GG?s(?=us)/, 'Gs', 0.3],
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
  // Em1 and C3 fit the pattern of a chord but aren't ones anybody plays.
  return [...best].filter(([s]) => { const c = parseChord(s); return c && !/-|\dm(?!aj)|^\+/.test(c.qual) && (c.qual.match(/\d+/g) || []).every(n => /^(?:2|4|5|6|7|9|11|13|69|75|79)$/.test(n)); }).sort((a, b) => a[1] - b[1]);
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
  if (/^m?b\d|77|66|^maj[79]\(11/.test(c.qual)) s += 1.5;
  return s;
}

// "CC/E" is two chords printed close together. Returns the pieces, or null.
export function apart(t) {
  if (t.length < 3 || readings(t).some(r => r[1] <= 1)) return null;
  const cuts = [...t.matchAll(/(?<=.)(?<!\/)[A-G]/g)].map(m => m.index);
  for (const i of cuts) { const a = t.slice(0, i), b = t.slice(i); if (readings(a)[0]?.[1] <= 0.5 && readings(b)[0]?.[1] <= 0.5) return [a, b]; }
  return null;
}

// tries: several looks at the same spot, as [{ t, conf }]. Agreement between looks is what earns trust.
export function settle(tries, key) {
  const seen = new Map();
  tries.forEach((r, i) => {
    const all = readings(r.t);
    // A smudged sign after the letter could be a sharp or a flat, so both get a say and the key decides.
    if (!r.t.includes('#')) for (const [s, cost] of [...all]) if (cost >= 0.5 && /[ABDEG]#/.test(s) && !all.some(x => x[0] === s.replace(/([ABDEG])#/g, '$1b'))) all.push([s.replace(/([ABDEG])#/g, '$1b'), cost + 0.3]);
    for (const [s, cost] of all) {
      const e = seen.get(s) || { s, cost: 9, votes: 0, by: new Set() };
      if (!e.by.has(i)) { e.by.add(i); e.votes += Math.max(0, 1 - cost * 0.35); }
      e.cost = Math.min(e.cost, cost); seen.set(s, e);
    }
  });
  if (!seen.size) return null;
  const rank = e => e.cost + strangeness(e.s, key) * 1.1 - e.votes * 1.2;
  const [top, next] = [...seen.values()].sort((x, y) => rank(x) - rank(y));
  // How many looks came out as this chord with next to no repair. Letters that read the same every time are right, however odd the chord.
  const firsts = tries.map(t => readings(t.t)[0]), firm = firsts.filter(r => r && r[0] === top.s && r[1] <= 1).length / tries.length, good = Math.max(...tries.map(t => t.conf)) > (firm === 1 && tries.length > 3 ? 20 : 55);
  const sure = good && tries.length > 1 && (firm === 1 || (firm >= 0.75 && strangeness(top.s, key) < 1));
  return { sym: top.s, unsure: !sure, firm, cost: top.cost };
}

// Chords worth comparing a hard-to-read mark against.
export function commonChords(keyName) {
  const bar = numberBar(keyName).map(b => b.chord.replace('°', '')), roots = [...new Set(bar.map(c => c.replace('m', '')))], out = new Set(bar);
  for (const r of roots) for (const q of ['', 'm', '7', 'm7', 'maj7', 'sus4', 'sus', '2', 'sus2', 'add9', 'maj9', '6', '9', 'm9', 'm11', '7sus4', '(add2)', 'add2', 'add4', '5', 'm6']) out.add(r + q);
  for (const c of bar) for (const b of roots) if (c.replace('m', '') !== b) out.add(`${c}/${b}`);
  return out;
}

const BAR = /^[|\[\]lI!:]{1,2}$/, EXTRA = /^(?:\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?N\.?C\.?\)?|[-–—.|/]+)$/i;
// Is this row of words chords, allowing for misread letters? Lyrics such as "A" or "Am I" must not count.
export function mightBeChords(words) {
  const wordy = w => /[a-z]{4}/.test(w.t.replace(/s[a-z]s|maj|min|dim|add/g, '')) && !/^[A-G]\S{0,3}mill?$/.test(w.t) && !/^[A-G][#b]?m?(?:g?m[aA]|M[aA]|[sS5E][uUsSlL]|[uU][sS]|a[d@]|di)\S{0,6}$/.test(w.t);
  const bad = words.filter(wordy).length;
  return !bad || words.filter(w => /^[A-G]/.test(w.t) && readings(w.t)[0]?.[1] <= 1.3).length * 2 >= words.length;
}
export function looksLikeChords(words) {
  let chords = 0, exact = 0, other = 0;
  for (const w of words) {
    if (BAR.test(w.t) || EXTRA.test(w.t)) continue;
    const r = readings(w.t.replace(/^\||\|$/g, ''));
    if (r.length && r[0][1] <= 2) { chords++; if (r[0][1] <= (words.length > 1 ? 1.3 : w.t.length > 2 ? 0.8 : 0.5)) exact++; } else if (w.t.split('|').length > 1 && w.t.split('|').every(x => !x || readings(x).length)) { chords++; exact++; } else other += w.conf < 40 && w.t.length < 3 ? 0.3 : 1;
  }
  return chords > 0 && exact >= chords * 0.4 && other <= (exact > 1 ? Math.max(1, chords * 0.34) : 0);
}

export function keyFrom(texts, chords) {
  for (const t of texts) { const m = /\bkey(?:\s+of)?\s*[-–:=]*\s*\[?([A-G][#b♭♯]?m?)(?=\b|[Il|]\s)/i.exec(t); if (m && parseKey(m[1])) return parseKey(m[1]).name; }
  return guessKey(chords);
}

export function cleanLyric(t, i, row) {
  if (/^[|l]$/.test(t)) return i && /^(verse|chorus|bridge|tag|v)$/i.test(row[i - 1].t) ? '1' : 'I';
  return t.replace(/^["“‘](?=T(?:was|is|il)\b)/, "'").replace(/^\|(?=['’])/, 'I').replace(/^[|](?=[a-z])/, 'l').replace(/\|/g, 'l');
}
