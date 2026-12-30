// The live view: one chart at a time, turned by pedal, swipe, or tap.
import { h, btn, sheet, toast, sheetOpen, seg } from './ui.js';
import { state, saveSong, saveSet, saveSettings, setNotes, writeSetNote } from './store.js';
import { transpose, toNumber, numberBar, stepKey, parseKey, MAJOR_KEYS, MINOR_KEYS, sameKey, pretty, shapesFor, openShape, capoIdeas, moveCapo, TOP_CAPO } from './music.js';
import { chordsIn } from './parse.js';
import { openPdf } from './pdf.js';
import { COLORS, drawInk, inkPad } from './ink.js';
import { CUE_COLORS, cueEl, marksFor, dress, stop, opening, toggleCue, toggleChord, setRhythm } from './marks.js';
import { meter, tidy, tapStep, fillWith, sayRhythm, rhythmEl, noteIcon, STEADY, steadyFor } from './rhythm.js';
import * as db from './db.js';

const root = document.getElementById('stage');
let S = null; // { set, items: [{ id, songId, key }], i, page, pages, original, noting, locked, pdf, onClose, edit }
let turnedAt = 0, wake = null, drawing = 0;

const song = (i = S.i) => state.songs.get(S.items[i]?.songId);
const curKey = (i = S.i) => { const it = S.items[i], s = song(i); return (it.key ?? (S.set ? null : s.playKey)) || s.key; };

// Where the key is kept, the capo is too: on the song, or on its place in a set.
const capoHome = (i = S.i) => S.set ? S.items[i] : song(i);
const curCapo = (i = S.i) => curKey(i) ? capoHome(i).capo || 0 : 0;
const shapeKey = (i = S.i) => shapesFor(curKey(i), curCapo(i));

export const stageOpen = () => !!S;
export const refreshStage = () => { if (S) stay(); };
export async function openStage({ set, songId, index = 0, onClose, edit }) {
  // Songs deleted since the set was made are skipped, so the numbering matches what's playable.
  const items = set ? set.items.filter(i => state.songs.has(i.songId)) : [{ id: 'single', songId, key: null }];
  if (!items.length) return toast('This set has no songs yet.');
  S = { set, items, i: Math.min(index, items.length - 1), page: 0, pages: [], original: false, noting: false, locked: false, pdf: null, onClose, edit };
  root.hidden = false;
  keepAwake();
  await show(0);
}
function closeStage() {
  const done = S.onClose; dropPdf(); S = null; root.hidden = true; root.replaceChildren();
  wake?.release().catch(() => {}); wake = null;
  done?.();
}
async function keepAwake() {
  if (!S || wake || document.visibilityState !== 'visible') return;
  try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); if (!S) { wake.release(); wake = null; } } catch { wake = null; }
}
document.addEventListener('visibilitychange', keepAwake);
const dropPdf = () => { S.pdf?.close(); S.pdf = null; };

const curSize = () => S?.layout?.size || state.settings.size;
function applyLook() {
  const b = state.settings.bright / 100, v = Math.round(255 * b);
  root.style.setProperty('--lyric', `${v}, ${v}, ${v}`);
  root.style.setProperty('--soft', String(Math.min(1, 0.25 + b * 0.75)));
  root.style.setProperty('--fs', curSize() + 'px');
}

/* ---------- Building a chart ---------- */

function chordEl(sym, from, to, cls = 'ch', unsure) {
  const el = h('span', { class: cls + (unsure ? ' unsure' : '') });
  const n = state.settings.numbers && toNumber(sym, from);
  if (!n) { el.textContent = pretty(transpose(sym, from, to)); return el; }
  const lead = /^m(?!aj)/.test(n.qual) ? 'm' : '', rest = n.qual.slice(lead.length);
  el.append(n.open + pretty(n.num) + lead);
  if (rest) el.append(h('sup', null, pretty(rest)));
  el.append((n.bass ? '/' + pretty(n.bass) : '') + n.close);
  return el;
}

function lineEl(l, i, from, to, setNote) {
  const el = h('div', { class: 'ln ' + l.type, 'data-i': i });
  if (l.type === 'gap') return el;
  const body = h('div', { class: 'body' });
  if (l.type === 'section') body.textContent = l.text;
  else if (l.type === 'chords') { body.classList.add('items'); for (const it of l.items) { body.append(it.c ? chordEl(it.c, from, to, 'c', it.unsure) : h('span', { class: 't' }, it.t), ' '); } }
  else {
    if (l.chords.length) body.classList.add('has');
    const at = new Map(l.chords.map(c => [c.pos, c]));
    // Lines may wrap between words but never inside one, so a chord can't leave its syllable.
    for (const m of l.text.matchAll(/^\s+|\S+\s*/g)) {
      const word = h('span', { class: 'w' }); let s = null;
      for (let p = m.index; p < m.index + m[0].length; p++) {
        const c = at.get(p);
        if (!s || c) { word.append(s = h('span', { class: 's' })); if (c) s.append(c.mark ? h('span', { class: 'ch mark' }, c.sym) : chordEl(c.sym, from, to, 'ch', c.unsure)); s.append(document.createTextNode('')); }
        s.lastChild.data += l.text[p];
      }
      body.append(word);
    }
  }
  el.append(body);
  for (const n of [l.note, setNote]) if (n) { el.classList.add('noted'); el.append(h('div', { class: 'nt' }, n)); }
  return el;
}

// Chords float above their letters. Where two would touch, open just enough space between them.
function spreadChords(box, size) {
  const gap = size * 0.22, fixes = [];
  for (const line of box.querySelectorAll('.has')) {
    let shift = 0, prev = null;
    const chs = line.querySelectorAll('.ch');
    chs.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      if (prev && Math.abs(prev.top - r.top) < 3) {
        const need = prev.right + shift + gap - (r.left + shift);
        if (need > 0) { fixes.push([c.parentNode, 'marginLeft', need]); shift += need; }
      } else shift = 0;
      if (i === chs.length - 1) fixes.push([c.parentNode, 'minWidth', r.width]);
      prev = r;
    });
  }
  for (const [el, p, v] of fixes) el.style[p] = v + 'px';
}

