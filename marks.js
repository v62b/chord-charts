// Cues beside a line, and chords that stand out. Both are kept with the drawings, on the song or on its place in a set.
import { h } from './ui.js';
import { inkLine, lineMark } from './store.js';
import { alternates } from './alts.js';
import { rhythmEl } from './rhythm.js';

// Soft enough for a dark stage. The pill is a tint of its color, not the full thing.
export const CUE_COLORS = { green: '#6cdc97', teal: '#62d6ce', blue: '#7db1f8', pink: '#f194c8', red: '#f5857b', orange: '#f8a269', amber: '#f4cb6c', lime: '#bfde72', gray: '#c3bfd4' };
// ⊘ means "don't play here". It's drawn, so it's bold and the same size on every device.
export function stop() {
  const NS = 'http://www.w3.org/2000/svg', el = document.createElementNS(NS, 'svg'), ring = document.createElementNS(NS, 'circle'), bar = document.createElementNS(NS, 'path');
  el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('class', 'stop'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', "Don't play");
  for (const [k, v] of [['cx', 12], ['cy', 12], ['r', 9.5]]) ring.setAttribute(k, v);
  bar.setAttribute('d', 'M5.3 5.3 18.7 18.7'); el.append(ring, bar); return el;
}
// The octave arrows are drawn too, heavier than the ones in the font.
function arrow(up) {
  const NS = 'http://www.w3.org/2000/svg', el = document.createElementNS(NS, 'svg'), line = document.createElementNS(NS, 'path');
  el.setAttribute('viewBox', '0 0 20 24'); el.setAttribute('class', 'arrow'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', up ? 'Up' : 'Down');
  line.setAttribute('d', up ? 'M10 21V4M3 11l7-7.5 7 7.5' : 'M10 3v17M3 13l7 7.5 7-7.5'); el.append(line); return el;
}
export const cueEl = (q, tag = 'div') => h(tag, { class: 'cue', style: `--q:${CUE_COLORS[q.c] || CUE_COLORS.gray}` }, q.t.split(/([⊘🚫↑↓])/u).filter(t => t.trim()).map(t => /[⊘🚫]/u.test(t) ? stop() : /[↑↓]/.test(t) ? arrow(t === '↑') : h('span', null, t.trim())));

const chordsOf = l => l.type === 'lyric' ? l.chords.map(c => c.sym) : l.type === 'chords' ? l.items.filter(x => x.c).map(x => x.c) : [];
// Which chord a mark means now: the same one, or the nearest with its name if chords were added around it.
function chordAt(m, l) {
  const all = chordsOf(l);
  if (all[m.i] === m.sym) return m.i;
  const same = all.map((_, i) => i).filter(i => all[i] === m.sym);
  return same.length ? same.reduce((a, b) => Math.abs(b - m.i) < Math.abs(a - m.i) ? b : a) : m.i < all.length ? m.i : -1;
}
// { cues: line → cues, beats: line → rhythm, hot: line → chord → 'auto' | 'on' | 'off', tags: line → words for a heading }. Later homes win.
export function marksFor(song, homes, auto) {
  const alts = auto ? alternates(song.lines) : { chords: new Map(), tags: new Map() }, cues = new Map(), hot = new Map(), beats = new Map();
  const put = (at, i, v) => { if (!hot.has(at)) hot.set(at, new Map()); hot.get(at).set(i, v); };
  for (const [at, set] of alts.chords) for (const i of set) put(at, i, 'auto');
  for (const home of homes) for (const m of home.ink || []) {
    if (m.k !== 'cue' && m.k !== 'hot' && m.k !== 'beat') continue;
    const at = inkLine(m, song); if (!song.lines[at]) continue;
    if (m.k === 'beat') beats.set(at, m);
    else if (m.k === 'cue') { if (!cues.has(at)) cues.set(at, []); cues.get(at).push(m); }
    else { const i = chordAt(m, song.lines[at]); if (i >= 0) put(at, i, m.on ? 'on' : 'off'); }
  }
  return { cues, hot, beats, tags: alts.tags };
}
// What to expect at a line that's coming up: the cues on it (or on the line under it, for a heading with none), and whether to sit out.
// Sitting out carries on through a section until another cue.
export function opening(song, homes, at) {
  const { cues, beats } = marksFor(song, homes, false), none = q => /[⊘🚫]/u.test(q.t), here = cues.get(at) || (song.lines[at]?.type === 'section' && cues.get(at + 1)) || [];
  let rest = here.some(none);
  for (let i = at; !here.length && i >= 0; i--) { if (cues.has(i)) { rest = cues.get(i).some(none); break; } if (song.lines[i]?.type === 'section') break; }
  // The sign itself takes the chord's place, so only the words of a "⊘ till Chorus" are left here.
  return { rest, beat: rest ? null : beats.get(at) || null, cues: here.map(q => ({ ...q, t: q.t.replace(/[⊘🚫]/gu, '').trim() })).filter(q => q.t) };
}
// Puts the marks on lines that have just been built, before they're measured.
export function dress(box, marks, rhythmAs) {
  for (const el of box.children) {
    const at = Number(el.dataset.i), hot = marks.hot.get(at), cues = marks.cues.get(at), tag = marks.tags.get(at), beat = marks.beats.get(at);
    if (el.classList.contains('credit')) continue;
    if (hot) el.querySelectorAll('.ch, .c').forEach((c, i) => { const v = hot.get(i); if (v === 'on') c.classList.add('hot'); else if (v === 'auto') c.classList.add('alt'); });
    if (tag) el.append(h('span', { class: 'alt-tag' }, tag));
    if (cues) { el.classList.add('noted'); el[el.classList.contains('section') ? 'prepend' : 'append'](...cues.map(q => cueEl(q))); }   // a section's cues come before its name
    if (beat) { el.classList.add('noted'); const r = rhythmEl(beat, rhythmAs), body = el.querySelector('.body'); body ? body.after(r) : el.append(r); }
  }
}
// Tapping a line with a cue puts it there, or takes it off again. Returns false if it belongs to the other place and can't be changed from here.
export function toggleCue(home, homes, song, at, q) {
  const is = m => m.k === 'cue' && m.t === q.t && inkLine(m, song) === at, had = (home.ink || []).some(is);
  if (!had && homes.some(o => o !== home && o.ink?.some(is))) return false;
  home.ink = had ? home.ink.filter(m => !is(m)) : [...(home.ink || []), { at, line: lineMark(song.lines[at]), k: 'cue', t: q.t, c: q.c }];
  return true;
}
// One rhythm to a heading or line. Without a pattern, it's taken off.
export function setRhythm(home, song, at, p, sig) {
  const rest = (home.ink || []).filter(m => !(m.k === 'beat' && inkLine(m, song) === at));
  home.ink = p ? [...rest, { at, line: lineMark(song.lines[at]), k: 'beat', p, sig }] : rest;
}
// Tapping a chord makes it stand out, and tapping again puts it back. One the app marked by itself can also be turned off.
export function toggleChord(home, homes, song, at, i, auto) {
  const is = m => m.k === 'hot' && inkLine(m, song) === at && chordAt(m, song.lines[at]) === i;
  const look = hs => marksFor(song, hs, auto).hot.get(at)?.get(i) || 'off', now = look(homes), rest = (home.ink || []).filter(m => !is(m));
  const base = look(homes.map(o => o === home ? { ink: rest } : o)), round = base === 'auto' ? ['auto', 'on', 'off'] : base === 'on' ? ['on', 'off'] : ['off', 'on'];
  const next = round[(round.indexOf(now) + 1) % round.length];
  home.ink = next === base ? rest : [...rest, { at, line: lineMark(song.lines[at]), k: 'hot', i, sym: chordsOf(song.lines[at])[i], on: next === 'on' }];
}
