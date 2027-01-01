/* A lens that enlarges the part of the page under the pointer or finger.
   Pictures and canvases are redrawn into the lens; a reflowed book is shown by a
   second copy of its sandboxed frame, scaled up.
   API: window.FileCraftMagnifier(view, stage, { level, detail }) */
(function (root) {
  'use strict';

  /* view: positioned box around the stage. level(): magnification.
     detail(page, width): optional sharper render of a page, as a canvas. */
  root.FileCraftMagnifier = function (view, stage, opts) {
    const layer = document.createElement('div');
    layer.className = 'rd-maglayer';
    const lens = document.createElement('div');
    lens.className = 'rd-lens';
    layer.append(lens);

    let on = false, at = null, canvas = null, frame = null, queued = 0;
    const sharp = new Map(); // "page:width" -> canvas, or null while it renders

    function sharpPage(node, width) {
      if (!opts.detail || node.dataset.page == null) return null;
      const key = node.dataset.page + ':' + width;
      if (sharp.has(key)) return sharp.get(key);
      const pending = opts.detail(Number(node.dataset.page), width);
      if (!pending) return null;
      sharp.set(key, null);
      while (sharp.size > 3) sharp.delete(sharp.keys().next().value);
      Promise.resolve(pending).then((c) => { if (sharp.has(key)) { sharp.set(key, c); schedule(); } }).catch(() => {});
      return null;
    }

    function drawPages(w, h, x, y, m) {
      if (!canvas) canvas = document.createElement('canvas');
      if (lens.firstChild !== canvas) { lens.replaceChildren(canvas); frame = null; }
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.scale(dpr, dpr);
      for (const node of stage.querySelectorAll('.rd-pages > img, .rd-pages > canvas')) {
        const r = node.getBoundingClientRect();
        const better = sharpPage(node, Math.round(r.width * m * dpr));
        g.drawImage(better || node, w / 2 + (r.left - x) * m, h / 2 + (r.top - y) * m, r.width * m, r.height * m);
      }
    }

    function drawBook(book, w, h, x, y, m) {
      if (!frame || frame.source !== book.srcdoc) {
        frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        frame.source = book.srcdoc;
        frame.addEventListener('load', schedule);
        frame.srcdoc = book.srcdoc;
        lens.replaceChildren(frame);
      }
      const from = book.contentDocument, to = frame.contentDocument;
      if (from && to && to.body) {
        to.body.style.cssText = from.body.style.cssText;
        to.documentElement.style.cssText = from.documentElement.style.cssText;
      }
      const r = book.getBoundingClientRect();
      frame.style.width = r.width + 'px';
      frame.style.height = r.height + 'px';
      frame.style.transform = 'translate(' + (w / 2 - (x - r.left) * m) + 'px,' + (h / 2 - (y - r.top) * m) + 'px) scale(' + m + ')';
    }

    function draw() {
      queued = 0;
      if (!on) return;
      const box = layer.getBoundingClientRect();
      if (!at) at = { x: box.left + box.width / 2, y: box.top + box.height / 2, touch: false };
      const w = Math.round(Math.min(380, box.width * 0.8)), h = Math.round(Math.min(240, w * 0.66, box.height * 0.6));
      /* A finger would cover the lens, so on touch it sits above the point it enlarges. */
      const lift = at.touch ? h / 2 + 40 : 0;
      let top = at.y - box.top - h / 2 - lift;
      if (at.touch && top < 0) top = at.y - box.top + 40;
      lens.style.width = w + 'px';
      lens.style.height = h + 'px';
      lens.style.left = Math.max(0, Math.min(box.width - w, at.x - box.left - w / 2)) + 'px';
      lens.style.top = Math.max(0, Math.min(box.height - h, top)) + 'px';
      const book = stage.querySelector(':scope > iframe');
      if (book) drawBook(book, w, h, at.x, at.y, opts.level());
      else drawPages(w, h, at.x, at.y, opts.level());
    }
    function schedule() { if (on && !queued) queued = root.requestAnimationFrame(draw); }

    const move = (e) => {
      at = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      lens.hidden = false;
      schedule();
    };
    layer.addEventListener('pointerdown', (e) => {
      try { layer.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
      move(e);
    });
    layer.addEventListener('pointermove', move);
    layer.addEventListener('wheel', (e) => {
      e.preventDefault();
      stage.scrollBy(e.deltaX, e.deltaY);
      schedule();
    }, { passive: false });
    stage.addEventListener('scroll', schedule);

    return {
      get on() { return on; },
      set(value) {
        on = !!value;
        if (on) { lens.hidden = false; view.append(layer); schedule(); }
        else { layer.remove(); lens.replaceChildren(); frame = null; at = null; sharp.clear(); }
      },
      refresh: schedule,
    };
  };
})(window);