// The width of one column, for a page of one or two.
function colWidth(view, cols) {
  const padX = matchMedia('(max-width: 700px)').matches ? 16 : 32;
  return (view.clientWidth - padX * 2 - 44 * (cols - 1)) / cols;
}
// Lays every line out off screen to see how wide or tall it comes out.
function measure(view, size, width) {
  const s = song(), box = h('div', { class: 'measure', style: `width:${width}px` }), to = shapeKey(), own = setNotes(S.items[S.i], s).lines;
  root.style.setProperty('--fs', size + 'px');
  s.lines.forEach((l, i) => box.append(lineEl(l, i, s.key, to, own.get(i))));
  s.credits.forEach((c, i) => box.append(h('div', { class: 'ln credit', 'data-i': s.lines.length, style: i ? null : 'padding-top:14px' }, c)));
  dress(box, marksFor(s, inkHomes(), state.settings.alts), state.settings.rhythmAs);
  view.append(box);
  spreadChords(box, size);
  return box;
}
// The lyrics that should stay on one line. A long remark with no chords, such as "Repeat verse 1 a cappella", may wrap rather than shrink the song.
function sungLines(box) {
  const all = [...box.querySelectorAll('.ln.lyric .body')], sung = all.filter(b => b.classList.contains('has'));
  if (!sung.length) return all;
  const longest = Math.max(...sung.map(b => b.textContent.length));
  return all.filter(b => b.classList.contains('has') || b.textContent.length <= longest);
}
const MIN_SIZE = 14, MAX_SIZE = 48, READABLE = 17;
// Picks the text size and columns. A song without its own size shrinks from the usual one until no lyric needs a second line,
// and two columns are only used when they save a page turn and leave the words big enough to read from a stand.
function pickLayout(view) {
  const s = song(), st = state.settings, choice = s.cols || st.columns, asked = [s.id, s.size, choice, st.size, view.clientWidth].join();
  // The notes bar takes some height. That shouldn't send the chart into a different shape while someone is writing on it.
  if (S.noting && S.layout?.asked === asked) return S.layout;
  const box = measure(view, st.size, 20000), widest = Math.max(1, ...sungLines(box).map(b => b.getBoundingClientRect().width)); box.remove();
  const fits = cols => Math.floor((st.size * (colWidth(view, cols) - 2) / widest) * 2) / 2;
  const sized = cols => s.size || Math.max(cols === 2 ? MIN_SIZE : Math.min(st.size, 18), Math.min(st.size, fits(cols)));
  const onePage = () => { const one = measure(view, sized(1), colWidth(view, 1)), tall = one.scrollHeight; one.remove(); return tall <= view.clientHeight - 28; };
  const cols = choice !== 'auto' ? Number(choice) : view.clientWidth >= 1000 && fits(2) >= (s.size || Math.min(READABLE, st.size)) && !onePage() ? 2 : 1;
  return { cols, size: sized(cols), choice: view.clientWidth >= 1000, asked };
}
const wrapped = box => sungLines(box).filter(b => { const w = b.querySelectorAll('.w'); return w.length > 1 && w[w.length - 1].offsetTop > w[0].offsetTop + 3; }).length;

function paginate(view) {
  const { size, cols } = S.layout = pickLayout(view), box = measure(view, size, colWidth(view, cols)), colH = view.clientHeight - 28;
  S.wraps = wrapped(box);
  const els = [...box.children], hs = els.map(e => e.getBoundingClientRect().height);
  box.remove();
  const columns = [[]]; let used = 0;
  const type = i => els[i]?.classList;
  for (let i = 0; i < els.length; i++) {
    if (type(i).contains('gap') && (!columns.at(-1).length || type(i + 1)?.contains('section'))) continue;
    let need = hs[i], whole = need;
    if (type(i).contains('section')) {
      if (type(i + 1)) need += hs[i + 1];              // never strand a heading at the foot of a page
      for (let j = i + 1; j < els.length && !type(j).contains('section') && !type(j).contains('gap'); j++) whole += hs[j];
    }
    const keepWhole = whole > hs[i] && used + whole > colH && whole <= colH && used > colH * 0.6;
    if (columns.at(-1).length && (used + need > colH || keepWhole)) {
      columns.push([]); used = 0;
      if (type(i).contains('gap')) continue;
    }
    columns.at(-1).push(els[i]); used += hs[i];
  }
  const pages = [];
  for (let i = 0; i < columns.length; i += cols) {
    const el = h('div', { class: 'page' });
    for (let c = 0; c < cols; c++) el.append(h('div', { class: 'col' }, columns[i + c] || []));
    pages.push({ el, first: Number(columns[i][0]?.dataset.i ?? 0) });
  }
  return pages;
}

/* ---------- Drawing the screen ---------- */

