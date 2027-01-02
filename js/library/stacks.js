/* The Stacks: walk the library like a real one. One long shelf in the chosen order (section, subject, Dewey,
   title…), with a divider card wherever the heading changes; the book in the middle stands out. Turn through it
   with ← →, the wheel, a drag or the slider. Search shows index cards: "Find on shelf" glides the shelf to the
   book, with its neighbours around it. Click the middle book to pull it off the shelf and open it; when the
   reader closes, it slides back into its place.
   Books stand on the shelf: the middle one 3×, then 2×, 1.5× and 1× outwards, changing as the shelf turns.
   Only a window of spines around the middle is drawn, so a shelf of 100,000 books turns as fast as one of 100.
   API: window.FileCraftStacks.create({ spine(entry, onClick) -> Element, heading(entry) -> '', open(entry) })
        -> { el, show(entries, { focusId, returning }), goTo(id, { pull }) } */
(function (root) {
  'use strict';
  const HALF = 30;   // spines drawn each side of the middle
  /* Every book stands on the shelf. The one in the middle is 3×, its neighbours 2×, then 1.5×, the rest 1×;
     real layout size (zoom), so bigger books push the others aside instead of covering them. */
  const BASE = 0.4;
  const sizeAt = (d) => (d === 0 ? 3 : d === 1 ? 2 : d === 2 ? 1.5 : 1);

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v);
    }
    n.append(...kids.filter((x) => x != null));
    return n;
  }

  function create(opts) {
    let list = [], at = 0, gliding = null, returning = '';
    const pos = el('span', { class: 'lib-stacks-pos', 'aria-live': 'polite' });
    const slider = el('input', { type: 'range', min: '0', max: '0', value: '0', 'aria-label': 'Place on the shelf', class: 'lib-stacks-slider' });
    const track = el('div', { class: 'lib-stacks-track' });
    const shelf = el('div', { class: 'lib-stacks', tabindex: '0', role: 'listbox', 'aria-label': 'The stacks: turn with the arrow keys, Enter pulls the middle book' },
      el('div', { class: 'lib-stacks-bar' },
        el('button', { type: 'button', class: 'btn sm', text: '⏮', title: 'First book', onclick: () => move(-Infinity) }),
        el('button', { type: 'button', class: 'btn sm', text: '‹‹', title: 'Back 20 books (Page Up)', onclick: () => move(-20) }),
        el('button', { type: 'button', class: 'btn sm', text: '‹', title: 'Back one book (←)', onclick: () => move(-1) }),
        slider,
        el('button', { type: 'button', class: 'btn sm', text: '›', title: 'On one book (→)', onclick: () => move(1) }),
        el('button', { type: 'button', class: 'btn sm', text: '››', title: 'On 20 books (Page Down)', onclick: () => move(20) }),
        el('button', { type: 'button', class: 'btn sm', text: '⏭', title: 'Last book', onclick: () => move(Infinity) }),
        pos),
      track);

    const clamp = (i) => Math.max(0, Math.min(list.length - 1, i));
    function move(by) { stopGlide(); set(by === -Infinity ? 0 : by === Infinity ? list.length - 1 : at + by); }
    function set(i) { const n = clamp(i); if (n === at && track.childElementCount) return; at = n; draw(); }
    function stopGlide() { if (gliding) { clearInterval(gliding); gliding = null; } }

    function draw() {
      track.replaceChildren();
      if (!list.length) { pos.textContent = 'Nothing on this shelf yet.'; return; }
      const from = Math.max(0, at - HALF), to = Math.min(list.length - 1, at + HALF);
      let last = from > 0 ? opts.heading(list[from - 1]) : null;
      for (let i = from; i <= to; i++) {
        const e = list[i], head = opts.heading(e);
        if (head && head !== last) track.append(el('div', { class: 'lib-stacks-divider', title: head }, el('span', { text: head })));
        last = head;
        const s = opts.spine(e, () => { if (i === at) pull(i); else { stopGlide(); set(i); } });
        s.classList.add('lib-stacks-book');
        s.style.zoom = String(BASE * sizeAt(Math.abs(i - at)));
        s.setAttribute('role', 'option');
        if (i === at) { s.classList.add('is-center'); s.setAttribute('aria-selected', 'true'); s.title = (s.title || '') + '\nClick to pull it off the shelf and read'; }
        if (e.id === returning) {   // back from the reader: starts lifted, then slides home
          s.classList.add('is-pulled');
          requestAnimationFrame(() => requestAnimationFrame(() => s.classList.remove('is-pulled')));
          returning = '';
        }
        s.dataset.i = String(i);
        track.append(s);
      }
      slider.max = String(list.length - 1);
      slider.value = String(at);
      const head = opts.heading(list[at]);
      pos.textContent = (at + 1).toLocaleString('en-US') + ' of ' + list.length.toLocaleString('en-US') + (head ? ' · ' + head : '') + ' · ' + (list[at].title || '');
      const mid = track.querySelector('.is-center');
      if (mid) mid.scrollIntoView({ block: 'nearest', inline: 'center' });
    }

    function pull(i) {
      const s = track.querySelector('[data-i="' + i + '"]');
      const e = list[i];
      if (!s || !e) return;
      returning = e.id;   // when the reader closes and the shelf is drawn again, it slides back in
      s.classList.add('is-pulled');
      setTimeout(() => opts.open(e), 420);
    }

    /* From far away, glide: a few quick steps so you see the shelf go by, then settle on the book. */
    function goTo(id, o) {
      const to = list.findIndex((e) => e.id === id);
      if (to < 0) return false;
      stopGlide();
      const dist = to - at;
      const steps = Math.min(14, Math.abs(dist));
      if (steps < 2) { set(to); if (o && o.pull) setTimeout(() => pull(to), 250); return true; }
      let n = 0;
      gliding = setInterval(() => {
        n++;
        set(n >= steps ? to : Math.round(at + (to - at) / (steps - n + 1)));
        if (n >= steps) { stopGlide(); const s = track.querySelector('.is-center'); if (s) { s.classList.add('is-found'); setTimeout(() => s.classList.remove('is-found'), 1600); } if (o && o.pull) setTimeout(() => pull(to), 450); }
      }, 45);
      shelf.focus({ preventScroll: true });
      return true;
    }

    shelf.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: -1, ArrowRight: 1, PageUp: -20, PageDown: 20, Home: -Infinity, End: Infinity }[e.key];
      if (k) { e.preventDefault(); move(k); }
      else if (e.key === 'Enter' && e.target === shelf) { e.preventDefault(); pull(at); }
    });
    let wheelLeft = 0;
    track.addEventListener('wheel', (e) => {
      e.preventDefault();
      wheelLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const steps = Math.trunc(wheelLeft / 60);
      if (steps) { wheelLeft -= steps * 60; move(steps); }
    }, { passive: false });
    let dragX = null, dragAt = 0, dragged = false;
    track.addEventListener('pointerdown', (e) => { dragX = e.clientX; dragAt = at; dragged = false; });
    track.addEventListener('pointermove', (e) => {
      if (dragX == null || !(e.buttons & 1)) return;
      const by = Math.round((dragX - e.clientX) / 40);
      if (by) { dragged = true; stopGlide(); set(dragAt + by); }
    });
    track.addEventListener('pointerup', () => { dragX = null; });
    track.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
    slider.addEventListener('input', () => { stopGlide(); set(Number(slider.value)); });

    return {
      el: shelf,
      show(entries, o) {
        const keep = list[at] && list[at].id;
        list = entries || [];
        if (o && o.returning) returning = o.returning;
        const want = (o && o.focusId) || returning || keep;
        const i = want ? list.findIndex((e) => e.id === want) : -1;
        at = clamp(i >= 0 ? i : at);
        track.replaceChildren();
        draw();
      },
      goTo,
      current: () => list[at] || null,
    };
  }

  root.FileCraftStacks = { create };
})(typeof window !== 'undefined' ? window : globalThis);
