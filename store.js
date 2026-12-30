// The player's songs, sets, and settings: held in memory, saved to IndexedDB on every change.
import * as db from './db.js';
import { chordsIn } from './parse.js';
import { TOP_CAPO } from './music.js';

export const DEFAULTS = {
  size: 25, bright: 100, bar: true, columns: 'auto', numbers: false, invert: true,
  next: ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'], prev: ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'],
  lastBackup: 0, driveLink: '', driveKey: '', noteWhere: 'all', noteBy: 'type', finger: true, alts: true, rhythmAs: 'boxes',
  rhythms: [{ t: '1, 3 e', p: 'x---....xx--....', sig: '4/4' }, { t: '1, 3 &', p: 'x---....x-x-....', sig: '4/4' }, { t: '1 e, (3) e &', p: 'xx--.....xx-....', sig: '4/4' }],
  cues: [{ t: 'In', c: 'green' }, { t: 'Build', c: 'amber' }, { t: 'Big Chorus', c: 'orange' }, { t: 'Soft', c: 'blue' }, { t: 'Hold', c: 'teal' }, { t: 'Fade out', c: 'red' }, { t: 'Moog', c: 'pink' }, { t: 'Guitar', c: 'lime' }, { t: '↑ Octave', c: 'amber' }, { t: '↓ Octave', c: 'blue' }, { t: '⊘', c: 'red' }], cuesAdded: 3,
  tags: ['CCM', 'Gospel', 'Hymn', 'Fast', 'Medium', 'Slow', 'Spanish', 'Bilingual', 'Other language', 'Christmas', 'Response'], tagsAdded: 3,
};
export const state = { songs: new Map(), sets: new Map(), settings: { ...DEFAULTS } };
export const uid = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(36).padStart(2, '0')).join('');

