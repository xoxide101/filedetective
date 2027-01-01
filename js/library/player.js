/* Music and video playback from the Library. API: window.FileCraftPlayer */
(function (root) {
  'use strict';

  let bar = null, media = null, handle = null, current = null, token = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, title, fn) {
    const b = el('button', 'btn sm', label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', fn);
    return b;
  }

  function save(done) {
    if (!current || !media || !current.onSave) return;
    const d = media.duration;
    if (!isFinite(d) || !d) return;
    const fraction = done ? 1 : media.currentTime / d;
    current.onSave({ pos: { time: done ? 0 : media.currentTime }, fraction, done: done || fraction > 0.95 });
  }

  function release() {
    if (media) { media.pause(); media.removeAttribute('src'); media.load(); }
    if (handle) handle.revoke();
    media = handle = null;
  }

  const announce = (id) => root.dispatchEvent(new CustomEvent('fc-lib-playing', { detail: { id } }));

  function stop() {
    save(false);
    token++;
    release();
    announce(null);
    if (bar) bar.remove();
    const closed = current;
    bar = current = null;
    if (closed && closed.onClose) closed.onClose();
  }

  /* opts: { queue: [item], index, getUrl(item), state(item), onSave(item, state), onClose() } */
  async function play(opts) {
    if (current) { save(false); release(); }
    const mine = ++token;
    const item = opts.queue[opts.index];
    current = { onSave: (s) => opts.onSave(item, s), onClose: opts.onClose };
    announce(item.id);
    if (!bar) { bar = el('div', 'lib-player'); bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Player'); document.body.append(bar); }
    const video = window.FileCraftLibCore.VIDEO.test(item.name) || item.shelf === 'video';
    bar.classList.toggle('is-video', video);
    const head = el('div', 'lib-player-head');
    const title = el('b', '', item.title + (item.artist ? ' — ' + item.artist : ''));
    const go = (i) => play(Object.assign({}, opts, { index: i }));
    head.append(title);
    if (opts.queue.length > 1) {
      const prev = button('⏮', 'Previous', () => go(opts.index - 1));
      const next = button('⏭', 'Next', () => go(opts.index + 1));
      prev.disabled = opts.index === 0;
      next.disabled = opts.index === opts.queue.length - 1;
      head.append(prev, next);
    }
    head.append(button('✕', 'Close player', stop));
    const note = el('div', 'lib-player-note', 'Loading…');
    bar.replaceChildren(head, note);

    let got;
    try { got = await opts.getUrl(item); } catch (e) { if (mine === token) note.textContent = e.message; return; }
    const state = await opts.state(item);
    if (mine !== token) { got.revoke(); return; }
    handle = got;
    media = document.createElement(video ? 'video' : 'audio');
    media.controls = true;
    media.autoplay = true;
    media.playsInline = true;
    media.preload = 'metadata';
    const unsupported = () => {
      note.textContent = 'This browser cannot play this .' + item.ext + ' file (unsupported container or codec). Save a copy and open it in a desktop player.';
      if (media) media.hidden = true;
    };
    let lastSave = 0;
    media.addEventListener('error', () => { if (mine === token) unsupported(); });
    media.addEventListener('loadedmetadata', () => {
      note.textContent = video && !media.videoWidth ? 'The picture in this file uses a codec this browser cannot show; only sound will play.' : '';
      const at = state && state.pos && state.pos.time;
      if (at > 5 && !state.done && at < media.duration - 5) media.currentTime = at;
    });
    media.addEventListener('timeupdate', () => { if (Date.now() - lastSave > 5000) { lastSave = Date.now(); save(false); } });
    media.addEventListener('pause', () => { if (mine === token && !media.ended) save(false); });
    media.addEventListener('ended', () => { save(true); if (opts.index + 1 < opts.queue.length) go(opts.index + 1); });
    media.src = handle.url;
    bar.append(media);
  }

  root.FileCraftPlayer = { play, stop };
})(window);
