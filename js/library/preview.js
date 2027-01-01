/* The preview under the selected item in Library view: a page or two to look through,
   without opening the reader. Content is untrusted: same sanitiser, and a frame with no scripts or network.
   API: window.FileCraftPreview(file) -> { node, destroy } or null */
(function (root) {
  'use strict';

  const IMAGE = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
  const AUTO_LIMIT = 200 * 1024 * 1024;

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'text') n.textContent = attrs[k];
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  }

  function preview(file) {
    const name = file.name;
    const Core = root.FileCraftLibCore;
    const media = Core.AUDIO.test(name) ? 'audio' : Core.VIDEO.test(name) ? 'video' : IMAGE.test(name) ? 'img' : '';
    if (!media && !/\.(epub|pdf|cbz|cbt|cbr|cb7|fb2|fbz|mobi|azw3?|prc|djvu|djv|txt|md|html?|xhtml)$|\.fb2\.zip$/i.test(name)) return null;

    const stage = el('div', { class: 'lib-preview-stage' });
    const node = el('section', { class: 'lib-preview', 'aria-label': 'Preview' }, el('h3', { text: 'Preview' }), stage);
    let source = null, url = '', gone = false, at = 0, turning = Promise.resolve();
    const note = (text) => stage.replaceChildren(el('p', { class: 'lib-facts', text }));
    const destroy = () => {
      gone = true;
      const player = stage.querySelector('audio, video');
      if (player) player.pause();
      if (url) URL.revokeObjectURL(url);
      if (source && source.destroy) source.destroy();
      source = null;
    };

    if (media) {
      url = URL.createObjectURL(file);
      const shown = el(media, media === 'img' ? { src: url, alt: name } : { src: url, controls: true, preload: 'metadata' });
      shown.addEventListener('error', () => note('This browser cannot play or show this file.'));
      stage.append(shown);
      return { node, destroy };
    }

    async function load() {
      note('Loading the preview…');
      try {
        const opened = await root.FileCraftReader.openSource(name, file);
        if (gone) { if (opened.destroy) opened.destroy(); return; }
        source = opened;
        const count = source.count != null ? source.count : source.sections.length;
        const label = el('span', {});
        const turn = (dir) => {
          turning = turning.then(() => show(Math.max(0, Math.min(count - 1, at + dir)))).catch((e) => note(e.message));
        };
        if (count > 1) node.append(el('div', { class: 'lib-preview-nav' },
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Previous preview page', text: '‹', onclick: () => turn(-1) }), label,
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Next preview page', text: '›', onclick: () => turn(1) })));
        async function show(i) {
          if (gone) return;
          at = i;
          label.textContent = (source.count != null ? 'Page ' : 'Part ') + (i + 1) + ' of ' + count;
          if (source.count != null) {
            const page = await source.render(i, stage.clientWidth || 320, stage.clientHeight || 420, 'page', 1);
            if (!gone) stage.replaceChildren(page);
            return;
          }
          const html = await source.sections[i].load();
          if (gone) return;
          const theme = getComputedStyle(stage);
          stage.replaceChildren(el('iframe', {
            sandbox: '', title: 'Preview of ' + name,
            srcdoc: '<!doctype html><html><head><meta charset="utf-8">' +
              '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
              '<style>' + html.css.replace(/<\/style/gi, '') + '</style>' +
              '<style>body{margin:12px;font-family:Georgia,serif;line-height:1.5;overflow-wrap:break-word;color:' + theme.color + ';background:' + theme.backgroundColor + '}' +
              'img,svg,table{max-width:100%!important;height:auto}pre,.plain{white-space:pre-wrap}</style></head><body>' + html.body + '</body></html>',
          }));
        }
        await show(0);
      } catch (e) {
        if (!gone) note((e && e.message) || String(e));
      }
    }

    if (file.size > AUTO_LIMIT) stage.append(el('button', { type: 'button', class: 'btn sm', text: 'Load preview (large file)', onclick: load }));
    else queueMicrotask(load);
    return { node, destroy };
  }

  root.FileCraftPreview = preview;
})(window);
