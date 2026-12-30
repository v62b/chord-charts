// Turns positioned PDF text, or typed text, into chart lines. Pure functions, no DOM.
//
// A chart line is one of:
//   { type: 'section', text }
//   { type: 'lyric', text, chords: [{ pos, sym }] }   pos is an index into text
//   { type: 'chords', items: [{ c: 'G' } | { t: '|' }] }
//   { type: 'gap' }
// A chord read from a picture may carry unsure: true until the player checks it.
// Any line except a gap may carry a note: 'typed by the player'.
import { parseChord, guessKey, parseKey } from './music.js';

const SECTION_NAMES = 'verse|chorus|pre-?\\s?chorus|post-?\\s?chorus|bridge|intro(?:duction)?|outro|ending|tag|interlude|instrumental(?: break)?|turnaround|vamp|refrain|coda|misc|channel|hook|breakdown|solo|key change|link|v|c|b|pc';
const SECTION = new RegExp(`^[\\[(]?(?:(?:last|final|half|repeat)\\s+)?(?:${SECTION_NAMES})(?:\\s*\\d+\\s*[a-d]?|\\s+[a-d])?(?:\\s*[-–/&,]\\s*\\d+)*(?:\\s*[-–:]?\\s*(?:\\([^)]*\\)|x\\s?\\d+|\\d+\\s?x))?[\\])]?\\s*:?$`, 'i');
// Short labels such as "V1" need a digit, or "C" the chord would read as a section.
const SHORT = /^[\[(]?(?:v|c|b|pc)[\])]?:?$/i;
const isSection = s => (SECTION.test(s) || (/\s[\/&+]\s/.test(s) && s.split(/\s+[\/&+]\s+/).every(p => isSection(p)))) && !SHORT.test(s) && !/^[bc]\s*\((?:\d+\s?x|x\s?\d+)\)$/i.test(s) && !s.trim().split(/\s+/).every(w => parseChord(w));   // "C C" is two chords, not chorus C