const str = (v, max = 500) => typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '';
const arr = v => Array.isArray(v) ? v : [];
function cleanLine(l) {
  const note = str(l?.note), n = note ? { note } : {};
  if (l?.type === 'section') return { type: 'section', text: str(l.text), ...n };
  if (l?.type === 'chords') return { type: 'chords', items: arr(l.items).map(i => i?.c ? { c: str(i.c, 40), ...(i.unsure ? { unsure: true } : {}) } : { t: str(i?.t, 80) }), ...n };
  if (l?.type === 'lyric') {
    let text = str(l.text, 1000), last = -1; const chords = [];
    for (const c of arr(l.chords)) {
      if (!Number.isInteger(c?.pos) || c.pos <= last || c.pos > 1000) continue;
      last = c.pos; chords.push({ pos: c.pos, sym: str(c.sym, 40), ...(c.mark ? { mark: true } : {}), ...(c.unsure ? { unsure: true } : {}) });
    }
    return { type: 'lyric', text: text.padEnd(last + 1), chords, ...n };
  }
  return { type: 'gap' };
}
const cleanTags = list => [...new Set(arr(list).map(t => str(t, 30).trim()).filter(Boolean))].slice(0, 60);
// Everything that enters the library passes through here, including restored backups.
const cleanCapo = n => Number.isInteger(n) && n > 0 && n <= TOP_CAPO ? n : 0;
export const cleanSong = s => ({
  id: str(s.id, 60) || uid(), title: str(s.title).trim() || 'Untitled', artist: str(s.artist), key: str(s.key, 6), keyFound: !!s.keyFound,
  playKey: str(s.playKey, 6) || null, tempo: str(s.tempo, 10), time: str(s.time, 10), credits: arr(s.credits).map(c => str(c)), lines: arr(s.lines).map(cleanLine),
  topNote: str(s.topNote, 2000), hasText: !!s.hasText, original: !!s.original, sample: !!s.sample, scanned: !!s.scanned, reader: Number(s.reader) || 0, source: str(s.source, 200), capo: cleanCapo(s.capo), size: s.size >= 14 && s.size <= 48 ? Number(s.size) : null, cols: ['auto', '1', '2'].includes(s.cols) ? s.cols : null, added: Number(s.added) || Date.now(), tags: cleanTags(s.tags), notTags: cleanTags(s.notTags), ...cleanInk(s.ink),
});
// Drawings: at is the line they were made on, line what it said, w the word they're measured from; or pg, an original page. A highlight runs from word w to word to. See ink.js.
const isRhythm = r => typeof r?.p === 'string' && /^[xm.-]{4,64}$/.test(r.p);
const cleanInk = list => {
  const whole = (v, max) => Number.isInteger(v) && v >= 0 && v <= max, ink = [];
  for (const m of arr(list)) {
    const s = arr(m?.s).map(p => arr(p).slice(0, 8000)).filter(p => p.length > 1 && !(p.length % 2) && p.every(Number.isInteger));
    // A cue from the player's list, or a chord made to stand out (or, with on: false, told not to).
    if (whole(m?.at, 9999) && m.k === 'cue' && str(m.t).trim()) { ink.push({ at: m.at, line: str(m.line, 1100), k: 'cue', t: str(m.t, 40).trim(), c: str(m.c, 10) }); continue; }
    if (whole(m?.at, 9999) && m.k === 'hot' && whole(m.i, 999)) { ink.push({ at: m.at, line: str(m.line, 1100), k: 'hot', i: m.i, sym: str(m.sym, 40), on: !!m.on }); continue; }
    if (whole(m?.at, 9999) && m.k === 'beat' && isRhythm(m)) { ink.push({ at: m.at, line: str(m.line, 1100), k: 'beat', p: m.p, sig: str(m.sig, 5) }); continue; }
    const snapped = !s.length && m?.k === 'hl' && whole(m.at, 9999) && whole(m.w, 999) && whole(m.to, 999) && m.to >= m.w;
    if (snapped) { ink.push({ at: m.at, w: m.w, to: m.to, ...(['ch', 'all'].includes(m.r) ? { r: m.r } : {}), line: str(m.line, 1100), k: 'hl', c: str(m.c, 10) }); continue; }
    if (!s.length || !(whole(m.pg, 999) && m.pg || whole(m.at, 9999))) continue;
    ink.push({ ...(m.pg ? { pg: m.pg } : { at: m.at, w: whole(m.w, 999) ? m.w : 0, line: str(m.line, 1100) }), k: m.k === 'hl' ? 'hl' : 'pen', c: str(m.c, 10), s });
  }
  return ink.length ? { ink } : {};
};
// Notes for one set only live with the set, not the song: at is the line they were written on (-1 for the whole song) and line is what it said.
const cleanSetNotes = list => {
  const notes = arr(list).map(n => ({ at: Number.isInteger(n?.at) && n.at >= -1 ? n.at : -1, line: str(n?.line, 1100), note: str(n?.note, 2000) })).filter(n => n.note);
  return notes.length ? { notes } : {};
};
export const cleanSet = s => ({
  id: str(s.id, 60) || uid(), name: str(s.name) || 'Set list', date: /^\d{4}-\d\d-\d\d$/.test(s.date) ? s.date : '', last: str(s.last, 60),
  items: arr(s.items).filter(i => i?.songId).map(i => ({ id: str(i.id, 60) || uid(), songId: str(i.songId, 60), key: str(i.key, 6) || null, capo: cleanCapo(i.capo), ...cleanSetNotes(i.notes), ...cleanInk(i.ink) })),
});
function cleanSettings(s) {
  const out = { ...DEFAULTS };
  for (const k in DEFAULTS) if (typeof s?.[k] === typeof DEFAULTS[k] && Array.isArray(s[k]) === Array.isArray(DEFAULTS[k])) out[k] = s[k];
  out.cues = arr(out.cues).map(q => ({ t: str(q?.t, 40).trim(), c: str(q?.c, 10) })).filter(q => q.t).slice(0, 40);
  // Starter cues that came later are added once to a list saved before them.
  const later = [[2, ['Moog', 'Guitar', '⊘']], [3, ['↑ Octave', '↓ Octave']]].filter(([n]) => s && !(s.cuesAdded >= n)).flatMap(x => x[1]);
  for (const q of DEFAULTS.cues.filter(q => later.includes(q.t))) if (!out.cues.some(o => o.t.toLowerCase() === q.t.toLowerCase())) out.cues.push({ ...q });
  out.cuesAdded = DEFAULTS.cuesAdded; out.tags = cleanTags(out.tags);
  if (s && Array.isArray(s.tags) && !(s.tagsAdded >= 2)) {
    const lacks = t => !out.tags.some(o => o.toLowerCase() === t.toLowerCase());
    if (lacks('Other language')) out.tags.splice(out.tags.indexOf('Bilingual') + 1 || out.tags.length, 0, 'Other language');
    out.tags.push(...['Hymn', 'Christmas', 'Response'].filter(lacks));
  }
  if (s && !(s.tagsAdded >= 3) && out.tags.includes('Gospel') && out.tags.includes('Hymn')) { out.tags = out.tags.filter(t => t !== 'Hymn'); out.tags.splice(out.tags.indexOf('Gospel') + 1, 0, 'Hymn'); }
  out.tagsAdded = DEFAULTS.tagsAdded;
  out.rhythms = arr(out.rhythms).filter(isRhythm).map(r => ({ t: str(r.t, 40).trim(), p: r.p, sig: str(r.sig, 5) })).slice(0, 60);
  return out;
}

