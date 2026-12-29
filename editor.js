// The arrangement editor. Works the same with a finger, Apple Pencil, or mouse.
//   Tap a word: add a chord there.   Tap a chord: change or delete it.   Drag a chord: move it.
//   Drag the section buttons at the top to reorder; each section can be repeated, renamed, or removed.
// Chords are shown in the key being played, and stored in the key the chart is written in.
import { h, btn, sheet, confirmSheet, toast } from './ui.js';
import { transpose, parseChord, parseKey, numberBar, pretty } from './music.js';

const layer = document.getElementById('layer');
const clone = v => JSON.parse(JSON.stringify(v));

export const toBlocks = lines => {
  const blocks = [];
  for (const l of lines) {
    if (l.type === 'section' || !blocks.length) blocks.push(l.type === 'section' ? { head: clone(l), lines: [] } : { head: null, lines: [clone(l)] });
    else blocks.at(-1).lines.push(clone(l));
  }
  return blocks;
};
export const toLines = blocks => blocks.flatMap(b => {
  const body = b.lines.filter(l => l.type !== 'chords' || l.items.length || l.note);
  while (body.at(-1)?.type === 'gap') body.pop();
  return [...(b.head ? [b.head] : []), ...body];
});

// Puts a chord into a lyric line, using the next free letter if that one is taken.
export function putChord(line, pos, chord) {
  while (line.chords.some(c => c.pos === pos)) pos++;
  line.chords.push({ ...chord, pos });
  tidy(line);
}
export function tidy(line) {
  line.chords.sort((a, b) => a.pos - b.pos);
  line.text = line.text.trimEnd().padEnd((line.chords.at(-1)?.pos ?? -1) + 1);
}