const MARK = /^(?:[|:.\/%\-–—~*,()\[\]\\•·]+|\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?N\.?\s?C\.?\)?|\(.*\)|\(?(?:hold|repeat|times?|rit\.?|\d+)\)?)$/i;
const CREDIT = /^(?:ccli\b|©|\(c\)\s|copyright\b|for use solely|note: reproduction|all rights reserved|www\.ccli|used by permission|public domain\b|.*songselect.*terms|.*\bccli license\b)/i;
const KEY = /\b(?:original\s+)?key(?:\s+of)?\s*[-–:=]?\s*\[?([A-G](?:#|b|♯|♭)?(?:\s?(?:minor|min|m)\b)?)(?![a-z])/i;
const TEMPO = /\b(?:tempo|bpm)\s*[-–:=]?\s*(\d{2,3})\b|\b(\d{2,3})\s*bpm\b/i;
const TIME = /\b(?:time(?:\s+signature)?|meter)\s*[-–:=]?\s*(\d{1,2}\/\d{1,2})\b/i;

// Helvetica widths, thousandths of an em. Used only to share a run's known width between its letters.
const W = {}; for (const [w, cs] of [[191, "'"], [222, 'ijl'], [260, '|'], [278, ' ,./:;!fIt[]\\’‘'], [333, '-()r“”`'], [389, '*'], [500, 'Jcksvxyz'], [556, '0123456789abdeghnopqu#$_?L'], [584, '+=<>~'], [611, 'FTZ'], [667, 'ABEKPSVXY&'], [722, 'CDHNRUw'], [778, 'GOQ'], [833, 'Mm'], [944, 'W']]) for (const c of cs) W[c] = w;
const cw = c => W[c] ?? 556;

const isChordWord = t => !!parseChord(t);

const NO_CHORD = /^\(?N\.?\s?C\.?\)?$/i;
// "(To Br.)" and "(Last x)" among the chords are one remark each, not two words of a lyric.
function joinRemarks(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    let j = i;
    if (/^\([^)]*$/.test(words[i].t)) { while (j < words.length && j - i < 6 && !/\)$/.test(words[j].t)) j++; if (j >= words.length || j - i >= 6) j = i; }
    if (j === i) { out.push(words[i]); continue; }
    const part = words.slice(i, j + 1);
    out.push({ ...words[i], t: part.map(w => w.t).join(' '), x1: words[j].x1, cx: part.flatMap((w, k) => k ? [part[k - 1].x1, ...w.cx] : w.cx) }); i = j;
  }
  return out;
}
function chordRow(all) {
  let chords = 0;
  const words = joinRemarks(all);
  if (words.some(w => NO_CHORD.test(w.t)) && words.every(w => NO_CHORD.test(w.t) || MARK.test(w.t))) return true;
  for (const w of words) {
    if (isChordWord(w.t)) chords++;
    // "G-D-Em" and "|G" style runs
    else if (!MARK.test(w.t)) { const parts = splitRun(w); if (!parts) return false; chords += parts.filter(p => isChordWord(p.t)).length; }
  }
  return chords > 0;
}
function splitRun(w) {
  const parts = [], re = /[|\-–—,]+|[^|\-–—,]+/g; let m;
  while ((m = re.exec(w.t))) parts.push({ t: m[0], x: w.cx[m.index], cx: w.cx.slice(m.index, m.index + m[0].length), x1: w.cx[m.index + m[0].length] ?? w.x1 });
  return parts.length > 1 && parts.every(p => isChordWord(p.t) || MARK.test(p.t)) ? parts : null;
}
const chordParts = words => joinRemarks(words).flatMap(w => isChordWord(w.t) || MARK.test(w.t) ? [w] : splitRun(w) || [w]);

function placeChords(parts, row) {
  const cx = [], first = row.words[0];
  let text = '';
  const sp = row.sp;
  const lead = Math.max(0, Math.round((first.x - parts[0].x) / sp));
  if (first.x - parts[0].x > sp * 0.8) for (let i = 0; i < lead; i++) { cx.push(first.x - (lead - i) * sp); text += ' '; }
  row.words.forEach((w, i) => {
    if (i) { const prev = row.words[i - 1]; cx.push(prev.x1); text += ' '; }
    cx.push(...w.cx); text += w.t;
  });
  let end = row.words.at(-1).x1;
  const chords = [];
  for (const p of parts) {
    if (!isChordWord(p.t)) { if (/[a-z\d]/i.test(p.t)) chords.push({ pos: 0, sym: p.t, x: p.x, mark: true }); continue; }
    chords.push({ sym: p.t, x: p.x, x1: p.x1, unsure: p.unsure });
  }
  let last = -1;
  const out = [];
  for (const c of chords) {
    let pos;
    if (c.x >= end - sp * 0.2) {
      const n = Math.max(1, Math.round((c.x - end) / sp));
      for (let i = 0; i < n; i++) { cx.push(end); end += sp; text += ' '; }
      cx.push(end); text += ' '; pos = text.length - 1; end += sp;
    } else {
      pos = 0;
      for (let i = 1; i < cx.length; i++) if (Math.abs(cx[i] - c.x) < Math.abs(cx[pos] - c.x)) pos = i;
      if (text[pos] === ' ' && pos + 1 < text.length && text[pos + 1] !== ' ' && cx[pos + 1] - c.x < sp * 1.15) pos++;
      // A chord crowded by its neighbour was nudged right when the chart was printed. Put it back on its word.
      const before = chords[chords.indexOf(c) - 1];
      if (before?.x1 && c.x - before.x1 < sp * 1.7 && row.size > 3) {
        const start = text.lastIndexOf(' ', pos) + 1;
        if (start < pos && start > last && c.x - cx[start] < sp * 4) pos = start;
      }
    }
    if (pos <= last) { pos = last + 1; while (text.length <= pos) { text += ' '; cx.push(end); end += sp; } }
    last = pos;
    out.push(c.mark ? { pos, sym: c.sym, mark: true } : { pos, sym: c.sym, ...(c.unsure ? { unsure: true } : {}) });
  }
  return { type: 'lyric', text, chords: out };
}

const chordsOnly = parts => ({ type: 'chords', items: parts.map(p => isChordWord(p.t) ? { c: p.t, ...(p.unsure ? { unsure: true } : {}) } : { t: p.t }) });

// rows: [{ words: [{ t, x, x1, cx }], y, size, sp, page, bracket? }] in reading order
function assemble(rows, { header }) {
  const meta = { title: '', artist: '', key: '', tempo: '', time: '', credits: [] };
  const text = r => r.words.map(w => w.t).join(' ');
  let first = '';
  const readMeta = s => {
    let hit = false, m;
    // "original key: C#" is the recording's key. The chart's own key, wherever it's printed, comes first.
    if ((m = KEY.exec(s)) && parseKey(m[1])) { if (/^original/i.test(m[0])) first ||= parseKey(m[1]).name; else meta.key ||= parseKey(m[1]).name; hit = true; }
    if ((m = TEMPO.exec(s))) { meta.tempo ||= m[1] || m[2]; hit = true; }
    if ((m = TIME.exec(s))) { meta.time ||= m[1]; hit = true; }
    return hit;
  };
  // Credits run from the first CCLI or copyright line to the foot of that page.
  const creditTop = {}; let order = '';
  for (const r of rows) if (CREDIT.test(text(r)) && !chordRow(r.words))   // "(C) G Am" is chords, not copyright
    creditTop[r.page] = Math.min(creditTop[r.page] ?? Infinity, r.y);
  let body = [];
  for (const r of rows) {
    const s = text(r);
    if (header && r.y >= (creditTop[r.page] ?? Infinity) - 0.1) { readMetaCredit(s); continue; }
    body.push(r);
  }
  function readMetaCredit(s) { if (!meta.credits.includes(s) && !/^(page\s*)?\d+(\s*(\/|of)\s*\d+)?$/i.test(s)) meta.credits.push(s); }

  // "(first time a cappella)" printed beside and just above a section name belongs to that section.
  const lead = (r, next) => next && !next.blank && !r.blank && next.page === r.page && /^\([^()]+\)$/.test(text(r)) && !chordRow(r.words) && isSection(text(next)) && next.y - r.y < 1.6 * next.size && r.words[0].x > next.words.at(-1).x1 - 2;
  if (header) {
    let end = body.findIndex(r => isSection(text(r)) || sectionLead(r) || chordRow(r.words));
    if (end < 0) end = Math.min(body.length, 4);
    const head = body.slice(0, end).filter(r => r.page === body[0]?.page);
    const titleSize = Math.max(0, ...head.filter(r => !KEY.test(text(r)) || head.length === 1).map(r => r.size));
    const names = []; let kept = [];
    let titling = true;
    for (const r of head) {
      let s = text(r);
      // Planning Center: "O Holy Night [C, 150 bpm, 6/4]", then "[Artist] by writers", then the running order.
      const tag = /^(.*\S)\s*\[([^\]]+)\]$/.exec(s), parts = tag ? tag[2].split(/\s*,\s*/) : [];
      if (!meta.title && parts.length && parts.every(p => parseKey(p) || /^\d+(\.\d+)?\s*bpm$/i.test(p) || /^\d+\/\d+$/.test(p))) {
        s = tag[1];
        for (const p of parts) if (parseKey(p)) meta.key ||= parseKey(p).name; else if (/bpm/i.test(p)) meta.tempo ||= String(Math.round(parseFloat(p))); else meta.time ||= p;
      }
      const by = /^\[([^\]]+)\]\s+by\s+(.+)$/i.exec(s); if (by) s = `${by[1]} · ${by[2]}`;
      if (meta.title && s.includes(',') && s.split(/\s*,\s*/).every(p => isSection(p) || /^(?:v|c|b|p|pc|t|e|i|o|inst|int|tag|br|ch|pre|misc)\s*\d*[a-d]?(?:\s*x\s*\d+)?$/i.test(p))) { order = s; titling = false; continue; }
      if (titling && r.size >= titleSize - 0.5 && (!meta.title || r.size > (head.at(-1).size + 1))) { meta.title = (meta.title + ' ' + s).trim(); continue; }
      if (meta.title) titling = false;
      if (readMeta(s) || /^\((?:based on|as (?:published|recorded|performed)|arr)/i.test(s)) continue;
      if (r === head.at(-1) && lead(r, body[end])) { kept = [r]; continue; }
      names.push(s);
    }
    meta.title = meta.title.replace(/\s*[-–\[(]\s*[A-G][#b♯♭]?m?\s*[)\]]?\s*$/, m => { if (!meta.key && parseKey(m.replace(/[^A-G#b♯♭m]/g, ''))) { meta.key = parseKey(m.replace(/[^A-G#b♯♭m]/g, '')).name; return ''; } return m; });
    meta.artist = names.slice(0, 2).join(' · ');
    body = [...kept, ...body.slice(head.length)];
    const title = meta.title.toLowerCase();
    // The song's name again at the top of a later page, such as "Praise - 2". A lyric that only starts with it stays.
    const again = s => title && s.toLowerCase().startsWith(title) && /^\s*(?:$|[-–—|:(\[]|page\b|\d+$)/i.test(s.slice(title.length));
    body = body.filter((r, i, all) => {
      const s = text(r);
      if (r.low && /^\d{1,2}$/.test(s)) return false;   // page number
      if (r.page === 0) return true;
      if (/^(page\s*)?\d+\s*(\/|of)\s*\d+$/i.test(s)) return false;
      return !(r.top && ((again(s) && !(all[i - 1]?.page === r.page && chordRow(all[i - 1].words))) || (readMeta(s) && s.length < 80)));
    });
  }

  function sectionLead(r) {
    for (let k = Math.min(4, r.words.length - 1); k > 0; k--) {
      const rest = r.words.slice(k);
      if (isSection(r.words.slice(0, k).map(w => w.t).join(' ')) && chordRow(rest)) return k;
    }
    return 0;
  }

  const lines = order ? [{ type: 'lyric', text: order, chords: [] }, { type: 'gap' }] : [];
  for (let i = 0; i < body.length; i++) {
    const r = body[i], next = body[i + 1], prev = body[i - 1], s = text(r);
    if (r.blank) { if (lines.length && lines.at(-1).type !== 'gap') lines.push({ type: 'gap' }); continue; }
    if (prev && !prev.blank && prev.page === r.page && prev.col === r.col && r.y - prev.y > r.gapAt && lines.length && lines.at(-1).type !== 'gap') lines.push({ type: 'gap' });
    if (prev && prev.page !== r.page && isSection(s) && lines.length && lines.at(-1).type !== 'gap') lines.push({ type: 'gap' });
    if (r.bracket) { lines.push(r.bracket); continue; }
    if (lead(r, next)) { lines.push({ type: 'section', text: `${text(next).replace(/:$/, '')} ${s}` }); i++; continue; }
    if (isSection(s)) { lines.push({ type: 'section', text: s.replace(/^[\[(](.*)[\])]:?$/, '$1').replace(/:$/, '').replace(/^([a-z-]{4,})(\d+[a-d]?)$/i, '$1 $2') }); continue; }
    const k = sectionLead(r);
    if (k) {
      lines.push({ type: 'section', text: r.words.slice(0, k).map(w => w.t).join(' ').replace(/:$/, '') });
      lines.push(chordsOnly(chordParts(r.words.slice(k))));
      continue;
    }
    if (chordRow(r.words)) {
      const parts = chordParts(r.words);
      const t = next && !next.blank && !next.bracket && text(next);
      const below = t && next.page === r.page && next.col === r.col && next.y - r.y < r.reach && !chordRow(next.words) && !isSection(t) && !sectionLead(next);
      if (below) { lines.push(placeChords(parts, next)); i++; } else lines.push(chordsOnly(parts));
      continue;
    }
    lines.push({ type: 'lyric', text: s, chords: [] });
  }
  while (lines.at(-1)?.type === 'gap') lines.pop();

  const chords = chordsIn(lines);
  meta.key ||= first;
  const keyFound = !!meta.key;
  if (!meta.key) meta.key = guessKey(chords) || '';
  return { ...meta, keyFound, lines, chordCount: chords.length };
}

export const chordsIn = lines => lines.flatMap(l => l.type === 'lyric' ? l.chords.filter(c => !c.mark).map(c => c.sym) : l.type === 'chords' ? l.items.filter(i => i.c).map(i => i.c) : []);

/* ---------- PDF ---------- */

// Typewriter fonts advance every letter by 0.6 em, so they must not get Helvetica proportions.
function widths(it) {
  const cs = [...it.str], even = it.w / cs.length;
  if (cs.length > 2 && Math.abs(even / it.size - 0.6) < 0.004) return () => even;
  const k = it.w / (cs.reduce((n, c) => n + cw(c), 0) || 1);
  return c => cw(c) * k;
}

function toWords(items) {
  // Split each run at spaces, sharing its real width between letters, then rejoin pieces that touch.
  const pieces = [];
  for (const it of items) {
    if (it.cx) { pieces.push({ t: it.str, x: it.x, x1: it.x + it.w, cx: [...it.cx], size: it.size, unsure: it.unsure }); continue; }
    const width = widths(it);
    let x = it.x, cur = null;
    for (const c of it.str) {
      const w = width(c);
      if (/\s/.test(c)) cur = null;
      else {
        if (!cur) pieces.push(cur = { t: '', x, x1: x, cx: [], size: it.size, unsure: it.unsure });
        for (const u of c.split('')) { cur.t += u; cur.cx.push(x); }
        cur.x1 = x + w;
      }
      x += w;
    }
  }
  pieces.sort((a, b) => a.x - b.x);
  const words = [];
  for (const p of pieces) {
    const last = words.at(-1);
    // Drop text drawn twice to fake bold.
    if (last && Math.abs(last.x - p.x) < 0.8 && last.t === p.t) continue;
    if (last && p.x - last.x1 < 0.13 * Math.max(p.size, last.size) && p.x >= last.x) { last.t += p.t; last.cx.push(...p.cx); last.x1 = p.x1; last.size = Math.max(last.size, p.size); last.unsure ||= p.unsure; }
    else words.push({ ...p, cx: [...p.cx] });
  }
  return words;
}

// SongSelect prints the "7(4)" of Am7(4) smaller and higher, as pieces of its own. Bring them down to the chord they finish.
function lowerRaised(items) {
  const list = items.map(i => ({ ...i })).sort((a, b) => a.x - b.x);
  for (const s of list) {
    if (s.cx || !/^[\w#♯♭()+\/°-]+$/.test(s.str.trim())) continue;
    const b = list.find(o => o !== s && !o.cx && s.size < o.size * 0.95 && s.size > o.size * 0.45 && Math.abs(o.x + o.w - s.x) < o.size * 0.15 && o.y - s.y > o.size * 0.12 && o.y - s.y < o.size * 0.75 && /(?:^|[\s(|\/])[A-G][#b♯♭]?[\w#♯♭()+°-]*$/.test(o.str) && isChordWord((o.str.trim().split(/[\s|]+/).at(-1) + s.str.trim()).replace(/^\((?!.*\))/, '')));
    if (b) { s.y = b.y; s.size = b.size; }
  }
  return list;
}
function toRows(all) {
  const groups = [], items = lowerRaised(all);
  for (const it of [...items].sort((a, b) => b.size - a.size)) {
    let g = null, d = Infinity;
    for (const c of groups) { const e = Math.abs(c.y - it.y); if (e < 0.42 * c.size && e < d) { g = c; d = e; } }
    if (g) g.items.push(it); else groups.push({ y: it.y, size: it.size, items: [it] });
  }
  return groups.sort((a, b) => a.y - b.y).map(g => ({ y: g.y, size: g.size, sp: 0.278 * g.size, words: toWords(g.items) })).filter(r => r.words.length);
}

const runsOf = r => {
  const runs = [];
  for (const w of r.words) {
    const last = runs.at(-1);
    if (last && w.x - last.x1 < 1.1 * r.size) { last.x1 = w.x1; last.words.push(w); } else runs.push({ x: w.x, x1: w.x1, words: [w], y: r.y });
  }
  return runs.map(u => ({ ...u, lyric: !chordRow(u.words) }));
};

function findGutter(rows, width) {
  const runs = rows.flatMap(runsOf);
  const starts = runs.filter(u => u.lyric && u.x > 0.33 * width && u.x < 0.72 * width);
  let best = null;
  for (const s of starts) {
    const same = starts.filter(u => Math.abs(u.x - s.x) < 2);
    if (same.length < 4) continue;
    const g = s.x - 3, top = Math.min(...same.map(u => u.y)), bottom = Math.max(...same.map(u => u.y));
    const crossing = runs.filter(u => u.lyric && u.x < g - 2 && u.x1 > g + 2 && u.y >= top - 1 && u.y <= bottom + 1);
    const left = runs.filter(u => u.lyric && u.x1 <= g + 2 && u.y >= top - 1);
    if (crossing.length === 0 && left.length >= 2 && (!best || same.length > best.n)) best = { g, n: same.length, top };
  }
  return best;
}

// pages: [{ width, height, items: [{ str, x, y, w, size }] }], y measured down from the top
export function parsePages(pages) {
  const rows = [];
  pages.forEach((p, page) => {
    const items = p.items.filter(i => i.str.trim() && i.size > 0);
    let all = toRows(items);
    const gut = !p.areas && findGutter(all, p.width);
    // A page read from a picture arrives already sorted into columns.
    let cols = p.areas > 1 ? Array.from({ length: p.areas }, (_, a) => toRows(items.filter(i => i.area === a))) : [all];
    if (gut) {
      const wide = new Set(all.flatMap(r => runsOf(r).filter(u => u.x < gut.g - 2 && u.x1 > gut.g + 2 && u.lyric).map(() => r)));
      const head = all.filter(r => r.y < gut.top - 1.6 * r.size && ![...wide].every(w => w.y < r.y) && wide.size && r.y <= Math.max(...[...wide].filter(w => w.y < gut.top).map(w => w.y), -1));
      const foot = [...wide].filter(r => r.y > gut.top);
      const skip = new Set([...head, ...foot].map(r => r.y));
      const rest = items.filter(i => !all.some(r => skip.has(r.y) && Math.abs(r.y - i.y) < 0.42 * r.size));
      const split = rest.flatMap(i => splitAt(i, gut.g));
      cols = [head, toRows(split.filter(i => i.x < gut.g - 1)), toRows(split.filter(i => i.x >= gut.g - 1)), foot];
    }
    cols.forEach((list, col) => {
      const steps = list.slice(1).map((r, i) => r.y - list[i].y).sort((a, b) => a - b);
      const typical = steps[steps.length >> 1] || 12;
      for (const r of list) rows.push({ ...r, page, col, top: r.y < 0.14 * p.height, low: r.y > 0.9 * p.height, gapAt: Math.max(1.75 * typical, 1.9 * r.size), reach: 2.3 * r.size });
    });
  });
  const out = assemble(rows, { header: true });
  out.hasText = pages.some(p => p.items.reduce((n, i) => n + i.str.trim().length, 0) > 40);
  return out;
}

// A single run can span both columns when the PDF pads with spaces.
function splitAt(it, g) {
  if (it.x >= g - 1 || it.x + it.w <= g || !/\s{3,}/.test(it.str)) return [it];
  const width = widths(it);
  let x = it.x, i = 0;
  for (; i < it.str.length && x < g - 1; i++) x += width(it.str[i]);
  return [{ ...it, str: it.str.slice(0, i), w: x - it.x }, { ...it, str: it.str.slice(i), x, w: it.x + it.w - x }];
}

/* ---------- Typed text (the chart editor) ---------- */

export function parseText(src) {
  const rows = src.replace(/\r/g, '').replace(/\t/g, '    ').split('\n').map((line, y) => {
    const base = { y, page: 0, col: 0, size: 2, sp: 1, gapAt: Infinity, reach: 1.5 };
    if (!line.trim()) return { ...base, blank: true, words: [] };
    const b = bracketLine(line);
    if (b) return { ...base, bracket: b, words: [] };
    const words = [...line.matchAll(/\S+/g)].map(m => ({ t: m[0], x: m.index, x1: m.index + m[0].length, cx: [...m[0].split('').keys()].map(i => m.index + i) }));
    return { ...base, words };
  });
  return assemble(rows, { header: false });
}

function bracketLine(line) {
  if (isSection(line.trim())) return null;
  const chords = []; let text = '', at = 0, found = false;
  for (const m of line.matchAll(/\[([^\]]+)\]/g)) {
    const mark = m[1].startsWith('*'), sym = mark ? m[1].slice(1) : m[1];
    if (!mark && !isChordWord(sym)) continue;
    found = true;
    text += line.slice(at, m.index); at = m.index + m[0].length;
    chords.push(mark ? { pos: text.length, sym, mark } : { pos: text.length, sym });
  }
  if (!found) return null;
  text += line.slice(at);
  if (!text.split(/\s+/).some(w => w && !MARK.test(w))) {
    const items = [];
    for (const m of line.matchAll(/\[([^\]]+)\]|[^\s\[\]]+/g)) items.push(m[1] && isChordWord(m[1]) ? { c: m[1] } : { t: m[1] ? m[1].replace(/^\*/, '') : m[0] });
    return { type: 'chords', items };
  }
  let last = -1;
  for (const c of chords) { if (c.pos <= last) c.pos = last + 1; last = c.pos; while (text.length <= c.pos) text += ' '; }
  return { type: 'lyric', text, chords };
}

export function toText(lines) {
  return lines.map(l => {
    if (l.type === 'gap') return '';
    if (l.type === 'section') return l.text;
    if (l.type === 'chords') return l.items.map(i => i.c ? `[${i.c}]` : i.t).join(' ');
    let out = '', at = 0;
    for (const c of l.chords) { out += l.text.slice(at, c.pos) + `[${c.mark ? '*' : ''}${c.sym}]`; at = c.pos; }
    return (out + l.text.slice(at)).trimEnd();
  }).join('\n');
}