export async function load() {
  const [songs, sets, kv] = await Promise.all([db.all('songs'), db.all('sets'), db.get('kv', 'settings')]);
  state.songs = new Map(songs.map(s => [s.id, cleanSong(s)]));
  state.sets = new Map(sets.map(s => [s.id, cleanSet(s)]));
  state.settings = cleanSettings(kv);
}
export const saveSong = s => { state.songs.set(s.id, s); return db.put('songs', s); };
export const saveSet = s => { state.sets.set(s.id, s); return db.put('sets', s); };
export const saveSettings = () => db.put('kv', { id: 'settings', ...state.settings });
export const addSong = async (song, data) => {
  await db.batch([['put', 'songs', song], ...(data ? [['put', 'files', { id: song.id, data }]] : [])]);
  state.songs.set(song.id, song);
};
export async function deleteSong(id) {
  const sets = [...state.sets.values()].filter(s => s.items.some(i => i.songId === id)).map(s => ({ ...s, items: s.items.filter(i => i.songId !== id) }));
  await db.batch([['delete', 'songs', id], ['delete', 'files', id], ...sets.map(s => ['put', 'sets', s])]);
  state.songs.delete(id); for (const s of sets) state.sets.set(s.id, s);
}
export async function deleteSet(id) { await db.batch([['delete', 'sets', id]]); state.sets.delete(id); }

export const unsureCount = s => s.lines.reduce((n, l) => n + (l.chords || l.items || []).filter(c => c.unsure).length, 0);
export const noteCount = s => (s.topNote ? 1 : 0) + s.lines.filter(l => l.note).length + (s.ink?.length ? 1 : 0);
export const setNoteCount = item => (item.notes?.length || 0) + (item.ink?.length ? 1 : 0);
const same = l => l.type + '|' + (l.type === 'chords' ? chordsIn([l]).join(' ') : (l.text || '').replace(/[.\s]+/g, ' ').trim().toLowerCase());
export const lineMark = same;
// The line a drawing belongs to now. If its words were edited, it's the line most like it, so a drawing is never lost.
export function inkLine(m, s) {
  if (s.lines[m.at] && same(s.lines[m.at]) === m.line) return m.at;
  let best = -1, top = 0; const said = new Set((m.line || '').split(/[| ]+/));
  s.lines.forEach((l, i) => {
    if (l.type === 'gap') return;
    const now = same(l), has = now.split(/[| ]+/), like = now === m.line ? 2 : has.filter(w => said.has(w)).length / Math.max(has.length, said.size);
    const score = like - Math.min(Math.abs(i - m.at), 500) / 1000;
    if (like >= 0.5 && score > top) { top = score; best = i; }
  });
  if (best >= 0) return best;
  for (let i = Math.min(m.at, s.lines.length - 1); i >= 0; i--) if (s.lines[i].type !== 'gap') return i;
  return 0;
}
// Moves notes onto a newer version of the same chart by matching the line they were written on. Unmatched notes go to the top.
export function carryNotes(from, to) {
  const lost = [], used = new Set();
  from.lines.forEach((l, at) => {
    if (!l.note) return;
    const hits = to.lines.map((t, i) => i).filter(i => !used.has(i) && same(to.lines[i]) === same(l));
    if (!hits.length) return lost.push(l.note);
    const best = hits.reduce((a, b) => Math.abs(b - at) < Math.abs(a - at) ? b : a);
    used.add(best); to.lines[best].note = l.note;
  });
  to.topNote = [from.topNote, ...lost].filter(Boolean).join('\n');
}

