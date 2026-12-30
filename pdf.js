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
  try { return parsePages(await readPages(doc, (await lib).OPS)); } finally { doc.loadingTask.destroy(); }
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
    // For the reader: about 300 dots per inch on a letter page, whatever the screen is.
    async picture(n) {
      const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(2550 / Math.min(base.width, base.height), 3600 / Math.max(base.width, base.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      return canvas;
    },
    close: () => doc.loadingTask.destroy(),
  };
}

// Rebuilds a chart from pictures of its pages.
export async function readPictures(data, step = () => {}) {
  const { readPicture } = await import('./ocr.js');
  const pdf = await openPdf(data), pages = [];
  try {
    for (let n = 1; n <= pdf.pages; n++) {
      step(n, pdf.pages);
      const canvas = await pdf.picture(n);
      pages.push(await readPicture(canvas));
      canvas.width = canvas.height = 0;   // Safari holds canvas memory until it's emptied
    }
  } finally { pdf.close(); }
  return parsePages(pages);
}
// Text if the PDF has it. If not, or if no chords turn up in the text, reads the pages as pictures.
// Goes up when reading gets better, so the app can offer to read older charts again. Pictures last got better at PICTURES.
export const READER = 7, PICTURES = 6;
export async function readChart(data, step) {
  const plain = await parsePdf(data);
  if (plain.hasText && plain.chordCount) return { ...plain, reader: READER };
  const seen = await readPictures(data, step);
  return seen.chordCount ? { ...seen, scanned: true, reader: READER } : { ...plain, lines: [], chordCount: 0, title: plain.title || seen.title };
}
export const stopReader = async () => (await import('./ocr.js')).stopReader();