// at: a page number, 'last', or { line } to stay near a line after a key or size change
async function show(at = S.page) {
  const run = ++drawing;
  await document.fonts.ready;
  if (!S || run !== drawing) return;
  applyLook();
  const s = song(), st = state.settings, key = curKey(), capo = curCapo(), shapes = shapeKey(), it = S.items[S.i];
  const original = S.original || !s.lines.length;
  root.classList.toggle('locked', S.locked); root.classList.toggle('noting', S.noting && !original && !sketching() && st.noteBy !== 'chord'); root.classList.toggle('picking', S.noting && !original && st.noteBy === 'chord');
  const facts = [capo && `Capo ${capo}, play ${pretty(shapes)} shapes`, S.set ? `Song ${S.i + 1} of ${S.items.length}` : null, s.tempo && `${s.tempo} bpm`, s.time, !sameKey(key, s.key) && s.key && `from ${pretty(s.key)}`].filter(Boolean).join('  ·  ');
  const view = h('div', { class: 'view' }), top = [s.topNote, setNotes(it, s).top].filter(Boolean).join('\n');
  const tools = S.locked ? { disabled: true } : {};
  root.replaceChildren(
    h('div', { class: 'shead' },
      btn('‹', closeStage, { class: 'back', 'aria-label': 'Close chart', ...tools }),
      h('div', { class: 't' }, h('h1', null, s.title), h('div', null, facts || s.artist || ' ')),
      btn('−', () => shiftKey(-1), { class: 'step', 'aria-label': 'Down a half step', ...tools }),
      btn(key ? 'Key of ' + pretty(key) : 'Set key', pickKey, { class: 'go', ...tools }),
      btn('+', () => shiftKey(1), { class: 'step', 'aria-label': 'Up a half step', ...tools }),
      btn(capo ? `Capo ${capo}` : 'Capo', pickCapo, { 'aria-pressed': String(!!capo), ...tools }),
      btn('Numbers', () => { st.numbers = !st.numbers; saveSettings(); stay(); }, { 'aria-pressed': String(st.numbers), ...tools }),
      btn('Notes', () => { S.noting = !S.noting; if (tool === 'erase') tool = 'pen'; stay(); }, { 'aria-pressed': String(S.noting), ...tools }),
      btn('⋯', more, { 'aria-label': 'More', ...tools })),
    ...(st.bar && key ? [h('div', { class: 'nbar', 'aria-label': 'Number bar' }, numberBar(shapes).map(b => h('span', { class: b.extra ? 'extra' : null }, h('i', null, pretty(b.num)), pretty(b.chord))))] : []),
    ...(S.noting ? [sketching() ? inkBar() : marking() ? markBar(original) : h('div', { class: 'hint' }, noteBy(), h('span', null, original ? 'Typed notes on an original page go at the top of the song.' : 'Tap a line to add a note.'), btn(top ? 'Edit song note' : 'Add song note', () => editNote(null)), btn('Done', () => { S.noting = false; stay(); }))] : []),
    ...(top ? [h('div', { class: 'topnote', style: 'white-space:pre-line' }, top)] : []),
    ...(original && s.lines.length && !sameKey(shapes, s.key) ? [h('div', { class: 'hint' }, h('span', null, `This is the original page, still in ${pretty(s.key)}. Your ${capo ? `${pretty(shapes)} shapes for capo ${capo} show` : `key of ${pretty(key)} shows`} on the chart.`))] : []),
    view,
    h('div', { class: 'sfoot' },
      S.locked ? holdToUnlock() : btn('Lock', () => { S.locked = true; S.noting = false; stay(); toast('Locked, so stray taps do nothing. Swipes and the pedal still turn pages.'); }, { 'aria-label': 'Stage lock' }),
      s.original && s.lines.length ? btn(original ? 'Back to chart' : 'Original', () => { S.original = !S.original; S.noting = false; show(0); }, { 'aria-pressed': String(original), ...tools }) : null,
      h('span', { class: 'pg' }),
      h('div', { class: 'next' })),
  );
  wireTouch(view); wireInk(view);
  if (original) {
    if (!S.pdf) {
      const f = await db.get('files', s.id).catch(() => null);
      if (!S || run !== drawing) return;
      try { if (!f) throw 0; const pdf = await openPdf(f.data); if (!S || run !== drawing) return pdf.close(); S.pdf = pdf; }
      catch { if (S && run === drawing) { S.pages = [{ el: h('div', { class: 'page pdf' }, h('p', { class: 'empty' }, "This song's original PDF can't be opened. Import it again from the Import tab.")), first: 0 }]; place(0); } return; }
    }
    S.pages = Array.from({ length: S.pdf.pages }, (_, i) => ({ el: h('div', { class: 'page pdf' }), first: 0, n: i + 1 }));
  } else S.pages = paginate(view);
  place(at === 'last' ? S.pages.length - 1 : typeof at === 'object' ? Math.max(0, S.pages.findLastIndex(p => p.first <= at.line)) : Math.min(at, S.pages.length - 1));
}
const stay = () => show(S.original || !song().lines.length ? S.page : { line: S.pages[S.page]?.first ?? 0 });

// What's after this page: the chord to land on, so it's under the fingers before the page turns.
function comingUp(n) {
  const page = S.pages[n + 1]?.el, chord = page?.querySelector('.ch:not(.mark), .c');
  if (page) {
    const top = page.querySelector('.ln:not(.gap)'), { rest, cues, beat } = top && !top.classList.contains('credit') ? opening(song(), inkHomes(), Number(top.dataset.i)) : { cues: [] };
    if (!chord && !rest && !cues.length && !beat) return [];
    return [h('span', { class: 'what' }, 'Next page', top?.classList.contains('section') ? h('b', null, top.querySelector('.body').textContent) : null), ...cues.map(q => cueEl(q, 'span')), beat && rhythmEl(beat, state.settings.rhythmAs), rest ? h('span', { class: 'land rest' }, stop()) : chord && h('span', { class: 'land' + (chord.matches('.hot, .alt') ? ' alt' : '') }, ...[...chord.childNodes].map(c => c.cloneNode(true)))].filter(Boolean);
  }
  if (!S.set) return [];
  const s = song(S.i + 1);
  if (!s) return ['Last song'];
  const key = curKey(S.i + 1), capo = curCapo(S.i + 1);
  const { rest, cues, beat } = opening(s, inkHomes(S.i + 1), s.lines.findIndex(l => l.type !== 'gap'));
  const first = s.lines.flatMap(l => l.type === 'chords' ? l.items.map(i => i.c) : (l.chords || []).filter(c => !c.mark).map(c => c.sym)).find(Boolean);
  return [h('span', { class: 'what' }, 'Next song', h('b', null, s.title + (key ? ` in ${pretty(key)}` : '') + (capo ? `, capo ${capo}` : ''))), ...cues.map(q => cueEl(q, 'span')), beat && rhythmEl(beat, state.settings.rhythmAs), rest ? h('span', { class: 'land rest' }, stop()) : first ? chordEl(first, s.key, shapeKey(S.i + 1), 'land') : null].filter(Boolean);
}
function place(n) {
  S.page = n;
  const view = root.querySelector('.view'), p = S.pages[n];
  view.replaceChildren(p.el);
  showInk();
  for (const b of root.querySelectorAll('.flip')) b.hidden = S.pages.length < 2;
  root.querySelector('.next').replaceChildren(...comingUp(n));
  root.querySelector('.pg').textContent = S.pages.length > 1 ? `Page ${n + 1} of ${S.pages.length}` : '';
  if (p.n) { drawPage(p, view); if (S.pages[n + 1]) drawPage(S.pages[n + 1], view); }
}
async function drawPage(p, view) {
  if (p.el.querySelector('canvas') || p.busy) return;
  p.busy = true;
  try { const c = await S.pdf.draw(p.n, view.clientWidth - 16, view.clientHeight - 16); if (state.settings.invert) c.classList.add('inv'); p.el.replaceChildren(c); if (S && S.pages[S.page] === p) showInk(); } catch { p.busy = false; }
}

