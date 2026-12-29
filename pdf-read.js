// Pulls positioned text out of an open PDF.js document. Shared by the app and its tests.
export async function readPages(doc) {
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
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
