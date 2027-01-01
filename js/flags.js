/* FileCraft Flags — boolean type and name-language flags for folders and files (Build 95).
   A folder carries one boolean per kind group: it is true when at least one file of that
   kind is inside it, at any depth. A name carries one language flag. The Case files filter
   uses these helpers; no file on disk changes. Browser and Node.
   API: window.FileCraftFlags = { GROUPS, LANGS, VIEWS, groupOfKind, addKind, contentFlags, mergeInto, mergeFlags,
     flagList, matchesKind, langBucket, matchesLang, viewById, viewFor } */
(function (root) {
  'use strict';

  const GROUPS = [
    { id: 'music', label: 'Music', kinds: ['audio'] },
    { id: 'image', label: 'Images', kinds: ['image'] },
    { id: 'video', label: 'Video', kinds: ['video'] },
    { id: 'docs', label: 'Docs', kinds: ['document', 'sheet', 'slides', 'ebook', 'comic'] },
    { id: 'text', label: 'Text', kinds: ['text', 'code'] },
    { id: 'archive', label: 'Archives', kinds: ['archive'] },
    { id: 'other', label: 'Other', kinds: ['other', 'font', 'executable', 'data', 'mail', 'model', 'disk'] },
  ];
  const LANGS = [
    { id: 'en', label: 'English' },
    { id: 'ja', label: 'Japanese' },
    { id: 'zh', label: 'Chinese' },
    { id: 'ko', label: 'Korean' },
    { id: 'other', label: 'Other language' },
  ];
  /* Folder views: one press sets the Inside and Name ticks. 'all' clears them. */
  const VIEWS = [
    { id: 'all', label: 'All', hint: 'Show all folders and files', kinds: [], langs: [] },
    { id: 'music', label: 'Music folders', hint: 'Folders with music files inside, and music files', kinds: ['music'], langs: [] },
    { id: 'image', label: 'Image folders', hint: 'Folders with image files inside, and image files', kinds: ['image'], langs: [] },
    { id: 'video', label: 'Video folders', hint: 'Folders with video files inside, and video files', kinds: ['video'], langs: [] },
    { id: 'docs', label: 'Document folders', hint: 'Folders with documents, sheets, slides, ebooks or comics inside', kinds: ['docs'], langs: [] },
    { id: 'text', label: 'Text and code folders', hint: 'Folders with text or code files inside', kinds: ['text'], langs: [] },
    { id: 'archive', label: 'Archive folders', hint: 'Folders with archive files inside', kinds: ['archive'], langs: [] },
    { id: 'en', label: 'English names', hint: 'Folders and files with English names', kinds: [], langs: ['en'] },
    { id: 'other-lang', label: 'Other languages', hint: 'Folders and files with a name in another language', kinds: [], langs: ['ja', 'zh', 'ko', 'other'] },
    { id: 'music-en', label: 'English music folders', hint: 'Folders with music files inside and an English name', kinds: ['music'], langs: ['en'] },
  ];
  const BY_KIND = {};
  for (const g of GROUPS) for (const k of g.kinds) BY_KIND[k] = g.id;

  function groupOfKind(kind) { return BY_KIND[kind] || 'other'; }
  function addKind(counts, kind) {
    const out = counts || {};
    const g = groupOfKind(String(kind || 'other'));
    out[g] = (out[g] || 0) + 1;
    return out;
  }
  function contentFlags(items) {
    const out = {};
    for (const it of items || []) addKind(out, it && typeof it === 'object' ? it.kind : it);
    return out;
  }
  function mergeInto(a, b) {
    for (const k of Object.keys(b || {})) a[k] = (a[k] || 0) + b[k];
    return a;
  }
  function mergeFlags(a, b) { return mergeInto(Object.assign({}, a || {}), b || {}); }
  function flagList(flags) {
    const out = [];
    for (const g of GROUPS) {
      const c = flags && flags[g.id];
      if (c > 0) out.push({ id: g.id, label: g.label, count: c });
    }
    return out;
  }
  /* Every ticked kind must be present (AND). No tick = true. */
  function matchesKind(flags, selected) {
    for (const id of Array.from(selected || [])) if (!(flags && flags[id] > 0)) return false;
    return true;
  }
  /* '' (English letters or unclear) and 'en' give the English bucket. */
  function langBucket(code) {
    const c = String(code || '');
    if (!c || c === 'en') return 'en';
    if (c === 'ja' || c === 'zh' || c === 'ko') return c;
    return 'other';
  }
  /* Any ticked language (OR). No tick = true. */
  function matchesLang(code, selected) {
    const sel = Array.from(selected || []);
    if (!sel.length) return true;
    return sel.indexOf(langBucket(code)) >= 0;
  }

  function sameSet(a, b) {
    const x = Array.from(a || []).sort().join('|'), y = Array.from(b || []).sort().join('|');
    return x === y;
  }
  function viewById(id) { return VIEWS.find((v) => v.id === id) || null; }
  /* The view that matches these ticks, or '' when the ticks are a custom mix. */
  function viewFor(kinds, langs) {
    const v = VIEWS.find((x) => sameSet(x.kinds, kinds) && sameSet(x.langs, langs));
    return v ? v.id : '';
  }

  const api = { GROUPS, LANGS, VIEWS, groupOfKind, addKind, contentFlags, mergeInto, mergeFlags, flagList, matchesKind, langBucket, matchesLang, viewById, viewFor };
  root.FileCraftFlags = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