export function turn(by) {
  if (!S || sheetOpen()) return;
  const now = performance.now();
  if (now - turnedAt < 180) return;   // worn pedal switches can fire twice
  turnedAt = now;
  const n = S.page + by;
  if (n >= 0 && n < S.pages.length) return place(n);
  if (!song(S.i + by) || !S.items[S.i + by]) return;
  dropPdf(); S.i += by; S.original = false; S.noting = false; S.undo = [];
  if (S.set) { S.set.last = S.items[S.i].id; saveSet(S.set).catch(() => {}); }
  show(by > 0 ? 0 : 'last');
}

/* ---------- Keys, notes, options ---------- */

async function setKey(k) {
  const s = song(), it = S.items[S.i], home = capoHome(), had = curCapo();
  if (had) {
    home.capo = moveCapo(had, curKey(), k);
    if (home.capo !== had) toast(home.capo ? `Move the capo to fret ${home.capo} and play ${pretty(shapesFor(k, home.capo))} shapes.` : `Take the capo off and play in ${pretty(k)}.`);
  }
  try {
    if (!s.key) { s.key = k; await saveSong(s); }
    else if (S.set) { it.key = sameKey(k, s.key) ? null : k; await saveSet(S.set); }
    else { s.playKey = sameKey(k, s.key) ? null : k; await saveSong(s); }
  } catch { toast("The key changed here, but it couldn't be saved."); }
  stay();
}
function shiftKey(by) { const k = curKey(); k ? setKey(stepKey(k, by)) : pickKey(); }
export function keySheet(title, current, original, pick) {
  const minor = parseKey(current || original)?.minor;
  sheet(title, close => {
    const grid = h('div', { class: 'keys' });
    const fill = m => grid.replaceChildren(...(m ? MINOR_KEYS : MAJOR_KEYS).map(k => btn(pretty(k), () => { close(); pick(k); }, { class: sameKey(k, current) ? 'on' : null })));
    fill(minor);
    return [original ? h('p', null, `The chart is written in ${pretty(original)}.`) : [h('p', null, 'What key is this chart written in?'), h('div', { style: 'margin-bottom:14px' }, seg([[false, 'Major'], [true, 'Minor']], !!minor, fill))], grid,
      h('div', { class: 'btns' }, original && !sameKey(original, current) ? btn(`Back to ${pretty(original)}`, () => { close(); pick(original); }, { class: 'left' }) : null, btn('Cancel', close))];
  });
}
const pickKey = () => keySheet(song().key ? 'Play it in' : 'Set the key', curKey(), song().key, setKey);

// The song sounds the same with a capo on. What changes is the shapes, so every choice says which ones it gives.
function pickCapo() {
  const key = curKey();
  if (!key) return pickKey();
  sheet('Capo', close => {
    const pick = async n => { close(); capoHome().capo = n; try { await (S.set ? saveSet(S.set) : saveSong(song())); } catch { toast("The capo changed here, but it couldn't be saved."); } stay(); };
    const choice = n => btn('', () => pick(n), { class: [n === curCapo() && 'on', openShape(shapesFor(key, n)) && 'easy'].filter(Boolean).join(' ') || null, 'aria-label': n ? `Capo ${n}, ${shapesFor(key, n)} shapes` : 'No capo' });
    const grid = h('div', { class: 'keys capo' }, Array.from({ length: TOP_CAPO + 1 }, (_, n) => { const b = choice(n); b.append(h('b', null, pretty(shapesFor(key, n))), h('small', null, n ? `Capo ${n}` : 'No capo')); return b; }));
    const s = song(), ideas = capoIdeas(chordsIn(s.lines), s.key, key);
    const why = i => !i.hard.length ? 'Every chord is open' : i.hard.length > 3 ? `${i.hard.length} barre chords` : `Barre chord${i.hard.length > 1 ? 's' : ''}: ${i.hard.map(pretty).join(', ')}`;
    const best = h('div', { class: 'ideas' }, ideas.map(i => btn('', () => pick(i.capo), { class: i.capo === curCapo() ? 'on' : null, 'aria-label': `Suggested: capo ${i.capo}, ${i.shapes} shapes` })));
    ideas.forEach((i, n) => best.children[n].append(h('b', null, `Capo ${i.capo}, ${pretty(i.shapes)} shapes`), h('small', null, why(i))));
    return [h('p', null, `The song still sounds in ${pretty(key)}. The chart shows the shapes to play.`),
      ideas.length ? [h('p', { class: 'lab' }, 'Easiest for this song'), best, h('p', { class: 'lab' }, 'Every fret')] : h('p', null, 'This song is already easy to play without a capo.'), grid, h('div', { class: 'btns' }, btn('Cancel', close))];
  });
}

// In a set, a note can go on the song everywhere or on this set only.
function editNote(i) {
  const s = song(), it = S.items[S.i], set = S.set, own = set ? setNotes(it, s) : null;
  const old = { all: (i == null ? s.topNote : s.lines[i].note) || '', set: own ? (i == null ? own.top : own.lines.get(i)) || '' : '' }, draft = { ...old };
  let where = old.set ? 'set' : old.all || !set || state.settings.noteWhere !== 'set' ? 'all' : 'set';
  sheet(i == null ? 'Note for the whole song' : 'Note for this line', close => {
    const input = h(i == null ? 'textarea' : 'input', { value: draft[where], maxlength: 500, autofocus: true, placeholder: 'light, roots only', 'aria-label': 'Note', autocomplete: 'off', enterkeyhint: 'done', style: i == null ? 'min-height:120px' : null });
    const about = h('p', { class: 'about' }), del = btn('Delete note', () => { input.value = ''; save(); }, { class: 'danger left' });
    const explain = () => {
      const moved = where === 'set' && old.all && !draft.all;
      about.textContent = moved ? 'This moves the note here and takes it off the song everywhere else.' : where === 'all' && old.set && !draft.set ? 'This moves the note onto the song itself, so it shows in every set.' : where === 'set' ? `Only shows in ${set.name}.` : 'Shows in the library and in every set with this song.';
      del.hidden = !old[where];
    };
    // Switching takes what's typed along, unless there's already a note in the other place.
    const choose = to => {
      if (to === where) return;
      draft[where] = input.value.trim();
      if (!draft[to]) { draft[to] = draft[where]; draft[where] = ''; }
      where = to; input.value = draft[to]; explain(); input.focus();
    };
    const save = async () => {
      close(); draft[where] = input.value.trim();
      try {
        if (draft.set !== old.set) { writeSetNote(it, s, i, draft.set); await saveSet(set); }
        if (draft.all !== old.all) { if (i == null) s.topNote = draft.all; else if (draft.all) s.lines[i].note = draft.all; else delete s.lines[i].note; await saveSong(s); }
        if (set && draft[where] && state.settings.noteWhere !== where) { state.settings.noteWhere = where; await saveSettings(); }
      } catch { toast("That note couldn't be saved. Your iPad's storage may be full."); }
      if (S) stay();
    };
    if (i != null) input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    explain();
    return [input, set ? h('div', { class: 'where' }, seg([['all', 'Everywhere'], ['set', 'This set only']], where, choose), about) : null, h('div', { class: 'btns' }, del, btn('Cancel', close), btn('Save', save, { class: 'go' }))];
  });
}

