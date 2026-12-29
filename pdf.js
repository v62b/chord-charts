// Opens PDFs with PDF.js, which is loaded only when it's needed.
import { readPages } from './pdf-read.js';
import { parsePages } from './parse.js';
const here = p => new URL(p, import.meta.url).href;
let lib;
async function open(data) {
  lib ||= import('./vendor/pdf.js').then(m => { m.GlobalWorkerOptions.workerSrc = here('./vendor/pdf.worker.js'); return m; }).catch(e => { lib = null; throw e; });
  const m = await lib;
  // PDF.js takes ownership of the bytes it's given, so hand it a copy.
  return m.getDocument({ data: new Uint8Array(data.slice(0)), standardFontDataUrl: here('./vendor/standard_fonts/'), wasmUrl: here('./vendor/wasm/'), isEvalSupported: false }).promise;
}
export async function parsePdf(data) {
  const doc = await open(data);
  try { return parsePages(await readPages(doc)); } finally { doc.loadingTask.destroy(); }
}
export async function openPdf(data) {
  const doc = await open(data);
  return {
    pages: doc.numPages,
    async draw(n, w, h) {
      const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
      const fit = Math.min(w / base.width, h / base.height), dpr = Math.min(devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: fit * dpr }), canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height); canvas.style.width = Math.floor(vp.width / dpr) + 'px';
      await page.render({ canvas, viewport: vp }).promise;
      return canvas;
    },
    close: () => doc.loadingTask.destroy(),
  };
}
