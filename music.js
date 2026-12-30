// Chords, keys, and Nashville numbers. Pure functions, no DOM.
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const DEGREE = ['1', 'b2', '2', 'b3', '3', '4', '#4', '5', 'b6', '6', 'b7', '7'];
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm']);

export const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

const mod = (n, m) => ((n % m) + m) % m;
const plain = s => s.replace(/♯/g, '#').replace(/♭/g, 'b');

const QUAL = '(?:maj|min|dim|aug|sus|add|no|omit|alt|M|m|°|º|o(?=7)|ø|Δ|\\+|-|[#b]?\\d+|\\((?:maj|sus|add|no|omit|[#b])*\\d+\\)|,)*';
const CHORD = new RegExp(`^([A-G][#b]?)(${QUAL}(?:/9)?)(?:/([A-G][#b]?))?$`);
const BASS_ONLY = /^\/([A-G][#b]?)$/;

// True for "(D(4))", whose first bracket closes at the very end, but not for "(4)(2)".
function wrapped(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) { if ('(['.includes(s[i])) depth++; else if (')]'.includes(s[i]) && --depth === 0) return i === s.length - 1; }
  return false;
}
export function parseChord(raw) {
  let s = plain(raw), open = '', close = '';
  if (/^[(\[].*[)\]]$/.test(s) && wrapped(s)) { open = s[0]; close = s.at(-1); s = s.slice(1, -1); }
  let m = CHORD.exec(s);
  if (m) return { root: m[1], qual: m[2], bass: m[3] || '', open, close };
  m = BASS_ONLY.exec(s);
  return m ? { root: '', qual: '', bass: m[1], open, close } : null;
}

function note(n) {
  const letter = LETTERS.indexOf(n[0]);
  return { letter, pc: mod(NATURAL[letter] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0), 12) };
}