// Finds where a set's own notes go in the song as it reads now. A note whose line is gone moves to the top instead of vanishing.
export function setNotes(item, s) {
  const lines = new Map(), top = [];
  for (const n of item?.notes || []) {
    if (n.at < 0) { top.push(n.note); continue; }
    const hits = s.lines.map((l, i) => i).filter(i => !lines.has(i) && same(s.lines[i]) === n.line);
    if (hits.length) lines.set(hits.reduce((a, b) => Math.abs(b - n.at) < Math.abs(a - n.at) ? b : a), n.note); else top.push(n.note);
  }
  return { top: top.join('\n'), lines };
}
export function writeSetNote(item, s, i, note) {
  const now = setNotes(item, s);
  if (i == null) now.top = note; else if (note) now.lines.set(i, note); else now.lines.delete(i);
  item.notes = [...(now.top ? [{ at: -1, line: '', note: now.top }] : []), ...[...now.lines].map(([at, n]) => ({ at, line: same(s.lines[at]), note: n }))];
  if (!item.notes.length) delete item.notes;
}

/* Backups */
const b64 = buf => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([buf])); });
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

export async function makeBackup() {
  const parts = [`{"app":"chord-charts","version":1,"made":${JSON.stringify(new Date().toISOString())},"settings":${JSON.stringify({ ...state.settings, driveKey: '' })},"sets":${JSON.stringify([...state.sets.values()])},"songs":${JSON.stringify([...state.songs.values()])},"files":{`];
  let first = true;
  for (const id of await db.keys('files')) {
    if (!state.songs.has(id)) continue;
    const f = await db.get('files', id);
    parts.push(`${first ? '' : ','}${JSON.stringify(id)}:"${await b64(f.data)}"`); first = false;
  }
  parts.push('}}');
  const d = new Date(), two = n => String(n).padStart(2, '0');
  return new File(parts, `Chord charts backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`, { type: 'application/json' });
}
export async function readBackup(file) {
  let b; try { b = JSON.parse(await file.text()); } catch { throw new Error("That file isn't a chart backup."); }
  if (b?.app !== 'chord-charts' || !Array.isArray(b.songs) || !Array.isArray(b.sets)) throw new Error("That file isn't a chart backup.");
  if (b.version > 1) throw new Error('That backup came from a newer version of the app. Update the app first.');
  return { songs: b.songs.map(cleanSong), sets: b.sets.map(cleanSet), files: b.files || {}, settings: cleanSettings(b.settings), made: b.made };
}
// Adds to what's here. A song or set that exists in both takes the backup's version.
export async function restore(b) {
  const files = b.songs.filter(s => typeof b.files[s.id] === 'string').map(s => ['put', 'files', { id: s.id, data: unb64(b.files[s.id]) }]);
  await db.batch([...b.songs.map(s => ['put', 'songs', s]), ...b.sets.map(s => ['put', 'sets', s]), ...files, ['put', 'kv', { id: 'settings', ...b.settings, driveKey: state.settings.driveKey }]]);
  await load();
}
