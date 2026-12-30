import { h, btn, sheet, toast, confirmSheet } from './ui.js';
import * as store from './store.js';
import { state, saveSong, saveSet, saveSettings, uid, noteCount, setNoteCount, unsureCount } from './store.js';
import * as db from './db.js';
import { readChart, stopReader, openPdf, READER, PICTURES } from './pdf.js';
import { driveId, driveKeyIn, listDrive, getDrive, DriveError } from './drive.js';
import { parseText, toText } from './parse.js';
import { MAJOR_KEYS, MINOR_KEYS, sameKey, pretty, parseKey, shapesFor, moveCapo } from './music.js';
import { tagsOf, toggleTag, hasTags, IDEAS } from './tags.js';
import { openEditor } from './editor.js';
import { openStage, stageOpen, refreshStage, keySheet, lookControls } from './stage.js';

const root = document.getElementById('app');
const APP = self.APP;
const isHome = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let tab = 'sets', openSet = null, editing = false, query = '', picked = new Set(), imports = [], importing = '', newVersion = null, persisted = false, backup = null, driveNote = '';

const songs = () => [...state.songs.values()].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
const fail = what => e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'This iPad is out of storage space.' : what); };
const go = (t, extra) => { tab = t; openSet = null; editing = false; extra?.(); render(); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const niceDate = d => d ? new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric' }) : '';

/* ---------- Offline check: looks at what is really saved, not at what should be ---------- */

async function appSaved() {
  try {
    if (!navigator.serviceWorker?.controller) return false;
    // While an update is waiting, the running copy is the older cache, so accept any cache that is complete.
    for (const name of await caches.keys()) {
      if (!name.startsWith('charts-')) continue;
      const c = await caches.open(name);
      const hits = await Promise.all(APP.assets.map(a => c.match(a)));
      if (hits.every(Boolean)) return true;
    }
  } catch { /* storage blocked */ }
  return false;
}
async function checkSet(set) {
  const [saved, songKeys, fileKeys] = await Promise.all([appSaved(), db.keys('songs'), db.keys('files')]);
  const have = new Set(songKeys), files = new Set(fileKeys);
  const missing = set.items.filter(i => { const s = state.songs.get(i.songId); return !s || !have.has(s.id) || (s.original && !files.has(s.id)) || (!s.lines.length && !files.has(s.id)); });
  if (missing.length) return ['bad', `Not ready. ${missing.map(i => state.songs.get(i.songId)?.title || 'A deleted song').join(', ')} can't be opened offline.`];
  if (!saved) return ['', 'The app is still saving itself to this iPad. Stay on Wi-Fi for a moment, then close and reopen it.'];
  if (!set.items.length) return ['', 'Add songs to get this set ready.'];
  return ['ok', `✓ Ready for offline. ${set.items.length === 1 ? 'The chart is' : `All ${set.items.length} charts are`} on this iPad.`];
}

/* ---------- Screens ---------- */

function render() {
  if (stageOpen()) return;
  const keep = root.querySelector('.screen')?.scrollTop || 0, was = root.dataset.at, at = tab + (openSet || '');
  const body = tab === 'sets' ? (state.sets.get(openSet) ? setScreen(state.sets.get(openSet)) : setsScreen()) : tab === 'library' ? libraryScreen() : tab === 'import' ? importScreen() : settingsScreen();
  const screen = h('main', { class: 'screen' }, banners(), body);
  root.replaceChildren(screen, h('nav', { class: 'tabs' }, [['sets', 'Set lists'], ['library', 'Library'], ['import', 'Import'], ['settings', 'Settings']].map(([t, label]) => btn(label, () => go(t), { 'aria-current': t === tab ? 'page' : null }))));
  root.dataset.at = at;
  if (was === at) screen.scrollTop = keep;
}
function banners() {
  const out = [];
  if (newVersion) out.push(h('div', { class: 'banner' }, h('p', null, 'A new version of the app is ready.'), btn('Update now', () => { newVersion.postMessage('use-new-version'); }, { class: 'go' })));
  if (isApple && !isHome) out.push(h('div', { class: 'banner' }, h('p', null, h('b', null, 'Put this on your Home Screen before you add charts. '), 'Tap the Share button in Safari, then Add to Home Screen, and open it from the new icon. Charts added here in Safari stay in Safari.')));
  const pics = importing ? [] : pictures().filter(s => !imports.some(r => r.id === s.id));
  if (pics.length && ['library', 'import'].includes(tab)) out.push(h('div', { class: 'banner' }, h('p', null, `${plural(pics.length, 'song')} in your library ${pics.length === 1 ? 'is a picture of a page' : 'are pictures of pages'}. The app can read ${pics.length === 1 ? 'it' : 'them'} and rebuild ${pics.length === 1 ? 'it as a chart' : 'them as charts'}.`), btn('Rebuild now', () => rebuildPictures(pictures()), { class: 'go' })));
  const old = importing ? [] : outdated();
  if (old.length && ['library', 'import'].includes(tab)) out.push(h('div', { class: 'banner' }, h('p', null, `The app reads charts much better now. ${plural(old.length, 'chart')} in your library ${old.length === 1 ? 'was' : 'were'} read the old way.`),
    btn('Read again', () => confirmSheet(`Read ${plural(old.length, 'chart')} again?`, 'Each chart is rebuilt from its original PDF, which replaces any chord or word fixes you made to it by hand. Your notes, keys and set lists stay.', 'Read again', () => rebuildPictures(old)), { class: 'go' }),
    btn('Keep as they are', async () => { try { for (const s of old) { s.reader = READER; await saveSong(s); } } catch (e) { fail("That couldn't be saved.")(e); } render(); })));
  return out;
}

function setsScreen() {
  const sets = [...state.sets.values()].sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || a.name.localeCompare(b.name));
  return [
    h('div', { class: 'top' }, h('div', null, h('h1', null, 'Set lists')), btn('New set', () => setDetails(null), { class: 'go' })),
    sets.length ? h('div', { class: 'list' }, sets.map(s => h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => { openSet = s.id; editing = false; render(); } }, h('b', null, s.name), h('span', { class: 'sub' }, [niceDate(s.date), plural(s.items.length, 'song')].filter(Boolean).join(' · '))))))
      : h('div', { class: 'empty' }, state.songs.size ? 'No set lists yet. Make one for your next service.' : 'Nothing here yet. Import your chart PDFs, or load five sample hymns to try the app first.',
        h('div', null, state.songs.size ? null : [btn('Import charts', () => go('import'), { class: 'go' }), btn('Load sample hymns', loadSamples)])),
  ];
}

