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
  return pages;
}