/* ---------- Drawing ---------- */

let tool = 'pen', color = 'yellow';
const sketching = () => !!S?.noting && state.settings.noteBy === 'draw';
const noteBy = () => seg([['type', 'Type'], ['cue', 'Cues'], ['chord', 'Chords'], ['beat', 'Rhythm'], ['draw', 'Draw']], state.settings.noteBy, v => { state.settings.noteBy = v; saveSettings().catch(() => {}); stay(); });
// With Pencil in hand, fingers and palms turn pages instead of leaving marks.
const inkTakes = e => sketching() && (e.pointerType !== 'touch' || state.settings.finger);
const inkHome = () => S.set && state.settings.noteWhere === 'set' ? S.items[S.i] : song();
const inkHomes = (i = S.i) => S.set ? [song(i), S.items[i]] : [song(i)];
function showInk() { const p = S.pages[S.page]; if (p?.el.isConnected) drawInk(p, inkHomes(), song(), curSize()); }
function keepInk(home) {
  if (!home.ink?.length) delete home.ink;
  (home === song() ? saveSong(home) : saveSet(S.set)).catch(() => toast("That drawing couldn't be saved. Your iPad's storage may be full."));
  if (marking()) return stay();
  showInk(); const u = root.querySelector('.undo'); if (u) u.disabled = !S.undo?.length;
}
function wireInk(view) {
  view.addEventListener('pointerdown', e => {
    if (!sketching() || e.pointerType !== 'pen' || !state.settings.finger || S.penSeen) return;
    S.penSeen = true; state.settings.finger = false; saveSettings().catch(() => {});
    root.querySelector('.finger')?.setAttribute('aria-pressed', 'false');
    toast('Pencil draws and fingers swipe between pages. Tap Finger to draw with a finger too.');
  }, true);
  inkPad(view, inkTakes, () => ({ on: sketching(), page: S.pages[S.page], song: song(), em: curSize(), tool, color, home: inkHome(), homes: inkHomes(),
    saved(home, before) { (S.undo ||= []).push({ home, before }); keepInk(home); },
    missed: () => toast('Drag the highlighter over some words or chords.'),
    blocked: () => toast(inkHome() === song() ? 'That was drawn for this set only. Switch to This set to erase it.' : 'That drawing shows everywhere. Switch to Everywhere to erase it.') }));
}
/* Cues and chords: tap to place, tap again to take off. */
let cueAt = 0;
const marking = () => !!S?.noting && ['cue', 'chord', 'beat'].includes(state.settings.noteBy);
const undoBtn = () => btn('Undo', () => { const u = S.undo?.pop(); if (!u) return; u.home.ink = u.before; keepInk(u.home); }, { class: 'undo', disabled: !S.undo?.length });
const whereSeg = () => S.set ? seg([['all', 'Everywhere'], ['set', 'This set']], state.settings.noteWhere === 'set' ? 'set' : 'all', v => { state.settings.noteWhere = v; saveSettings().catch(() => {}); }) : null;
const doneBtn = () => btn('Done', () => { S.noting = false; stay(); });
function markBar(original) {
  const st = state.settings, bar = (...kids) => h('div', { class: 'hint inkbar' }, noteBy(), ...kids.filter(Boolean), undoBtn(), whereSeg(), h('span', { class: 'fill' }), doneBtn());
  if (original) return bar(h('span', null, 'Go back to the chart to use this.'));
  if (st.noteBy === 'chord') return bar(h('span', { class: 'say' }, 'Tap a chord to make it stand out.'));
  if (st.noteBy === 'beat') {
    const picks = h('div', { class: 'cues rpicks' }), draw = () => picks.replaceChildren(...STEADY.map(([n, , t]) => { const b = btn('', () => { beatPick = n; draw(); }, { 'aria-label': t, 'aria-pressed': String(beatPick === n) }); b.append(noteIcon(n, true), h('span', null, t)); return b; }),
      btn('Custom', () => { beatPick = 0; draw(); }, { 'aria-pressed': String(!beatPick) }));
    draw();
    return bar(picks, h('span', { class: 'say' }, 'Pick one, then tap a section.'), rhythmSeg());
  }
  const list = h('div', { class: 'cues' }), fill = () => list.replaceChildren(...st.cues.map((q, i) => { const b = cueEl(q, 'button'); b.type = 'button'; b.setAttribute('aria-pressed', String(i === cueAt)); b.addEventListener('click', () => { cueAt = i; fill(); }); return b; }), btn('Edit list', editCues));
  if (cueAt >= st.cues.length) cueAt = 0;
  fill();
  return bar(list, h('span', { class: 'say' }, st.cues.length ? 'Pick one, then tap a line.' : 'Your list is empty.'));
}
function placeMark(x, y) {
  const page = S.pages[S.page].el, s = song(), home = inkHome(), before = home.ink || [], st = state.settings;
  const done = () => { (S.undo ||= []).push({ home, before }); keepInk(home); };
  if (st.noteBy === 'cue') {
    const ln = document.elementFromPoint(x, y)?.closest('.ln[data-i]:not(.credit):not(.gap)'), q = st.cues[cueAt];
    if (!ln || !q || !page.contains(ln)) return;
    if (!toggleCue(home, inkHomes(), s, Number(ln.dataset.i), q)) return toast(home === s ? 'That cue is on this set only. Switch to This set to remove it.' : 'That cue shows everywhere. Switch to Everywhere to remove it.');
    return done();
  }
  if (st.noteBy === 'beat') {
    const ln = document.elementFromPoint(x, y)?.closest('.ln[data-i]:not(.credit):not(.gap)');
    if (!ln || !page.contains(ln)) return;
    // Anywhere in a section counts as the section. A chart with no headings keeps the rhythm on the line itself.
    const i = Number(ln.dataset.i), head = s.lines.findLastIndex((l, j) => j <= i && l.type === 'section');
    if (!beatPick) return editRhythm(head < 0 ? i : head);
    const at = head < 0 ? i : head, sig = songSig(s), p = steadyFor(beatPick, sig), own = marksFor(s, [home], false).beats.get(at);
    setRhythm(home, s, at, own?.p === p ? null : p, sig);
    return done();
  }
  let best = null;
  for (const ln of page.querySelectorAll('.ln[data-i]:not(.credit)')) ln.querySelectorAll('.ch, .c').forEach((c, i) => {
    if (c.classList.contains('mark')) return;
    const r = c.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < curSize() && (!best || d < best.d)) best = { d, i, at: Number(ln.dataset.i) };
  });
  if (!best) return;
  toggleChord(home, inkHomes(), s, best.at, best.i, st.alts); done();
}
const rhythmSeg = () => seg([['boxes', 'Boxes'], ['notes', 'Notes']], state.settings.rhythmAs, v => { state.settings.rhythmAs = v; saveSettings().catch(() => {}); if (S) stay(); });
let noteLen = 2, beatPick = 2; // beatPick 0 is a rhythm of your own
const songSig = s => /^\d+\/\d+$/.test(s.time) ? s.time : '4/4';
function editRhythm(at) {
  const s = song(), st = state.settings, home = inkHome(), homes = inkHomes(), now = marksFor(s, homes, false).beats.get(at), own = marksFor(s, [home], false).beats.get(at), l = s.lines[at];
  let sig = now?.sig || songSig(s), p = now ? tidy(now.p, sig) : '.'.repeat(meter(sig).bar), dot = false, mute = false;
  const empty = () => !/[xm]/.test(p), len = () => dot && noteLen > 1 && noteLen < 16 ? noteLen * 1.5 : noteLen, kind = () => mute ? 'm' : 'x';
  sheet(l.type === 'section' ? `Rhythm for ${l.text}` : 'Rhythm for this line', close => {
    const look = h('div', { class: 'rlook' }), pad = h('div', { class: 'rpad' }), picks = h('div', { class: 'rlens' }), saved = h('div', { class: 'rsaved' }), name = h('input', { maxlength: 40, placeholder: 'Name, if you want to reuse it', 'aria-label': 'Name', autocomplete: 'off' });
    const sigs = [...new Set([sig, '4/4', '3/4', '6/8'])], bars = () => p.length / meter(sig).bar;
    const change = v => { p = v; draw(); };
    const drawPicks = () => picks.replaceChildren(
      ...[[16, 'Whole'], [8, 'Half'], [4, 'Quarter'], [2, '8th'], [1, '16th']].map(([n, t]) => { const b = btn('', () => { noteLen = n; drawPicks(); }, { 'aria-label': t, 'aria-pressed': String(noteLen === n) }); b.append(noteIcon(n), h('span', null, t)); return b; }),
      btn('Dotted', () => { dot = !dot; drawPicks(); }, { 'aria-pressed': String(dot && len() !== noteLen), disabled: noteLen === 1 || noteLen === 16 }),
      btn('Muted', () => { mute = !mute; drawPicks(); }, { 'aria-pressed': String(mute) }));
    const draw = () => {
      const m = meter(sig), on = c => c === 'x' || c === 'm';
      look.replaceChildren(rhythmEl({ p, sig }, 'full'));
      pad.replaceChildren(...Array.from({ length: bars() }, (_, b) => { let i = b * m.bar; return h('div', { class: 'rrow' }, m.groups.map(g => h('div', { class: 'rgroup', style: `flex-grow:${g}` }, Array.from({ length: g }, () => { const k = i++, c = p[k]; return btn(m.count(k % m.bar), () => change(tapStep(p, k, len(), kind())), { class: 'rs' + (on(c) ? ' on' : '') + (c === 'm' ? ' mu' : c === '-' ? ' ho' : ''), 'aria-label': `${bars() > 1 ? `Bar ${b + 1}, ` : ''}beat ${m.count(k % m.bar)}, box ${k + 1}`, 'aria-pressed': String(on(c)) }); })))); }));
      twice.textContent = bars() > 1 ? 'Back to one bar' : 'Add a second bar';
      clear.disabled = empty(); keep.disabled = empty();
      const fits = st.rhythms.filter(r => meter(r.sig).groups.join() === m.groups.join());
      saved.replaceChildren(...fits.map(r => { const b = btn('', () => { change(tidy(r.p, sig)); }, { class: 'rpick', 'aria-label': `Use ${r.t}` }); b.append(h('span', null, r.t), rhythmEl(r, st.rhythmAs)); return h('div', null, b, btn('✕', () => { st.rhythms = st.rhythms.filter(o => o !== r); saveSettings().catch(() => {}); draw(); }, { class: 'quiet', 'aria-label': `Remove ${r.t}` })); }));
    };
    const twice = btn('', () => { const n = meter(sig).bar; change(bars() > 1 ? tidy(p.slice(0, n), sig) : p + p); });
    const clear = btn('Clear', () => change('.'.repeat(p.length))), keep = btn('Save to list', () => {
      const t = name.value.trim() || sayRhythm(p, sig), i = st.rhythms.findIndex(r => r.t.toLowerCase() === t.toLowerCase());
      if (i < 0) st.rhythms.unshift({ t, p, sig }); else st.rhythms[i] = { t, p, sig };
      saveSettings().then(() => toast(`Saved “${t}” to your rhythms.`), () => toast("That rhythm couldn't be saved. Your iPad's storage may be full.")); name.value = ''; name.blur(); draw();
    });
    const put = v => { close(); if (!S || v === undefined) return; const before = home.ink || []; setRhythm(home, s, at, v, sig); (S.undo ||= []).push({ home, before }); keepInk(home); };
    drawPicks(); draw();
    return [h('p', null, 'Pick a length, then tap where it lands. Tap the same note again to take it away.'), picks, pad, look,
      h('div', { class: 'rtools' }, seg(sigs.map(v => [v, v]), sig, v => { sig = v; change(tidy(p.slice(0, meter(v).bar * 2), v)); }), btn('Fill the bar', () => change(tidy(fillWith(p.length, len(), kind()), sig))), twice, clear),
      h('div', { class: 'lab' }, 'Your rhythms'), saved, h('div', { class: 'rname' }, name, keep),
      h('div', { class: 'btns' }, own ? btn('Remove', () => put(null), { class: 'danger left' }) : null, btn('Cancel', close), btn('Done', () => put(empty() ? (own ? null : undefined) : p), { class: 'go' }))];
  }, { wide: true });
}
function editCues() {
  const st = state.settings, names = Object.keys(CUE_COLORS), rows = st.cues.map(q => ({ ...q, was: q }));
  sheet('Your cues', close => {
    const list = h('div', { class: 'cue-list' });
    const row = r => {
      const input = h('input', { value: r.t, maxlength: 40, placeholder: 'Cue', 'aria-label': 'Cue', autocomplete: 'off', oninput: () => { r.t = input.value; } });
      const dots = h('div', { class: 'dots' }), fill = () => dots.replaceChildren(...names.map(n => btn('', () => { r.c = n; fill(); }, { class: 'dot', style: `--c:${CUE_COLORS[n]}`, 'aria-label': n, 'aria-pressed': String(r.c === n) })));
      fill();
      return h('div', { class: 'cue-row' }, input, dots, btn('↑', () => { const i = rows.indexOf(r); if (i > 0) { rows.splice(i - 1, 0, ...rows.splice(i, 1)); draw(); } }, { class: 'quiet up', disabled: rows[0] === r, 'aria-label': `Move ${r.t || 'cue'} up` }), btn('✕', () => { rows.splice(rows.indexOf(r), 1); draw(); }, { class: 'quiet', 'aria-label': `Remove ${r.t || 'cue'}` }));
    };
    const draw = () => list.replaceChildren(...rows.map(row));
    draw();
    const save = async () => {
      const kept = rows.map(r => ({ ...r, t: r.t.trim() })).filter(r => r.t); close();
      st.cues = kept.map(({ t, c }) => ({ t, c })); cueAt = 0;
      // A cue that was renamed or recolored changes everywhere it's already been placed.
      const turned = new Map(kept.filter(r => r.was && (r.was.t !== r.t || r.was.c !== r.c)).map(r => [r.was.t, r]));
      const fix = o => { let hit = false; if (o.ink) o.ink = o.ink.map(m => { const r = m.k === 'cue' && turned.get(m.t); if (!r) return m; hit = true; return { ...m, t: r.t, c: r.c }; }); return hit; };
      try {
        await saveSettings();
        if (turned.size) { S.undo = []; for (const s of state.songs.values()) if (fix(s)) await saveSong(s); for (const set of state.sets.values()) if (set.items.map(fix).some(Boolean)) await saveSet(set); }
      } catch { toast("Your cues couldn't be saved. Your iPad's storage may be full."); }
      if (S) stay();
    };
    return [h('p', null, 'Changing a cue also changes it where you\'ve already placed it. Removing one leaves those alone. ⊘ means don\'t play, ↑ and ↓ draw an arrow, and you can put words after it.'), list,
      h('div', { class: 'btns' }, btn('Add a cue', () => { rows.push({ t: '', c: names[rows.length % names.length] }); draw(); list.lastElementChild.querySelector('input').focus(); }, { class: 'left' }), btn('Cancel', close), btn('Save', save, { class: 'go' }))];
  });
}