function setScreen(set) {
  const status = h('p', { class: 'status' }, 'Checking what is saved…');
  checkSet(set).then(([c, t]) => { status.className = 'status ' + c; status.textContent = t; }, () => { status.textContent = "Couldn't check what is saved on this iPad."; });
  const list = h('div', { class: 'list' }, set.items.map((it, i) => {
    const s = state.songs.get(it.songId);
    if (!s) return null;
    const key = it.key || s.key;
    const info = [s.tempo && `${s.tempo} bpm`, noteCount(s) + setNoteCount(it) > 0 && plural(noteCount(s) + setNoteCount(it), 'note'), it.key && s.key && !sameKey(it.key, s.key) && `key changed from ${pretty(s.key)}`, it.capo && key && `capo ${it.capo}, ${pretty(shapesFor(key, it.capo))} shapes`].filter(Boolean).join(' · ');
    const row = h('div', { class: 'row' + (set.last === it.id && !editing ? ' last' : '') },
      h('span', { class: 'n' }, String(i + 1)),
      h('button', { class: 'main', onclick: () => play(set, i) }, h('b', null, s.title), h('span', { class: 'sub' }, info || s.artist)),
      btn(key ? pretty(key) : 'Key', () => keySheet(s.key ? 'Play it in' : 'Set the key', key, s.key, async k => { try { if (s.key) { it.capo = moveCapo(it.capo, key, k); it.key = sameKey(k, s.key) ? null : k; await saveSet(set); } else { s.key = k; await saveSong(s); } } catch (e) { fail("That key couldn't be saved.")(e); } render(); }), { class: 'chip', 'aria-label': `Key of ${key || 'not set'}, change` }),
      editing ? [btn('Remove', () => { set.items = set.items.filter(x => x !== it); saveSet(set).catch(fail("That change couldn't be saved.")); render(); }, { class: 'quiet danger' }), h('button', { type: 'button', class: 'handle', 'aria-label': `Move ${s.title}. Drag, or use the up and down arrow keys.`, onpointerdown: e => drag(e, row, list, set), onkeydown: e => { const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (by) { e.preventDefault(); move(set, set.items.indexOf(it), set.items.indexOf(it) + by); render(); root.querySelectorAll('.handle')[set.items.indexOf(it)]?.focus(); } } }, '≡')] : null);
    row.item = it;
    return row;
  }));
  return [
    btn('‹ Set lists', () => { openSet = null; render(); }, { class: 'quiet', style: 'margin:0 0 6px -10px;display:block' }),
    h('div', { class: 'top' }, h('div', null, h('h1', null, set.name), h('div', { class: 'sub' }, [niceDate(set.date), plural(set.items.length, 'song')].filter(Boolean).join(' · '))),
      btn(editing ? 'Done' : 'Edit', () => { editing = !editing; render(); }), editing ? btn('Details', () => setDetails(set)) : btn('Start set', () => play(set, 0), { class: 'go', disabled: !set.items.length })),
    status, list,
    h('div', { class: 'btns', style: 'margin-top:20px' }, btn('Add songs', () => addSongs(set), { class: set.items.length ? null : 'go' })),
  ];
}
function play(set, index) {
  const items = set.items.filter(i => state.songs.has(i.songId)), it = items[index] || items[0];
  if (it) { set.last = it.id; saveSet(set).catch(() => {}); }
  openStage({ set, index, onClose: render, edit: editChart }).catch(fail("That chart couldn't be opened."));
}
function move(set, from, to) {
  if (to < 0 || to >= set.items.length || from === to) return;
  set.items.splice(to, 0, ...set.items.splice(from, 1));
  saveSet(set).catch(fail("The new order couldn't be saved."));
}
function drag(e, row, list, set) {
  e.preventDefault();
  const handle = e.currentTarget; let y0 = e.clientY;
  handle.setPointerCapture(e.pointerId); row.classList.add('drag');
  const onMove = ev => {
    const dy = ev.clientY - y0, up = row.previousElementSibling, down = row.nextElementSibling;
    row.style.transform = `translateY(${dy}px)`;
    // The row trades places with a neighbour once it's more than halfway across it.
    if (up && dy < -up.offsetHeight / 2) { y0 -= up.offsetHeight; up.before(row); } else if (down && dy > down.offsetHeight / 2) { y0 += down.offsetHeight; down.after(row); } else return;
    row.style.transform = `translateY(${ev.clientY - y0}px)`;
    if (!handle.hasPointerCapture(ev.pointerId)) try { handle.setPointerCapture(ev.pointerId); } catch { /* pointer already lifted */ }
  };
  const end = () => {
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    set.items = [...list.children].map(r => r.item); saveSet(set).catch(fail("The new order couldn't be saved.")); render();
  };
  addEventListener('pointermove', onMove); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
function setDetails(set) {
  sheet(set ? 'Set details' : 'New set', close => {
    const name = h('input', { value: set?.name || '', placeholder: 'Sunday morning', maxlength: 100, autocomplete: 'off', autofocus: !set }), date = h('input', { type: 'date', value: set?.date || '' });
    const save = async () => {
      const s = set || { id: uid(), items: [], last: '' };
      s.name = name.value.trim() || 'Set list'; s.date = date.value;
      try { await saveSet(s); } catch (e) { return fail("The set couldn't be saved.")(e); }
      close(); tab = 'sets'; openSet = s.id; render(); if (!set && state.songs.size) addSongs(s);
    };
    return [h('label', null, 'Name', name), h('label', null, 'Date (optional)', date), h('div', { class: 'btns' },
      set ? btn('Delete set', () => confirmSheet(`Delete ${set.name}?`, 'The charts stay in your library.', 'Delete set', async () => { close(); await store.deleteSet(set.id).catch(fail("The set couldn't be deleted.")); openSet = null; render(); }), { class: 'danger left' }) : null,
      btn('Cancel', close), btn('Save', save, { class: 'go' }))];
  });
}
function addSongs(set) {
  sheet('Add songs', close => {
    const chosen = [], want = new Set(), list = h('div', { class: 'pick' }), done = btn('Add', async () => { set.items.push(...chosen.map(id => ({ id: uid(), songId: id, key: null }))); close(); await saveSet(set).catch(fail("Those songs couldn't be saved to the set.")); render(); }, { class: 'go', disabled: true });
    const fill = q => list.replaceChildren(...songs().filter(s => match(s, q) && hasTags(s, want)).map(s => {
      const n = h('span', { class: 'n' }, chosen.includes(s.id) ? String(chosen.indexOf(s.id) + 1) : '');
      return h('button', { class: 'row', type: 'button', 'aria-pressed': String(chosen.includes(s.id)), onclick: () => { const at = chosen.indexOf(s.id); at < 0 ? chosen.push(s.id) : chosen.splice(at, 1); done.disabled = !chosen.length; done.textContent = chosen.length ? `Add ${plural(chosen.length, 'song')}` : 'Add'; const top = list.scrollTop; fill(search.value); list.scrollTop = top; } }, n, h('b', null, s.title), h('span', { class: 'sub' }, pretty(s.key)));
    }));
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search your library', 'aria-label': 'Search your library', oninput: () => fill(search.value) });
    fill('');
    return [state.songs.size ? h('p', null, 'Tap songs in the order you play them.') : h('p', null, 'Your library is empty. Import some charts first.'), state.songs.size ? tagBar(want, () => fill(search.value)) : null, search, list, h('div', { class: 'btns' }, btn('Cancel', close), done)];
  });
}

// Tags to tap, most useful right above a search box.
function tagBar(on, changed, single, editable) {
  const bar = h('div', { class: 'tagbar', role: 'group', 'aria-label': 'Tags' });
  const draw = () => bar.replaceChildren(...state.settings.tags.map(t => btn(t, () => { const had = on.has(t); if (single) on.clear(); had && !single ? on.delete(t) : on.add(t); draw(); changed(); }, { class: 'tag', 'aria-pressed': String(on.has(t)) })), ...(editable ? [btn('Edit tags', editTags, { class: 'tag edit' })] : []));
  draw(); return bar;
}
// Puts one tag on many songs: pick the tag, then tap the songs.
function tagSongs() {
  sheet('Tag songs', close => {
    const on = new Set(state.settings.tags.slice(0, 1)), list = h('div', { class: 'pick' });
    const search = h('input', { type: 'search', class: 'search', placeholder: 'Search your library', 'aria-label': 'Search songs to tag', oninput: () => fill() });
    const fill = () => { const [t] = on, top = list.scrollTop; list.replaceChildren(...(t ? songs().filter(s => match(s, search.value)).map(s => { const has = tagsOf(s).includes(t); return h('button', { class: 'row', type: 'button', 'aria-pressed': String(has), onclick: () => { toggleTag(s, t); saveSong(s).catch(fail("That tag couldn't be saved.")); fill(); } }, h('span', { class: 'n' }, has ? '✓' : ''), h('b', null, s.title), h('span', { class: 'sub' }, tagsOf(s).filter(o => o !== t).join(', '))); }) : [])); list.scrollTop = top; };
    fill();
    return [h('p', null, 'Pick a tag, then tap the songs it fits.'), tagBar(on, fill, true), search, list, h('div', { class: 'btns' }, btn('Edit tags', () => { close(); editTags(); }, { class: 'left' }), btn('Done', () => { close(); render(); }, { class: 'go' }))];
  });
}
function editTags() {
  const st = state.settings, rows = st.tags.map(t => ({ t, was: t }));
  sheet('Your tags', close => {
    const list = h('div', { class: 'cue-list' }), ideas = h('div', { class: 'tagbar' });
    const add = t => { rows.push({ t }); draw(); if (!t) list.lastElementChild.querySelector('input').focus(); };
    const draw = () => {
      list.replaceChildren(...rows.map(r => { const input = h('input', { value: r.t, maxlength: 30, placeholder: 'Tag', 'aria-label': 'Tag', autocomplete: 'off', oninput: () => { r.t = input.value; } }); return h('div', { class: 'cue-row' }, input, btn('↑', () => { const i = rows.indexOf(r); if (i > 0) { rows.splice(i - 1, 0, ...rows.splice(i, 1)); draw(); } }, { class: 'quiet up', disabled: rows[0] === r, 'aria-label': `Move ${r.t || 'tag'} up` }), btn('✕', () => { rows.splice(rows.indexOf(r), 1); draw(); }, { class: 'quiet', 'aria-label': `Remove ${r.t || 'tag'}` })); }));
      ideas.replaceChildren(...IDEAS.filter(t => !rows.some(r => r.t.trim().toLowerCase() === t.toLowerCase())).map(t => btn('+ ' + t, () => add(t), { class: 'tag' })));
    };
    draw();
    const save = async () => {
      const kept = rows.map(r => ({ ...r, t: r.t.trim() })).filter((r, i, all) => r.t && all.findIndex(o => o.t.toLowerCase() === r.t.toLowerCase()) === i), renamed = new Map(kept.filter(r => r.was && r.was !== r.t).map(r => [r.was, r.t]));
      try {
        // A renamed tag keeps its songs, including ones it was filled in on.
        for (const s of renamed.size ? songs() : []) { const now = tagsOf(s).filter(t => renamed.has(t)); if (now.length) { s.tags = [...new Set([...(s.tags || []).filter(t => !renamed.has(t)), ...now.map(t => renamed.get(t))])]; await saveSong(s); } }
        st.tags = kept.map(r => r.t); await saveSettings();
      } catch (e) { fail("Your tags couldn't be saved.")(e); }
      picked.clear(); close(); render();
    };
    return [h('p', null, 'Add your own, or use the arrows to change the order. Renaming a tag keeps its songs.'), list, ideas, h('div', { class: 'btns' }, btn('Add a tag', () => add(''), { class: 'left' }), btn('Cancel', close), btn('Save', save, { class: 'go' }))];
  });
}

const match = (s, q) => { const t = (s.title + ' ' + s.artist).toLowerCase(); return q.toLowerCase().split(/\s+/).every(w => t.includes(w)); };
function libraryScreen() {
  const list = h('div', { class: 'list' });
  const fill = () => {
    const found = songs().filter(s => match(s, query) && hasTags(s, picked));
    list.replaceChildren(...(found.length ? found.map(s => h('div', { class: 'row' },
      h('button', { class: 'main', onclick: () => openStage({ songId: s.id, onClose: render, edit: editChart }).catch(fail("That chart couldn't be opened.")) }, h('b', null, s.title), h('span', { class: 'sub' }, [s.artist, s.tempo && `${s.tempo} bpm`, noteCount(s) && plural(noteCount(s), 'note'), s.capo && `capo ${s.capo}`, !s.lines.length && 'original pages only', unsureCount(s) && `${plural(unsureCount(s), 'chord')} to check`].filter(Boolean).join(' · ')), tagsOf(s).length ? h('span', { class: 'tags' }, tagsOf(s).map(t => h('i', null, t))) : null),
      h('span', { class: 'sub', style: 'font-size:21px;font-weight:600;color:#cbbdff' }, pretty(s.playKey || s.key)), btn('Edit', () => editSong(s), { class: 'quiet' })))
      : [h('div', { class: 'empty' }, state.songs.size ? (picked.size ? 'No songs have those tags' + (query ? ' and match that search.' : '.') : 'No songs match that search.') : ['Your library is empty.', h('div', null, btn('Import charts', () => go('import'), { class: 'go' }), btn('Load sample hymns', loadSamples))])]));
  };
  fill();
  return [
    h('div', { class: 'top' }, h('div', null, h('h1', null, 'Library'), h('div', { class: 'sub' }, plural(state.songs.size, 'song'))), state.songs.size ? btn('Tag songs', tagSongs) : null, btn('Import', () => go('import'), { class: 'go' })),
    state.songs.size ? tagBar(picked, fill, false, true) : null,
    state.songs.size ? h('input', { type: 'search', class: 'search', placeholder: 'Search title or writer', 'aria-label': 'Search your library', value: query, oninput: e => { query = e.target.value; fill(); } }) : null, list,
  ];
}

const keySelect = v => h('select', null, h('option', { value: '' }, 'Not set'), [...MAJOR_KEYS, ...MINOR_KEYS].map(k => h('option', { value: k, selected: sameKey(k, v) }, pretty(k))));
function editSong(s) {
  sheet('Song details', close => {
    const f = { title: h('input', { value: s.title, maxlength: 200 }), artist: h('input', { value: s.artist, maxlength: 200 }), key: keySelect(s.key), tempo: h('input', { value: s.tempo, inputmode: 'numeric', maxlength: 4 }), time: h('input', { value: s.time, maxlength: 6, placeholder: '4/4' }) };
    const had = new Set(tagsOf(s)), on = new Set(had);
    return [h('label', null, 'Title', f.title), h('label', null, 'Writer or artist', f.artist), h('label', null, 'Key the chart is written in', f.key), h('label', null, 'Tempo (bpm)', f.tempo), h('label', null, 'Time signature', f.time),
      h('div', { class: 'lab' }, 'Tags'), tagBar(on, () => {}),
      h('div', { class: 'btns' },
        btn('Delete song', () => confirmSheet(`Delete ${s.title}?`, 'This removes the chart, its PDF, and its notes from this iPad, and takes it out of your set lists.', 'Delete song', async () => { close(); await store.deleteSong(s.id).catch(fail("The song couldn't be deleted.")); render(); }), { class: 'danger left' }),
        btn('Edit arrangement', () => { close(); editChart(s, render); }), btn('Cancel', close),
        btn('Save', async () => { s.title = f.title.value.trim() || 'Untitled'; s.artist = f.artist.value.trim(); if (!sameKey(f.key.value, s.key)) { s.key = f.key.value; s.keyFound = true; } s.tempo = f.tempo.value.trim(); s.time = f.time.value.trim(); for (const t of state.settings.tags) if (on.has(t) !== had.has(t) && on.has(t) !== tagsOf(s).includes(t)) toggleTag(s, t); await saveSong(s).catch(fail("Those details couldn't be saved.")); close(); render(); }, { class: 'go' }))];
  });
}
async function saveLines(s, lines) {
  const next = { ...s, lines: store.cleanSong({ lines }).lines };
  await saveSong(next); Object.assign(s, next); state.songs.set(s.id, s);
}
function editChart(s, done, key) {
  openEditor(s, {
    key: key || s.playKey || s.key,
    onSave: async lines => { await saveLines(s, lines); done?.(); },
    onWords: () => editWords(s, done),
    openPages: s.original ? async () => openPdf((await db.get('files', s.id)).data) : null,
    fromPdf: async () => { const f = await db.get('files', s.id), fresh = { lines: (await readChart(f.data)).lines, topNote: '' }; stopReader(); store.carryNotes({ ...s, topNote: '' }, fresh); return fresh.lines; },
  });
}
function editWords(s, done) {
  sheet(`Edit ${s.title}`, close => {
    const start = toText(s.lines), t = h('textarea', { value: start, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', 'aria-label': 'Chart text' });
    return [h('p', null, `Put each chord in brackets right before its syllable, like A[G]mazing [C]grace. Write chords in ${s.key ? pretty(s.key) : 'the original key'}. A line such as Verse 1 or Chorus becomes a heading.`), t,
      h('div', { class: 'btns' }, btn('Cancel', () => { if (t.value === start) close(); else confirmSheet('Discard your changes?', 'The chart goes back to how it was.', 'Discard', close); }), btn('Save chart', async () => {
        const next = { ...s, lines: parseText(t.value).lines, topNote: '' };
        store.carryNotes(s, next); Object.assign(s, next);
        try { await saveSong(s); } catch (e) { return fail("The chart couldn't be saved.")(e); }
        close(); done?.();
      }, { class: 'go' }))];
  }, { big: true });
}

/* ---------- Import ---------- */

function importScreen() {
  const file = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, hidden: true, onchange: e => { const fs = [...e.target.files]; e.target.value = ''; importFiles(fs); } });
  return [
    h('div', { class: 'top' }, h('div', null, h('h1', null, 'Import')), file, btn('Choose PDFs', () => file.click(), { class: 'go', disabled: !!importing })),
    h('p', { class: 'status' }, importing || 'Pick one or more chart PDFs from Files. They stay on this iPad and are never uploaded. Pictures and scans are read and rebuilt as charts, right here.'),
    importing && stopper ? h('div', { class: 'btns', style: 'justify-content:flex-start' }, btn('Stop', () => stopper?.abort())) : null,
    imports.length ? h('div', { class: 'list' }, imports.map(r => {
      const s = state.songs.get(r.id);
      if (!s) return r.error ? h('div', { class: 'row' }, h('div', { class: 'main' }, h('b', null, r.name), h('span', { class: 'sub', style: 'color:var(--bad)' }, r.error))) : null;
      const old = r.dup && state.songs.get(r.dup);
      const check = unsureCount(s);
      const note = r.failed && s.lines.length ? "This one couldn't be read again, so it's just as it was." : r.failed ? "This picture couldn't be read. You can still view the original pages." : !s.lines.length ? "No chords could be found in this PDF. You can still view the original pages, turn them, and use the number bar."
        : `${plural(r.chords, 'chord')} read${s.scanned ? ' from a picture' : ''}. ${s.keyFound ? `Key of ${pretty(s.key)}.` : `The chart doesn't say its key. My best guess is ${pretty(s.key)}, so please check it.`}${s.scanned ? (check ? ` ${plural(check, 'chord')} to check, underlined in the chart.` : '') + ' Compare it with the original before you rely on it.' : ''}`;
      return h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => openStage({ songId: s.id, onClose: render, edit: editChart }).catch(fail("That chart couldn't be opened.")) }, h('b', null, s.title), h('span', { class: 'sub', style: s.keyFound && r.chords && !check ? null : 'color:var(--note)' }, note, old ? ' You already have a song with this title.' : '')),
        old ? btn('Replace old one', () => replaceSong(old, s, r)) : null, s.scanned && s.lines.length ? btn(check ? 'Check chords' : 'Compare', () => editChart(s, render)) : null, btn('Edit', () => editSong(s), { class: 'quiet' }));
    })) : null,
    driveBox(),
    state.songs.size ? null : h('div', { class: 'group', style: 'margin-top:24px' }, h('h2', null, 'Just trying it out?'), h('p', null, 'Load five public-domain hymns and a sample set list. You can delete them later.'), btn('Load sample hymns', loadSamples, { disabled: !!importing })),
  ];
}
async function importOne(name, data, extra, step) {
  const p = await readChart(data, step);
  const title = p.title || name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
  const song = store.cleanSong({ ...p, id: uid(), title,  original: true, added: Date.now(), ...extra });
  const dup = songs().find(s => s.title.toLowerCase() === song.title.toLowerCase());
  await store.addSong(song, data);
  return { id: song.id, name, chords: p.chordCount, dup: dup?.id };
}
const importFiles = files => importAll([...files].map(f => ({ name: f.name, get: () => f.arrayBuffer() })));
let stopper = null;
async function importAll(files) {
  if (!files.length || importing) return;
  imports = []; stopper = new AbortController(); const { signal } = stopper;
  for (const [i, f] of files.entries()) {
    if (signal.aborted) break;
    const say = (more = '') => { importing = `Reading ${i + 1} of ${files.length}: ${f.name}${more}`; if (tab === 'import') render(); };
    say();
    const step = (n, of) => say(`. It's a picture, so this takes a little longer${of > 1 ? ` (page ${n} of ${of})` : ''}…`);
    try { imports.push(await importOne(f.name, await f.get(signal), f.extra, step)); }
    catch (e) {
      if (e?.name === 'AbortError') break;
      console.error(e); imports.push({ name: f.name, error: e?.name === 'PasswordException' ? 'This PDF is locked with a password.' : e?.name === 'QuotaExceededError' ? 'This iPad is out of storage space.' : e instanceof DriveError ? e.message : "This file couldn't be read as a PDF." });
    }
  }
  if (signal.aborted) toast(`Stopped. ${plural(imports.filter(r => r.id).length, 'chart')} added.`);
  importing = ''; stopper = null; stopReader(); keepStorage(); render();
}

