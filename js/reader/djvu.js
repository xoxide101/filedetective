/* DjVu books. The decoder runs in a worker, so a slow or broken file cannot freeze the page.
   API: window.FileCraftDjvu.open(blob) -> { count, render(index, box), close() } */
(function (root) {
  'use strict';

  const MAX_FILE = 512 * 1024 * 1024;
  const TIMEOUT = 60000;

  async function open(blob) {
    if (root.location.protocol === 'file:') throw new Error('DjVu files need FileCraft to be served over http(s); a page opened straight from disk cannot start the decoder.');
    if (blob.size > MAX_FILE) throw new Error('This DjVu file is too large for the reader.');
    const worker = new Worker(new URL('js/reader/djvu-worker.js?v=2', root.location.href), { type: 'module' });
    const waiting = new Map();
    let next = 0, dead = null;
    const stop = (error) => {
      dead = error;
      worker.terminate();
      for (const w of waiting.values()) w.reject(error);
      waiting.clear();
    };
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.error) w.reject(new Error('This DjVu file cannot be read: ' + data.error));
      else w.resolve(data);
    };
    worker.onerror = () => stop(new Error('The DjVu decoder stopped.'));
    const call = (message, transfer) => new Promise((resolve, reject) => {
      if (dead) { reject(dead); return; }
      const id = ++next;
      const timer = setTimeout(() => stop(new Error('This DjVu page took too long to decode.')), TIMEOUT);
      waiting.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      worker.postMessage(Object.assign({ id }, message), transfer || []);
    });
    const close = () => stop(new Error('The book was closed.'));
    let count;
    try {
      const buffer = await blob.arrayBuffer();
      count = (await call({ type: 'open', buffer }, [buffer])).count;
    } catch (e) {
      close();
      throw e;
    }
    return {
      count,
      /* box: { width, height } in device pixels to fit inside, or { actual: dpi }. */
      async render(index, box) {
        const r = await call(Object.assign({ type: 'render', index }, box));
        const canvas = document.createElement('canvas');
        canvas.width = r.bitmap.width;
        canvas.height = r.bitmap.height;
        canvas.getContext('2d').drawImage(r.bitmap, 0, 0);
        r.bitmap.close();
        return { canvas, inchW: r.inchW, inchH: r.inchH };
      },
      close,
    };
  }

  root.FileCraftDjvu = { open };
})(window);