export function parseKey(k) {
  const m = /^([A-G][#b]?)\s*(m|min|minor)?$/i.exec(plain((k || '').trim()));
  if (!m) return null;
  const tonic = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return { tonic, minor: !!m[2], name: tonic + (m[2] ? 'm' : ''), ...note(tonic) };
}

function moveNote(n, from, to) {
  const a = note(n), steps = mod(a.letter - from.letter, 7), semis = mod(a.pc - from.pc, 12);
  const letter = mod(to.letter + steps, 7), pc = mod(to.pc + semis, 12);
  const acc = mod(pc - NATURAL[letter] + 6, 12) - 6;
  const name = LETTERS[letter] + (acc === 1 ? '#' : acc === -1 ? 'b' : '');
  const scale = to.minor ? MINOR : MAJOR;
  const awkward = ['E#', 'B#', 'Cb', 'Fb'].includes(name) && scale[steps] !== semis;
  if (Math.abs(acc) > 1 || awkward) return (FLAT_KEYS.has(to.name) ? FLAT : SHARP)[pc];
  return name;
}

export function transpose(sym, fromKey, toKey) {
  const c = parseChord(sym), from = parseKey(fromKey), to = parseKey(toKey);
  if (!c || !from || !to || from.name === to.name) return sym;
  return c.open + (c.root ? moveNote(c.root, from, to) + c.qual : '') + (c.bass ? '/' + moveNote(c.bass, from, to) : '') + c.close;
}

const degree = (n, key) => DEGREE[mod(note(n).pc - key.pc, 12)];

// Returns { num, qual, bass } so the view can set the quality smaller ("5" + "7" must not read as 57).
export function toNumber(sym, keyName) {
  const c = parseChord(sym), key = parseKey(keyName);
  if (!c || !key) return null;
  return { num: c.root ? degree(c.root, key) : '', qual: c.qual, bass: c.bass ? degree(c.bass, key) : '', open: c.open, close: c.close };
}

export function numberBar(keyName) {
  const key = parseKey(keyName);
  if (!key) return [];
  const scale = key.minor ? MINOR : MAJOR;
  const quals = key.minor ? ['m', '°', '', 'm', 'm', '', ''] : ['', 'm', 'm', '', '', 'm', '°'];
  const spell = (step, semis) => {
    const letter = mod(key.letter + step, 7), acc = mod(key.pc + semis - NATURAL[letter] + 6, 12) - 6;
    return Math.abs(acc) > 1 ? (acc > 0 ? SHARP : FLAT)[mod(key.pc + semis, 12)] : LETTERS[letter] + (acc === 1 ? '#' : acc === -1 ? 'b' : '');
  };
  const bar = scale.map((s, i) => ({ num: DEGREE[s], chord: spell(i, s) + quals[i] }));
  if (key.minor) bar.push({ num: '5', chord: spell(4, 7), extra: true });
  else bar.push({ num: 'b7', chord: spell(6, 10), extra: true });
  return bar;
}

export function stepKey(keyName, by) {
  const key = parseKey(keyName);
  if (!key) return keyName;
  return (key.minor ? MINOR_KEYS : MAJOR_KEYS)[mod(key.pc + by, 12)];
}

export const sameKey = (a, b) => { const x = parseKey(a), y = parseKey(b); return !!x && !!y && x.pc === y.pc && x.minor === y.minor; };

// A capo raises every string, so the shapes are played in a key that many half steps lower.
export const TOP_CAPO = 9;
export const shapesFor = (keyName, capo) => capo ? stepKey(keyName, -capo) : keyName;
// Shapes full of open strings, the reason to use a capo at all.
const OPEN_SHAPES = new Set(['C', 'A', 'G', 'E', 'D', 'Am', 'Em', 'Dm']);
export const openShape = keyName => OPEN_SHAPES.has(parseKey(keyName)?.name);
// Chords that need a finger laid across all the strings, unlike the open ones every guitarist knows first.
const barre = c => { const minor = /^(m(?!aj)|min|-)/.test(c.qual); return !OPEN_SHAPES.has(c.root + (minor ? 'm' : '')) && !(c.root === 'B' && /^7/.test(c.qual)); };
// The easiest frets for this song, judged by the chords it really uses: { capo, shapes, hard: the barre chords left, share of the song they take up }.
export function capoIdeas(chords, from, to, most = 3) {
  const all = [];
  for (let capo = 0; capo <= 7; capo++) {
    const shapes = shapesFor(to, capo), played = chords.map(c => parseChord(transpose(c, from, shapes))).filter(c => c?.root), hard = played.filter(barre);
    all.push({ capo, shapes, hard: [...new Set(hard.map(c => c.root + (/^(m(?!aj)|min|-)/.test(c.qual) ? 'm' : '')))], share: played.length ? hard.length / played.length : 0 });
  }
  const effort = i => i.share * 20 + i.capo * 0.7;
  const plain = all[0], better = all.slice(1).filter(i => openShape(i.shapes) && effort(i) < effort(plain)).sort((a, b) => effort(a) - effort(b));
  return better.slice(0, most);
}
// When the key moves, the capo moves with it so the shapes stay the same. If that's too far up the neck, it takes the lowest fret with open shapes.
export function moveCapo(capo, from, to) {
  const a = parseKey(from), b = parseKey(to);
  if (!capo || !a || !b || a.minor !== b.minor) return capo || 0;
  const next = mod(capo + b.pc - a.pc, 12);
  if (next <= Math.max(7, capo)) return next;
  for (let f = 0; f <= 7; f++) if (openShape(shapesFor(to, f))) return f;
  return 0;
}

// Used only when a chart doesn't state its key.
export function guessKey(chords) {
  const seen = chords.map(parseChord).filter(c => c && c.root);
  if (!seen.length) return null;
  let best = null;
  for (const name of [...MAJOR_KEYS, ...MINOR_KEYS]) {
    const key = parseKey(name), scale = key.minor ? MINOR : MAJOR;
    const minors = key.minor ? [0, 3, 4] : [1, 2, 5];
    let score = 0;
    for (const c of seen) {
      const deg = scale.indexOf(mod(note(c.root).pc - key.pc, 12));
      const isMinor = /^(m(?!aj)|min|-)/.test(c.qual);
      if (deg < 0) score -= 1;
      else score += minors.includes(deg) === isMinor ? 1 : 0;
      if (deg === 0 && isMinor === key.minor) score += 0.4;
    }
    for (const [c, w] of [[seen[0], 0.06], [seen.at(-1), 0.1]]) {
      if (note(c.root).pc === key.pc && /^(m(?!aj)|min|-)/.test(c.qual) === key.minor) score += w * seen.length;
    }
    if (!best || score > best.score) best = { name, score };
  }
  return best.name;
}

export const pretty = s => s.replace(/([A-G]|^|\/|\()b(?=\d|[^a-z]|$|m|s|a|d)/g, '$1♭').replace(/([A-G]|^|\/|\()#/g, '$1♯');