function inkBar() {
  const st = state.settings, pens = h('div', { class: 'pens' });
  const fill = () => pens.replaceChildren(
    ...Object.entries(COLORS).map(([name, c]) => btn('', () => { color = name; if (tool === 'erase') tool = 'pen'; fill(); }, { class: 'dot', style: `--c:${c}`, 'aria-label': name[0].toUpperCase() + name.slice(1), 'aria-pressed': String(tool !== 'erase' && color === name) })),
    ...[['pen', 'Pen'], ['hl', 'Highlight'], ['erase', 'Eraser']].map(([t, name]) => btn(name, () => { tool = t; fill(); }, { 'aria-pressed': String(tool === t) })));
  fill();
  return h('div', { class: 'hint inkbar' }, noteBy(), pens,
    undoBtn(),
    btn('Finger', e => { st.finger = !st.finger; S.penSeen = true; saveSettings().catch(() => {}); e.currentTarget.setAttribute('aria-pressed', String(st.finger)); toast(st.finger ? 'A finger draws.' : 'Only Apple Pencil draws. Swipe with a finger to turn the page.'); }, { class: 'finger', 'aria-pressed': String(st.finger) }),
    whereSeg(),
    h('span', { class: 'fill' }),
    btn('‹', () => S.page > 0 && turn(-1), { class: 'flip', 'aria-label': 'Previous page' }), btn('›', () => S.page < S.pages.length - 1 && turn(1), { class: 'flip', 'aria-label': 'Next page' }),
    doneBtn());
}

