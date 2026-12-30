// Planning Center spaces its charts out with periods printed in white. They can't be seen on the page, so they're read as spaces.
// pdf.js's text doesn't carry color, but its drawing list does, and both run in the same order.
async function unhide(page, items, OPS) {
  const text = items.map(i => i.str || '').join('');
  if ((text.match(/\./g) || []).length < 8) return;
  const { fnArray, argsArray } = await page.getOperatorList(), saved = [], drawn = [];
  let white = false;
  fnArray.forEach((fn, i) => {
    const a = argsArray[i];
    if (fn === OPS.save) saved.push(white); else if (fn === OPS.restore) white = saved.pop() ?? false;
    else if (fn === OPS.setFillRGBColor) white = typeof a[0] === 'string' ? /^#f[a-f\d]f[a-f\d]f[a-f\d]$/i.test(a[0]) : a[0] > 239 && a[1] > 239 && a[2] > 239;
    else if (fn === OPS.setFillColorN || fn === OPS.setFillTransparent) white = false;
    else if (fn === OPS.showText) for (const g of a[0]) if (g?.unicode) for (const c of g.unicode.normalize('NFKC')) if (c.trim()) drawn.push([c, white]);
  });
  const shown = items.map(i => [...(i.str || '')]), n = shown.flat().filter(c => c.trim()).length;
  if (n !== drawn.length) return;
  let k = 0;
  shown.forEach((cs, i) => { items[i].str = cs.map(c => { if (!c.trim()) return c; const [d, w] = drawn[k++]; return w && d === c && c === '.' ? ' ' : c; }).join(''); });
}

// SongSelect prints "fi", "fl" and "ff" as one joined letter with no text behind it, which arrives as a zero character.
// The real letters are only in the page's own drawing code, in the order they're printed, so look them up there.
const JOINED = /\/ActualText\s*\((ff|fi|fl|ffi|ffl)\)/g;
async function joinedLetters(doc) {
  const bytes = await doc.getData(), raw = new TextDecoder('latin1').decode(bytes), found = [];
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const from = m.index + m[0].length, to = raw.indexOf('endstream', from);
    if (raw.slice(m.index - 3, m.index) === 'end' || to < 0 || (bytes[from] & 15) !== 8) continue;   // 8 marks compressed data
    let text = '';
    try {
      const out = new Blob([bytes.subarray(from, to)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), dec = new TextDecoder('latin1');
      // A stray line ending after the data is an error once everything has already been read, so keep what came through.
      for (;;) { const { done, value } = await out.read(); if (done) break; text += dec.decode(value, { stream: true }); }
    } catch { /* keep what was read */ }
    const list = [...text.matchAll(JOINED)].map(x => x[1]);
    if (list.length) found.push(list);
  }
  return found;
}
// Without that, the letters around the gap nearly always settle it.
const guessJoined = (before, after) => /^[uowy]/i.test(after) || (/^[aei]/i.test(after) && !/^(?:e(?:d|s|r|ld|nd|rce|ry|st)?\b|eld|end|erce|ery|al|an)/i.test(after) && !/i$/i.test(before)) ? 'fl' : !after || /^[oa]/i.test(after) ? 'ff' : 'fi';
async function fillJoined(doc, pages) {
  if (!pages.some(p => p.items.some(i => i.str.includes('\0')))) return;
  let lists = []; try { lists = await joinedLetters(doc); } catch (e) { console.warn(e); }
  for (const p of pages) {
    const n = p.items.reduce((k, i) => k + i.str.split('\0').length - 1, 0); if (!n) continue;
    const at = lists.findIndex(l => l.length === n), list = at < 0 ? null : lists.splice(at, 1)[0];
    let k = 0;
    p.items.forEach((it, j) => {
      it.str = it.str.replace(/\0/g, (_, i, s) => list ? list[k++] : guessJoined(s.slice(0, i) || p.items[j - 1]?.str || '', s.slice(i + 1) || p.items[j + 1]?.str || ''));
    });
  }
}

// Pulls positioned text out of an open PDF.js document. Shared by the app and its tests.
export async function readPages(doc, OPS) {
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    if (OPS) try { await unhide(page, items, OPS); } catch (e) { console.warn(e); }
    const out = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const [a, b, , , e, f] = it.transform;
      const [x, y] = vp.convertToViewportPoint(e, f);
      out.push({ str: it.str, x, y, w: it.width, size: Math.hypot(a, b) || it.height });
    }
    pages.push({ width: vp.width, height: vp.height, items: out });
  }
  await fillJoined(doc, pages);
  return pages;
}