/* Google Drive */
async function importDrive(text) {
  const st = state.settings, at = driveId(text);
  if (importing) return;
  if (!at) return toast('Paste a link that starts with drive.google.com.');
  st.driveLink = text.trim(); saveSettings().catch(console.error);
  if (!st.driveKey) return driveKeySheet('', () => importDrive(text));
  importing = 'Looking in Google Drive…'; stopper = new AbortController(); imports = []; driveNote = ''; render();
  let found, problem;
  try { found = await listDrive(at, st.driveKey, stopper.signal); } catch (e) { problem = e; }
  importing = ''; stopper = null;
  if (problem) {
    render();
    if (problem.name === 'AbortError') return;
    console.error(problem);
    if (problem.badKey) return driveKeySheet(problem.message, () => importDrive(text));
    driveNote = problem instanceof DriveError ? problem.message : "Google Drive couldn't be read. Try again in a minute."; return render();
  }
  const have = new Set(songs().map(s => s.source).filter(Boolean)), fresh = found.pdfs.filter(f => !have.has(f.source)), kept = found.pdfs.length - fresh.length;
  driveNote = [!found.pdfs.length ? `No PDFs in "${found.name}".` : `Found ${plural(found.pdfs.length, 'PDF')} in "${found.name}".`, kept ? `${kept === found.pdfs.length ? 'All of them are' : `${kept} ${kept === 1 ? 'is' : 'are'}`} already in your library.` : '', found.others ? `Skipped ${plural(found.others, 'file')} that ${found.others === 1 ? "isn't a PDF" : "aren't PDFs"}.` : ''].filter(Boolean).join(' ');
  if (!fresh.length) return render();
  return importAll(fresh.map(f => ({ name: f.name, extra: { source: f.source }, get: signal => getDrive(f, st.driveKey, signal) })));
}
function driveKeySheet(problem, then) {
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  sheet('Google Drive key', close => {
    const input = h('input', { type: 'text', placeholder: 'AIza…', 'aria-label': 'Google key', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off' });
    return [
      problem ? h('p', { class: 'bad' }, problem) : null,
      h('p', null, 'Google only lets an app look in a shared folder if it has a key. The key is free, you do this once, and it stays on this iPad.'),
      h('ol', null,
        h('li', null, 'Open ', link('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'the Google Drive API page'), ', sign in, create a project if it asks, and tap Enable.'),
        h('li', null, 'Open ', link('https://console.cloud.google.com/apis/credentials', 'Credentials'), ', then tap Create credentials and API key.'),
        h('li', null, `Limit the key: under Websites, add ${location.origin}/*, and under API restrictions pick Google Drive API.`),
        h('li', null, 'Copy the key and paste it here.')),
      input,
      h('div', { class: 'btns' }, btn('Cancel', close), btn('Save key', async () => {
        const k = driveKeyIn(input.value);
        if (!k) return toast("That doesn't look like a Google key. It's one long string of letters and numbers, usually starting with AIza.");
        state.settings.driveKey = k;
        try { await saveSettings(); } catch (e) { return fail("The key couldn't be saved.")(e); }
        close(); then ? then() : render();
      }, { class: 'go' }))];
  });
}
function driveBox() {
  const st = state.settings, input = h('input', { type: 'url', value: st.driveLink, placeholder: 'https://drive.google.com/drive/folders/…', 'aria-label': 'Google Drive link', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter') importDrive(input.value); } });
  return h('div', { class: 'group', style: 'margin-top:24px' }, h('h2', null, 'From Google Drive'),
    h('p', null, 'Paste the link to a folder or PDF that\'s shared with "Anyone with the link". Every PDF inside is added, folders within folders too. Use the same link again later to get only what\'s new.'),
    input, h('div', { class: 'btns' }, btn('Get the PDFs', () => importDrive(input.value), { class: 'go', disabled: !!importing }), st.driveKey ? btn('Change key', () => driveKeySheet('', null), { class: 'quiet' }) : null),
    driveNote ? h('p', { class: 'drive-note' }, driveNote) : null);
}
// Songs imported before the app could read pictures, or where reading failed.
const pictures = () => songs().filter(s => s.original && !s.lines.length);
const outdated = () => songs().filter(s => s.original && s.lines.length && (s.scanned ? s.reader < PICTURES : s.reader < READER) && (s.scanned || s.credits.some(c => /\b(?:ccli|songselect)\b/i.test(c)) || dotted(s) || PLANNING.test(s.title) || s.credits.some(c => /^\(C\) /.test(c))));
// Planning Center puts dots where other charts have spaces. Charts read before the app knew that are full of them.
const dotted = s => s.lines.filter(l => /[^\s.]\.+[^\s.]+\.+[^\s.]/.test(l.text || '') && !/[^\s.] +[^\s.]/.test(l.text)).length > 2;
const PLANNING = /\[[^\]]*\bbpm\b[^\]]*\]$/i;
// Reads a song's original PDF again, keeping its notes, its key and any title the player typed.
async function reread(s, data, step) {
  const r = await readChart(data, step);
  if (!r.lines.length) return null;
  const flat = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  // Swap a file name for the real title, but leave a title the player typed alone.
  const title = r.title && flat(s.title).includes(flat(r.title)) ? r.title : s.title;
  const next = store.cleanSong({ ...s, title, artist: /^\[/.test(s.artist) ? r.artist : s.artist || r.artist, key: s.key || r.key, keyFound: s.key ? true : r.keyFound, tempo: s.tempo || r.tempo, time: s.time || r.time, credits: r.credits, lines: r.lines, hasText: true, scanned: !!r.scanned, reader: READER });
  if (s.lines.length) store.carryNotes(s, next);
  await saveSong(next);
  return r;
}
// A chart full of dots can't be played from, so it's put right without asking.
async function mendDotted() {
  let done = 0;
  for (const s of songs().filter(s => s.original && s.reader < READER && dotted(s))) {
    try { const f = await db.get('files', s.id); if (f && state.songs.get(s.id) === s && await reread(s, f.data)) done++; } catch (e) { console.error(e); }
  }
  if (done) { stopReader(); render(); refreshStage(); toast(`${plural(done, 'Planning Center chart')} cleaned up.`); }
}
async function rebuildPictures(list) {
  if (importing) return;
  tab = 'import'; imports = [];
  for (const [i, s] of list.entries()) {
    const say = (n, of) => { importing = `Rebuilding ${i + 1} of ${list.length}: ${s.title}${of > 1 ? ` (page ${n} of ${of})` : ''}…`; render(); };
    say(1, 1);
    try {
      const f = await db.get('files', s.id); if (!f) throw new Error('no file');
      const r = await reread(s, f.data, say);
      if (!r) { imports.push({ id: s.id, chords: 0, failed: !!s.lines.length }); continue; }
      imports.push({ id: s.id, chords: r.chordCount });
    } catch (e) { console.error(e); imports.push({ id: s.id, chords: 0, failed: true }); }
  }
  importing = ''; stopReader(); render();
}
async function replaceSong(old, fresh, r) {
  const next = { ...fresh, id: old.id, playKey: old.playKey, capo: old.capo, tags: old.tags, notTags: old.notTags, size: old.size, cols: old.cols, added: old.added, topNote: '', ...(old.ink ? { ink: old.ink } : {}) };
  store.carryNotes(old, next);
  try {
    const f = await db.get('files', fresh.id);
    await store.addSong(next, f?.data);
    // The new copy may already be in a set, so point those entries at the song that stays.
    for (const set of state.sets.values()) if (set.items.some(i => i.songId === fresh.id)) { for (const i of set.items) if (i.songId === fresh.id) i.songId = old.id; await saveSet(set); }
    await store.deleteSong(fresh.id);
    r.id = old.id; r.dup = null; toast('Replaced. Your notes and set lists are kept.');
  } catch (e) { fail("The old chart couldn't be replaced.")(e); }
  render();
}
async function loadSamples() {
  if (importing) return;
  importing = 'Loading the sample hymns…'; render();
  try {
    const ids = [];
    for (const n of ['holy-holy-holy', 'amazing-grace', 'come-thou-fount', 'it-is-well', 'doxology']) {
      const r = await fetch(`samples/${n}.pdf`); if (!r.ok) throw new Error('sample missing');
      ids.push((await importOne(n, await r.arrayBuffer(), { sample: true })).id);
    }
    const s = { id: uid(), name: 'Sample set', date: '', last: '', items: ids.map(id => ({ id: uid(), songId: id, key: null })) };
    await saveSet(s); tab = 'sets'; openSet = s.id;
  } catch (e) { fail("The samples couldn't be loaded. Check your connection and try again.")(e); }
  importing = ''; keepStorage(); render();
}

/* ---------- Settings ---------- */

function settingsScreen() {
  const st = state.settings, app = h('p', null, 'Checking…');
  appSaved().then(ok => { app.className = ok ? 'ok' : ''; app.textContent = ok ? '✓ The app is saved on this iPad and opens without internet.' : 'The app is not fully saved yet. Stay on Wi-Fi for a moment, then close and reopen it.'; });
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) pickRestore(f); } });
  const names = { ' ': 'Space', ArrowRight: 'Right arrow', ArrowLeft: 'Left arrow', ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', PageDown: 'Page down', PageUp: 'Page up' };
  const list = ks => ks.map(k => names[k] || k).join(', ');
  return [
    h('div', { class: 'top' }, h('div', null, h('h1', null, 'Settings'))),
    h('section', { class: 'group' }, h('h2', null, 'Stage look'), lookControls(() => {})),
    h('section', { class: 'group' }, h('h2', null, 'Foot pedal'), h('p', null, 'Pair the pedal in the iPad\'s Bluetooth settings first. If it doesn\'t turn pages, teach the app its buttons here.'),
      h('div', { class: 'set-line' }, h('span', null, 'Next page'), h('span', { class: 'sub' }, list(st.next)), btn('Teach', () => teach('next'))),
      h('div', { class: 'set-line' }, h('span', null, 'Page back'), h('span', { class: 'sub' }, list(st.prev)), btn('Teach', () => teach('prev')))),
    h('section', { class: 'group' }, h('h2', null, 'Backup'), h('p', null, 'One file with every chart, PDF, note, and set list. Save it to Files after each big change. Deleting the app from your Home Screen erases everything in it, and a backup is how you get it back.'),
      h('p', { class: st.lastBackup ? '' : 'bad' }, st.lastBackup ? `Last backup: ${new Date(st.lastBackup).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'No backup made yet.'),
      h('div', { class: 'btns' }, backup ? btn('Save the backup file', shareBackup, { class: 'go' }) : btn('Make a backup', prepareBackup, { class: 'go', disabled: !state.songs.size }), btn('Restore from a backup', () => file.click()), file)),
    h('section', { class: 'group' }, h('h2', null, 'Offline'), app, h('p', null, persisted ? 'This iPad has agreed to protect the app\'s storage from automatic cleanup.' : 'This iPad hasn\'t promised to protect the app\'s storage from automatic cleanup, so keep a recent backup.')),
    h('section', { class: 'group' }, h('h2', null, 'About'), h('p', null, `Alpha version ${APP?.version || 'unknown'}. Uses PDF.js and Tesseract (Apache 2.0), and the Inter typeface (SIL Open Font License).`)),
  ];
}
function teach(which) {
  sheet(which === 'next' ? 'Press the pedal for next page' : 'Press the pedal for page back', close => {
    const listen = e => {
      if (['Escape', 'Tab', 'Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation(); stop();
      const other = which === 'next' ? 'prev' : 'next', st = state.settings;
      st[other] = st[other].filter(k => k !== e.key);
      st[which] = [e.key, ...store.DEFAULTS[which].filter(k => k !== e.key && !st[other].includes(k))];
      saveSettings().catch(fail("That button couldn't be saved.")); close(); render(); toast('Got it.');
    };
    const stop = () => { removeEventListener('keydown', listen, true); clearInterval(watch); };
    const note = h('p', null, 'Waiting for the pedal… If nothing happens, check that it\'s connected in Bluetooth settings and set to a keyboard or page-turn mode.');
    addEventListener('keydown', listen, true);
    const watch = setInterval(() => { if (!note.isConnected) stop(); }, 300);
    return [note, h('div', { class: 'btns' }, btn('Cancel', close))];
  });
}
async function prepareBackup() {
  toast('Packing your charts…');
  try { backup = await store.makeBackup(); } catch (e) { return fail("The backup couldn't be made.")(e); }
  // iPad only opens the save panel right after a tap. If packing took too long, the button stays for a second tap.
  render(); if (navigator.userActivation?.isActive !== false) shareBackup();
}
async function shareBackup() {
  const f = backup;
  try {
    if (isApple && navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
    else { const a = h('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  } catch (e) { if (e.name === 'AbortError' || e.name === 'NotAllowedError') return render(); return fail("The backup couldn't be saved.")(e); }
  backup = null; state.settings.lastBackup = Date.now(); saveSettings().catch(() => {}); toast('Backup saved.'); render();
}
async function pickRestore(f) {
  let b; try { b = await store.readBackup(f); } catch (e) { return toast(e.message); }
  confirmSheet('Restore this backup?', `It holds ${plural(b.songs.length, 'song')} and ${plural(b.sets.length, 'set list')}${b.made ? `, saved ${new Date(b.made).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : ''}. Songs and sets that are in both places go back to the backup's version. Anything newer stays.`, 'Restore', async () => {
    try { await store.restore(b); toast('Backup restored.'); go('library'); } catch (e) { fail("The backup couldn't be restored. Nothing was changed.")(e); }
  });
}

/* ---------- Start ---------- */

async function keepStorage() { try { persisted = await navigator.storage.persisted() || await navigator.storage.persist(); } catch { persisted = false; } }
async function startWorker() {
  if (!('serviceWorker' in navigator)) return;
  const first = !navigator.serviceWorker.controller; let reloading = false;
  // Swap versions only when the player asked for it, never in the middle of a set.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (first && !newVersion) return render(); if (newVersion && !reloading) { reloading = true; location.reload(); } });
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  // An app left open for days would otherwise never look for a new version.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); });
  const offer = w => { if (w && navigator.serviceWorker.controller) { newVersion = w; render(); } };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
}
try { await store.load(); } catch (e) { console.error(e); root.replaceChildren(h('main', { class: 'screen' }, h('h1', null, "Your library couldn't be opened"), h('p', { class: 'empty' }, "This browser is blocking storage, or it's a private window. Open the app from its Home Screen icon."))); throw e; }
await keepStorage();
render();
startWorker().catch(e => console.error(e));
mendDotted();