export function lookControls(changed) {
  const st = state.settings, set = (k, v) => { st[k] = v; saveSettings().catch(() => {}); changed(); };
  return [
    S ? songSize(changed) : sizeSlider('Biggest text size', () => st.size, v => { st.size = v; }, () => saveSettings().catch(() => {})).el,
    h('div', { class: 'set-line' }, h('span', null, 'Brightness'), h('input', { type: 'range', min: 25, max: 100, step: 5, value: st.bright, 'aria-label': 'Brightness', oninput: e => { st.bright = Number(e.target.value); applyLook(); }, onchange: () => saveSettings().catch(() => {}) })),
    S ? null : h('div', { class: 'set-line' }, h('span', null, 'Columns'), seg([['auto', 'Auto'], ['1', '1'], ['2', '2']], st.columns, v => set('columns', v))),
    h('div', { class: 'set-line' }, h('span', null, 'Number bar'), seg([[true, 'Show'], [false, 'Hide']], st.bar, v => set('bar', v))),
    h('div', { class: 'set-line' }, h('span', null, 'Mark changed chords'), seg([[true, 'On'], [false, 'Off']], st.alts, v => set('alts', v))),
    h('div', { class: 'set-line' }, h('span', null, 'Rhythms'), seg([['boxes', 'Boxes'], ['notes', 'Notes']], st.rhythmAs, v => set('rhythmAs', v))),
    h('div', { class: 'set-line' }, h('span', null, 'Original pages'), seg([[true, 'Dark'], [false, 'White']], st.invert, v => set('invert', v))),
  ];
}
function sizeSlider(label, get, put, keep) {
  const num = h('b', { class: 'num' }), bar = h('input', { type: 'range', min: MIN_SIZE, max: MAX_SIZE, step: 0.5, 'aria-label': 'Text size', oninput: () => { put(Number(bar.value)); num.textContent = get(); }, onchange: () => keep() });
  const sync = () => { bar.value = get(); num.textContent = get(); };
  const bump = d => { put(Math.max(MIN_SIZE, Math.min(MAX_SIZE, get() + d))); sync(); keep(); };
  sync();
  return { sync, el: h('div', { class: 'set-line size' }, h('span', null, label), h('div', { class: 'slide' }, btn('A−', () => bump(-0.5), { 'aria-label': 'Smaller' }), bar, btn('A+', () => bump(0.5), { 'aria-label': 'Larger' }), num)) };
}
// On stage the slider sets this song's own size, and the chart follows the finger.
function songSize(changed) {
  const s = song(), st = state.settings, about = h('p', { class: 'about' });
  let busy = false, again = false;
  const tell = () => { if (S) about.textContent = S.original || !s.lines.length ? '' : S.wraps ? `${S.wraps} lyric line${S.wraps > 1 ? 's' : ''} too long to fit.` : s.size ? 'Every lyric fits on one line.' : 'Sized so every lyric fits on one line.'; };
  const draw = async () => { if (busy) { again = true; return; } busy = true; do { again = false; await changed(); } while (again); busy = false; tell(); };
  const keep = () => saveSong(s).catch(() => toast("That couldn't be saved. Your iPad's storage may be full."));
  const slider = sizeSlider('Text size, this song', curSize, v => { if ((s.cols || st.columns) === 'auto' && S.layout.choice) { s.cols = String(S.layout.cols); columns(); } s.size = S.layout.size = v; draw(); }, keep);
  const pick = h('div', { class: 'set-line' }), columns = () => pick.replaceChildren(h('span', null, 'Columns, this song'), seg([['auto', 'Auto'], ['1', '1'], ['2', '2']], s.cols || st.columns, async v => { s.cols = v; keep(); await draw(); slider.sync(); }));
  columns();
  const fit = btn('Fit lines', async () => { s.size = null; keep(); await draw(); slider.sync(); }, { disabled: S.original || !s.lines.length });
  tell();
  return [slider.el, h('div', { class: 'fit' }, about, fit), pick];
}
function more() {
  sheet('Stage look', close => [lookControls(stay), h('div', { class: 'btns' },
    btn('Edit arrangement', () => { close(); S.edit(song(), () => { if (S) stay(); }, shapeKey()); }, { class: 'left' }), btn('Done', close, { class: 'go' }))], { low: true });
}

