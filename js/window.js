/* FileCraft windows: every dialog and the reader get a Windows-style title bar.
   Title on the left, the dialog's own buttons (Skip, Start…) next to it, then — minimise, ▢ maximise, ✕ close at the top right.
   The bar stays at the top while the dialog scrolls. Minimising keeps the window and where you were; a button in the
   dock at the bottom left brings it back.
   API: window.FileCraftWindow = { dress(dialog), bar(opts), dock(label, restore) } */
(function (root) {
  'use strict';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const icon = (label, title, fn, cls) => { const b = el('button', 'fcw-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', fn); return b; };

  /* the dock of minimised windows (bottom left) */
  function dock(label, restore) {
    let d = document.querySelector('.fcw-dock');
    if (!d) { d = el('div', 'fcw-dock'); d.setAttribute('aria-label', 'Minimised windows'); document.body.append(d); }
    const b = el('button', 'fcw-chip', label); b.type = 'button'; b.title = 'Bring back: ' + label;
    const remove = () => { b.remove(); if (!d.children.length) d.remove(); };
    b.addEventListener('click', () => { remove(); restore(); });
    d.append(b);
    return { update(t) { b.textContent = t; b.title = 'Bring back: ' + t; }, remove };
  }

  /* a title bar: { title, tools: [nodes], onMin, onMax, onClose, maxed } */
  function bar(o) {
    const h = el('div', 'fcw-bar');
    const t = el('b', 'fcw-title', o.title || ''); t.title = o.title || '';
    const tools = el('div', 'fcw-tools'); (o.tools || []).forEach((n) => n && tools.append(n));
    const ctl = el('div', 'fcw-ctl');
    if (o.onMin) ctl.append(icon('—', 'Minimise (keeps your place; bring it back from the bottom left)', o.onMin));
    let max = null;
    if (o.onMax) { max = icon(o.maxed ? '❐' : '▢', o.maxed ? 'Restore size' : 'Maximise', () => { const on = o.onMax(); max.textContent = on ? '❐' : '▢'; max.title = on ? 'Restore size' : 'Maximise'; max.setAttribute('aria-label', max.title); }); ctl.append(max); }
    if (o.onClose) ctl.append(icon('✕', 'Close', o.onClose, 'fcw-close'));
    h.append(t, tools, ctl);
    h.tools = tools;
    return h;
  }

  /* turns a .lib-dialog into a window: its <h3> becomes the bar, its foot buttons move up beside the title */
  function dress(d) {
    if (!d || d.dataset.fcw) return d;
    d.dataset.fcw = '1';
    const h3 = Array.from(d.children).find((n) => n.localName === 'h3');
    const title = h3 ? h3.textContent : '';
    const tools = [];
    for (const foot of Array.from(d.querySelectorAll(':scope > .lib-dialog-foot'))) {
      for (const b of Array.from(foot.querySelectorAll('button'))) if (b.textContent.trim() !== 'Close') tools.push(b);
      foot.remove();
    }
    let minimising = false, chip = null;
    // at the target, capture listeners run first: a minimise must not reach the dialog's own close handlers (which remove it)
    d.addEventListener('close', (e) => { if (minimising) { e.stopImmediatePropagation(); minimising = false; } else if (chip) { chip.remove(); chip = null; } }, true);
    const b = bar({
      title, tools,
      onMin: () => { minimising = true; d.close(); chip = dock(title || 'Window', () => { chip = null; d.showModal(); }); },
      onMax: () => d.classList.toggle('fcw-max'),
      onClose: () => d.close(),
    });
    if (h3) h3.replaceWith(b); else d.prepend(b);
    return d;
  }

  root.FileCraftWindow = { dress, bar, dock };
})(window);