export function openEditor(song, { key, onSave, onWords, fromPdf, openPages }) {
  let playing = key || song.key;
  const show = sym => transpose(sym, song.key, playing), store = sym => transpose(sym, playing, song.key);
  let blocks = toBlocks(song.lines), past = [], future = [], penAt = -1e9;
  const saved = JSON.stringify(toLines(blocks));
  const dirty = () => JSON.stringify(toLines(blocks)) !== saved;

  const sub = h('div'), pane = h('div', { class: 'peek', hidden: true }), peekB = btn('Original', peek, { 'aria-pressed': 'false' });
  let pages = null;
  const flagged = () => blocks.flatMap(b => b.lines).flatMap(l => l.chords || l.items || []).filter(c => c.unsure);
  const strip = h('div', { class: 'strip', role: 'list', 'aria-label': 'Order of sections' });
  const body = h('div', { class: 'ebody' }), undoB = btn('Undo', () => step(past, future)), redoB = btn('Redo', () => step(future, past));
  const el = h('div', { class: 'editor', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Edit ${song.title}` },
    h('div', { class: 'ehead' }, btn('Cancel', leave), h('div', { class: 't' }, h('h1', null, song.title), sub), openPages ? peekB : null, undoB, redoB, btn('More', more), btn('Save', save, { class: 'go' })),
    strip, pane, body);
  // A resting palm shouldn't tap or drag while the Pencil is in use.
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'pen') penAt = e.timeStamp;
    else if (e.pointerType === 'touch' && e.timeStamp - penAt < 700) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  el.addEventListener('pointermove', e => { if (e.pointerType === 'pen') penAt = e.timeStamp; }, true);
  const keys = e => {
    if (layer.lastChild !== el) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(future, past) : step(past, future); }
    if (e.key === 'Escape') leave();
  };
  addEventListener('keydown', keys);
  layer.append(el);
  draw();

  function close() { removeEventListener('keydown', keys); el.remove(); pages?.close(); pages = null; }
  // The original page, above the chart, to check chords against.
  async function peek() {
    pane.hidden = !pane.hidden; peekB.setAttribute('aria-pressed', String(!pane.hidden));
    // Side by side with the original, the chords have to be in the original's key.
    playing = pane.hidden ? key || song.key : song.key; draw();
    if (pane.hidden || pages) return;
    try {
      pages = await openPages();
      for (let n = 1; n <= pages.pages; n++) { const c = await pages.draw(n, pane.clientWidth - 24, 4000); if (!el.isConnected) return; c.classList.add('inv'); pane.append(c); }
    } catch { pane.replaceChildren(h('p', { class: 'empty' }, "The original PDF couldn't be opened.")); }
  }
  function leave() { dirty() ? confirmSheet('Discard your changes?', 'The chart goes back to how it was.', 'Discard', close) : close(); }
  async function save() {
    try { await onSave(toLines(blocks)); } catch (e) { console.error(e); return toast("The chart couldn't be saved. Your changes are still here."); }
    close();
  }
  function change(fn) { past.push(JSON.stringify(blocks)); if (past.length > 100) past.shift(); future = []; fn(); draw(); }
  function step(from, to) { if (!from.length) return; to.push(JSON.stringify(blocks)); blocks = JSON.parse(from.pop()); draw(); }
  function more() {
    sheet('More', shut => [
      flagged().length ? h('div', { class: 'btns', style: 'margin:0 0 16px;justify-content:flex-start' }, btn('Mark every chord as checked', () => { shut(); change(() => flagged().forEach(c => { delete c.unsure; })); })) : null,
      h('p', null, 'To fix lyrics, or type a whole chart, edit it as text. Anything you\'ve changed here is saved first.'),
      h('div', { class: 'btns' },
        song.original && fromPdf ? btn('Start over from the PDF', () => { shut(); confirmSheet('Start over from the PDF?', 'This replaces your arrangement with the chart as it was imported. You can still undo it before you save.', 'Start over', async () => {
          try { const lines = await fromPdf(); if (!lines.length) throw 0; change(() => { blocks = toBlocks(lines); }); } catch { toast("The original PDF couldn't be read."); }
        }); }, { class: 'danger left' }) : null,
        btn('Close', shut), btn('Edit as text', async () => { shut(); if (dirty()) await save(); else close(); if (!el.isConnected) onWords(); })),
    ]);
  }

  /* ---------- Drawing ---------- */

  function draw() {
    const top = body.scrollTop;
    const n = flagged().length, inKey = playing ? `Chords shown in ${pretty(playing)}` : '';
    sub.textContent = n ? `${n} ${n === 1 ? 'chord' : 'chords'} to check, underlined` : inKey; sub.classList.toggle('warn', !!n);
    undoB.disabled = !past.length; redoB.disabled = !future.length;
    strip.replaceChildren(...blocks.map((b, i) => {
      const c = h('button', { type: 'button', class: 'sec', role: 'listitem', 'aria-label': `${b.head?.text || 'Start'}. Drag to move, or use the arrow keys.`, onkeydown: e => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (by && blocks[i + by]) { e.preventDefault(); e.stopPropagation(); change(() => blocks.splice(i + by, 0, ...blocks.splice(i, 1))); strip.children[i + by].focus(); }
      } }, b.head?.text || 'Start');
      dragOrder(c, strip, '.sec', () => body.children[i]?.scrollIntoView({ block: 'start' }), (from, to) => change(() => blocks.splice(to, 0, ...blocks.splice(from, 1))));
      return c;
    }), btn('+ Section', addSection, { class: 'quiet' }));
    body.replaceChildren(...blocks.map(blockEl));
    if (!blocks.length) body.append(h('p', { class: 'empty' }, 'There are no chords or words here yet. Add a section, or choose More and edit it as text.'));
    spread();
    body.scrollTop = top;
  }

  function blockEl(b, bi) {
    return h('section', { class: 'block' },
      h('div', { class: 'bhead' }, h('b', null, b.head?.text || 'Start'),
        btn('Rename', () => rename(b), { class: 'quiet' }),
        btn('Repeat', () => change(() => blocks.splice(bi + 1, 0, clone(b))), { class: 'quiet', 'aria-label': `Repeat ${b.head?.text || 'this section'}` }),
        btn('Remove', () => change(() => blocks.splice(bi, 1)), { class: 'quiet danger', 'aria-label': `Remove ${b.head?.text || 'this section'}` })),
      b.lines.map(l => l.type === 'lyric' ? lyricEl(l) : l.type === 'chords' ? chordRowEl(l) : null),
      btn('+ Chord line', () => change(() => b.lines.push({ type: 'chords', items: [] })), { class: 'quiet add' }));
  }

  function lyricEl(l) {
    const box = h('div', { class: 'eln' }), at = new Map(l.chords.map(c => [c.pos, c]));
    for (const m of l.text.matchAll(/^\s+|\S+\s*/g)) {
      const w = h('span', { class: 'w' }); let s = null;
      for (let p = m.index; p < m.index + m[0].length; p++) {
        const c = at.get(p);
        if (!s || c) { w.append(s = h('span', { class: 's' })); if (c) s.append(chordEl(l, c)); const t = document.createTextNode(''); t.start = p; s.append(t); }
        s.lastChild.data += l.text[p];
      }
      box.append(w);
    }
    if (l.note) box.append(h('span', { class: 'enote' }, l.note));
    box.line = l;
    onTap(box, e => {
      const pos = posAt(box, e.clientX, e.clientY, e.pointerType);
      if (pos != null) pick(null, sym => change(() => putChord(l, pos, { sym: store(sym) })));
    });
    return box;
  }
  function chordEl(l, c) {
    const b = h('button', { type: 'button', class: 'ech' + (c.mark ? ' mark' : '') + (c.unsure ? ' unsure' : ''), 'aria-label': `${show(c.sym)}. Tap to change, drag to move.` }, c.mark ? c.sym : pretty(show(c.sym)));
    const edit = () => pick(show(c.sym), sym => change(() => { c.sym = store(sym); delete c.mark; delete c.unsure; }), () => change(() => { l.chords.splice(l.chords.indexOf(c), 1); tidy(l); }), false, c.unsure && !c.mark ? () => change(() => { delete c.unsure; }) : null);
    b.addEventListener('keydown', e => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); change(() => { l.chords.splice(l.chords.indexOf(c), 1); tidy(l); }); }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); }
    });
    b.addEventListener('pointerdown', e => dragChord(e, b, l, c, edit));
    return b;
  }

  function chordRowEl(l) {
    const row = h('div', { class: 'erow' });
    l.items.forEach((it, i) => {
      const edit = () => pick(it.c ? show(it.c) : it.t, sym => change(() => { l.items[i] = sym === '|' ? { t: '|' } : { c: store(sym) }; }), () => change(() => l.items.splice(i, 1)), true, it.unsure && it.c ? () => change(() => { delete it.unsure; }) : null);
      const b = h('button', { type: 'button', class: 'item' + (it.c ? '' : ' mark') + (it.unsure ? ' unsure' : ''), 'aria-label': `${it.c ? show(it.c) : it.t}. Tap to change, drag to move.`, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); } } }, it.c ? pretty(show(it.c)) : it.t);
      dragOrder(b, row, '.item', edit, (from, to) => change(() => l.items.splice(to, 0, ...l.items.splice(from, 1))));
      row.append(b);
    });
    row.append(btn('+', () => pick(null, sym => change(() => l.items.push(sym === '|' ? { t: '|' } : { c: store(sym) })), null, true), { class: 'quiet', 'aria-label': 'Add a chord to this line' }));
    if (l.note) row.append(h('span', { class: 'enote' }, l.note));
    return row;
  }

  // Same idea as the stage: open a little space where two chords would touch.
  function spread() {
    const fixes = [];
    for (const line of body.querySelectorAll('.eln')) {
      let shift = 0, prev = null;
      for (const c of line.querySelectorAll('.ech')) {
        const r = c.getBoundingClientRect();
        if (prev && Math.abs(prev.top - r.top) < 3) { const need = prev.right + 8 - r.left; if (need > 0) { fixes.push([c.parentNode, need]); shift += need; } } else shift = 0;
        prev = r;
      }
    }
    for (const [s, n] of fixes) s.style.marginLeft = n + 'px';
  }

  /* ---------- Finding letters ---------- */

  function letters(box) {
    const out = [], r = document.createRange(), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let t; (t = walk.nextNode());) {
      if (t.start == null) continue;
      for (let i = 0; i < t.data.length; i++) { r.setStart(t, i); r.setEnd(t, i + 1); const q = r.getBoundingClientRect(); out.push({ pos: t.start + i, x: q.left, x1: q.right, y: (q.top + q.bottom) / 2 }); }
    }
    return out;
  }
  // The letter under a point. Past the end of the words, chords can hang in the space after them.
  function posAt(box, x, y, how) {
    const ls = letters(box);
    if (!ls.length) return null;
    const rowY = ls.reduce((a, b) => Math.abs(b.y - 14 - y) < Math.abs(a.y - 14 - y) ? b : a).y;
    const row = ls.filter(l => Math.abs(l.y - rowY) < 6), end = row.at(-1), text = box.line.text;
    if (x > end.x1 + 6 && end.pos === ls.at(-1).pos) return text.length + Math.max(text.endsWith(' ') ? 0 : 1, Math.min(40, Math.round((x - end.x1) / 7)));
    if (how === 'drag') return row.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).pos;
    let hit = (row.find(l => x < l.x1) || end).pos;
    if (text[hit] === ' ' && /\S/.test(text[hit + 1] || '')) hit++;
    // Fingers are wide, so a tap near the front of a word means the front of the word. The Pencil gets the exact letter.
    if (how !== 'pen') { const start = text.lastIndexOf(' ', hit) + 1; if (hit - start <= 2) hit = start; }
    return hit;
  }

  /* ---------- Touch, Pencil, mouse ---------- */

  function onTap(box, act) {
    let d = null;
    box.addEventListener('pointerdown', e => { d = e.isPrimary && !e.target.closest('button') ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
    box.addEventListener('pointercancel', () => { d = null; });
    box.addEventListener('pointerup', e => { if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12 && e.timeStamp - d.t < 900) act(e); d = null; });
  }
  // Shared by every drag: a press that barely moves is a tap. Scrolls the chart when held near its top or bottom edge.
  function track(e, node, { tap, start, move, drop, stop }) {
    if (!e.isPrimary || e.button) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId; let on = false, last = e, timer = 0;
    try { node.setPointerCapture(id); } catch { /* already lifted */ }
    const mv = ev => {
      if (ev.pointerId !== id) return;
      last = ev;
      if (!on) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return; on = true; start?.(); timer = setInterval(edge, 16); }
      move(ev);
    };
    const edge = () => { const r = body.getBoundingClientRect(), v = last.clientY < r.top + 50 ? -7 : last.clientY > r.bottom - 50 ? 7 : 0; if (v && node.closest('.ebody')) { body.scrollTop += v; move(last); } };
    const end = ev => {
      if (ev.pointerId !== id) return;
      removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); clearInterval(timer);
      stop?.();
      if (ev.type === 'pointercancel') return on ? draw() : undefined;
      if (on) drop(ev); else tap();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }

  function dragChord(e, node, line, chord, edit) {
    e.stopPropagation();
    // Lift the chord above a fingertip so it stays visible. The Pencil and mouse don't cover it.
    const lift = e.pointerType === 'touch' ? 34 : 0, ghost = h('div', { class: 'ghost' }, node.textContent), caret = h('div', { class: 'caret' });
    let goal = null;
    track(e, node, {
      tap: edit,
      start() { node.classList.add('from'); el.append(ghost, caret); },
      move(ev) {
        const x = ev.clientX, y = ev.clientY - lift;
        ghost.style.transform = `translate(${x}px, ${y}px) translate(-50%, -60%)`;
        let box = null, best = 60;
        for (const b of body.querySelectorAll('.eln')) { const r = b.getBoundingClientRect(), d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (d < best) { best = d; box = b; } }
        const pos = box && posAt(box, x, y, 'drag');
        goal = pos == null ? null : { line: box.line, pos };
        const l = goal && letters(box), at = l?.find(q => q.pos === pos), end = l?.at(-1);
        caret.hidden = !goal;
        if (goal) caret.style.transform = `translate(${at ? at.x : end.x1 + (pos - end.pos) * 7}px, ${(at || end).y - 14}px)`;
      },
      stop() { ghost.remove(); caret.remove(); node.classList.remove('from'); },
      drop() {
        if (!goal || (goal.line === line && goal.pos === chord.pos)) return draw();
        change(() => { line.chords.splice(line.chords.indexOf(chord), 1); tidy(line); putChord(goal.line, goal.pos, chord); });
      },
    });
  }

  function dragOrder(node, box, sel, tap, moved) {
    node.addEventListener('pointerdown', e => {
      const from = [...box.querySelectorAll(sel)].indexOf(node);
      track(e, node, {
        tap,
        start() { node.classList.add('lifted'); },
        move(ev) {
          const over = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest(sel)).find(n => n && n !== node && n.parentNode === box);
          if (!over) return;
          const r = over.getBoundingClientRect(), mine = node.getBoundingClientRect(), sameRow = Math.abs(mine.top - r.top) < 4;
          const after = sameRow ? r.left > mine.left : ev.clientX > r.left + r.width / 2;
          // Wait until the pointer is truly past the neighbour, or uneven widths make the two flicker back and forth.
          if (sameRow && (after ? ev.clientX < r.right - Math.min(r.width, mine.width) : ev.clientX > r.left + Math.min(r.width, mine.width))) return;
          after ? over.after(node) : over.before(node);
        },
        stop() { node.classList.remove('lifted'); },
        drop() { const to = [...box.querySelectorAll(sel)].indexOf(node); to === from ? draw() : moved(from, to); },
      });
    });
  }

  /* ---------- Choosing a chord ---------- */

  function pick(current, use, remove, inRow, right) {
    const start = current && parseChord(current), key = parseKey(playing);
    const flats = key ? /b/.test(key.tonic) || ['F', 'D', 'G', 'C'].includes(key.tonic) && (key.minor || key.tonic === 'F') : false;
    const notes = flats ? ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] : ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    let root = start?.root || '', qual = start?.qual || '', bass = start?.bass || '';
    sheet(current ? `Change ${pretty(current)}` : 'Add a chord', shut => {
      const done = sym => { shut(); use(sym); };
      const text = () => root + (root ? qual : '') + (bass && bass !== root ? '/' + bass : '');
      const custom = h('input', { value: current && start ? current : '', placeholder: 'Or type it, like F#m7/E', 'aria-label': 'Type a chord', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' });
      const ok = btn(current ? 'Change' : 'Add', () => done(custom.value.trim()), { class: 'go' });
      const typed = () => { const c = parseChord(custom.value.trim()); ok.disabled = !c; if (c) ({ root, qual, bass } = c); return c; };
      custom.addEventListener('input', () => { if (typed()) grids(); });
      custom.addEventListener('keydown', e => { if (e.key === 'Enter' && typed()) { e.preventDefault(); done(custom.value.trim()); } });
      const area = h('div');
      const row = (label, opts, now, set) => [h('p', { class: 'lab' }, label), h('div', { class: 'opts' }, opts.map(([v, name]) => btn(name, () => { set(v); custom.value = text(); typed(); grids(); }, { 'aria-pressed': String(v === now) })))];
      const types = [['', 'major'], ['m', 'm'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['sus4', 'sus4'], ['sus2', 'sus2'], ['add9', 'add9'], ['2', '2'], ['5', '5'], ['dim', 'dim']];
      if (qual && !types.some(t => t[0] === qual)) types.push([qual, qual]);
      const grids = () => area.replaceChildren(...[
        ...row('Root', notes.map(n => [n, pretty(n)]), root, v => { root = v; }),
        ...row('Type', types, root ? qual : null, v => { qual = v; }),
        ...row('Bass note', [['', 'Same as root'], ...notes.map(n => [n, pretty(n)])], bass, v => { bass = v; }),
      ]);
      grids(); typed();
      return [
        right ? h('div', { class: 'banner' }, h('p', null, `The picture was hard to read here. Is ${pretty(current)} right?`), btn('Yes, it\'s right', () => { shut(); right(); }, { class: 'go' })) : null,
        key ? [h('p', { class: 'lab' }, `In ${pretty(playing)}, one tap`), h('div', { class: 'opts quick' }, numberBar(playing).map(b => { const c = b.chord.replace('°', 'dim'); return h('button', { type: 'button', onclick: () => done(c) }, h('i', null, pretty(b.num)), pretty(b.chord)); }), inRow ? btn('|', () => done('|'), { 'aria-label': 'Bar line' }) : null)] : null,
        area, custom,
        h('div', { class: 'btns' }, remove ? btn('Delete chord', () => { shut(); remove(); }, { class: 'danger left' }) : null, btn('Cancel', shut), ok),
      ];
    });
  }

  function nameSheet(title, value, use) {
    sheet(title, shut => {
      const input = h('input', { value, maxlength: 60, 'aria-label': 'Section name', autocomplete: 'off', enterkeyhint: 'done' });
      const go = () => { const v = input.value.trim(); if (v) { shut(); use(v); } };
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      return [h('div', { class: 'opts', style: 'margin-bottom:14px' }, ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Instrumental', 'Tag', 'Ending'].map(n => btn(n, () => { input.value = n; }))), input,
        h('div', { class: 'btns' }, btn('Cancel', shut), btn('Done', go, { class: 'go' }))];
    });
  }
  const rename = b => nameSheet('Section name', b.head?.text || '', v => change(() => { b.head = { ...(b.head || { type: 'section' }), text: v }; }));
  function addSection() {
    nameSheet('New section', '', v => {
      change(() => blocks.push({ head: { type: 'section', text: v }, lines: [{ type: 'chords', items: [] }] }));
      body.lastChild.scrollIntoView({ block: 'end' });
    });
  }
}