function holdToUnlock() {
  let t; const b = btn(h('span', null, 'Locked. Hold to unlock'), null, { class: 'unlock', 'aria-pressed': 'true' });
  const stop = () => { clearTimeout(t); b.classList.remove('holding'); };
  b.addEventListener('pointerdown', e => {
    stop(); b.setPointerCapture?.(e.pointerId); b.classList.add('holding');   // a finger that drifts while holding still counts
    t = setTimeout(() => { b.classList.remove('holding'); if (!S) return; S.locked = false; stay(); toast('Unlocked'); }, 600);
  });
  b.addEventListener('pointerup', () => { if (b.classList.contains('holding')) sayLocked(); stop(); });
  b.addEventListener('pointercancel', stop);
  // Keeps iPadOS from starting its own long-press, and from "clicking" the Lock button that takes this one's place.
  b.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  b.addEventListener('contextmenu', e => e.preventDefault());
  return b;
}
// Tapping a dimmed button says why nothing happened, and points at the way out.
function sayLocked() {
  toast('The screen is locked. Press and hold the button at the bottom left to unlock it.');
  const b = root.querySelector('.unlock');
  if (b) { b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); }
}
root.addEventListener('click', e => { if (S?.locked && e.target.closest('.shead, .sfoot') && !e.target.closest('.unlock')) sayLocked(); }, true);

/* ---------- Turning pages ---------- */

function wireTouch(view) {
  let start = null;
  view.addEventListener('pointerdown', e => { if (e.isPrimary && !inkTakes(e)) start = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId }; });
  view.addEventListener('pointercancel', () => { start = null; });
  view.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, held = e.timeStamp - start.t; start = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) return turn(dx < 0 ? 1 : -1);
    if (Math.hypot(dx, dy) > 12 || held > 600) return;
    if (sketching()) return;
    if (marking()) return placeMark(e.clientX, e.clientY);
    if (S.noting) { const ln = document.elementFromPoint(e.clientX, e.clientY)?.closest('.ln[data-i]:not(.credit):not(.gap)'); if (ln) setTimeout(() => editNote(Number(ln.dataset.i))); return; }
    if (S.locked) return;             // with the lock on, only a swipe or the pedal turns pages
    const x = (e.clientX - view.getBoundingClientRect().left) / view.clientWidth;
    if (x > 0.7) turn(1); else if (x < 0.3) turn(-1);
  });
}
addEventListener('keydown', e => {
  if (!S || sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  const by = state.settings.next.includes(e.key) ? 1 : state.settings.prev.includes(e.key) ? -1 : 0;
  if (!by) return;
  e.preventDefault();
  document.activeElement?.blur?.();
  if (!e.repeat) turn(by);
});
// A focused button would also "click" when a pedal sends Space, so give focus back after every tap.
root.addEventListener('click', () => { if (!sheetOpen()) document.activeElement?.blur?.(); });
let resizing;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (S) { stay(); } }, 150); });
