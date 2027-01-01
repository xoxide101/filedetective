/* DjVu decoding off the main thread, with the vendored djvu-rs WebAssembly build. */
import init, { WasmDocument } from '../vendor/djvu/djvu_rs.js';

const MAX_PIXELS = 16e6;
const THUMB_PIXELS = 1e6;
let doc = null;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'open') {
      await init();
      doc = WasmDocument.from_bytes(new Uint8Array(data.buffer));
      self.postMessage({ id: data.id, count: doc.page_count() });
      return;
    }
    const page = doc.page(data.index);
    try {
      const native = page.dpi() || 300;
      const fullW = page.width_at(native), fullH = page.height_at(native);
      /* data.width/height is the box to fit, in device pixels; 0 means that side is free. */
      let scale = Math.min(data.width ? data.width / fullW : Infinity, data.height ? data.height / fullH : Infinity);
      if (!Number.isFinite(scale)) scale = data.actual / native;
      /* Decode at full resolution and let the browser shrink it: the decoder's own downscaling leaves text jagged. */
      const dpi = Math.max(1, Math.floor(native * Math.min(1, Math.sqrt((data.thumb ? THUMB_PIXELS : MAX_PIXELS) / (fullW * fullH)))));
      const width = page.width_at(dpi), height = page.height_at(dpi);
      scale = Math.min(scale, width / fullW);
      const picture = new ImageData(new Uint8ClampedArray(page.render(dpi).buffer), width, height);
      const bitmap = await createImageBitmap(picture, {
        resizeWidth: Math.max(1, Math.round(fullW * scale)), resizeHeight: Math.max(1, Math.round(fullH * scale)), resizeQuality: 'high',
      });
      self.postMessage({ id: data.id, bitmap, inchW: fullW / native, inchH: fullH / native }, [bitmap]);
    } finally {
      page.free();
    }
  } catch (e) {
    self.postMessage({ id: data.id, error: String((e && e.message) || e) });
  }
};
