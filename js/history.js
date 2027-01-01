/* FileCraft — document history helpers. Pure functions: text-file check, search tokens,
   folder paths, search over document names and content, snippets, view list merge and
   "when" labels. Used by the History dialog in app.js and tested with node --test. */
(function (root) {
  'use strict';

  const TEXT_EXT = new Set('txt text md markdown csv tsv json jsonl xml html htm css scss js mjs cjs ts tsx jsx py rb php java c h cpp hpp cs go rs swift kt sh bash bat ps1 sql log ini cfg conf yaml yml toml env rst tex'.split(' '));

  function extOf(name) {
    const m = String(name || '').match(/\.([A-Za-z0-9_+-]{1,12})$/);
    return m ? m[1].toLowerCase() : '';
  }
  function isTextName(name) { return TEXT_EXT.has(extOf(name)); }

  /* Words of a search text: letters and numbers, up to 12 words of up to 80 characters. */
  function tokens(q) {
    return (String(q || '').match(/[\p{L}\p{N}_]+/gu) || []).filter((t) => t.length <= 80).slice(0, 12).map((t) => t.toLowerCase());
  }
  function normRel(s) { return String(s == null ? '' : s).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); }
  /* All folder paths in a list of relative file paths, for example 'a/b/c.txt' gives 'a' and 'a/b'. */
  function dirsFromRels(rels) {
    const set = new Set();
    for (const rel of rels || []) {
      let cur = normRel(rel);
      while (cur.includes('/')) {
        cur = cur.slice(0, cur.lastIndexOf('/'));
        if (cur) set.add(cur);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }
  /* One line of text round the first hit, with \u0001 before the hit and \u0002 after it. */
  function snippet(text, token) {
    const flat = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    const low = flat.toLowerCase(), tok = String(token || '').toLowerCase();
    const at = tok ? low.indexOf(tok) : -1;
    if (at < 0) return flat.slice(0, 140) + (flat.length > 140 ? '…' : '');
    const start = Math.max(0, at - 50), end = Math.min(flat.length, at + tok.length + 110);
    const body = flat.slice(start, end);
    const a = body.toLowerCase().indexOf(tok);
    return (start ? '…' : '') + body.slice(0, a) + '\u0001' + body.slice(a, a + tok.length) + '\u0002' + body.slice(a + tok.length) + (end < flat.length ? '…' : '');
  }
  /* Search documents by name, path and content. Every word must match in one of them (mode 'all'),
     all in the name only (mode 'name'), or the full search text must be in the text (mode 'phrase').
     docs rows: { key, folderId, folderName, rel, name, size, mtimeMs, text, noAccess }. */
  function searchDocs(docs, q, opts) {
    const started = Date.now();
    const o = opts || {}, lim = Math.max(1, Number(o.limit) || 60), mode = o.mode || 'all';
    const toks = tokens(q), phrase = String(q || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const rows = [];
    for (const d of docs || []) {
      if (!d) continue;
      const name = String(d.name || '').toLowerCase();
      const path = ((d.folderName || '') + '/' + (d.rel || '')).toLowerCase();
      const text = String(d.text || '').toLowerCase();
      let score = 0, ok = true, inName = false, inText = false;
      if (!toks.length && !phrase) ok = false;
      else if (mode === 'name') {
        ok = toks.every((t) => name.indexOf(t) >= 0);
        inName = ok; score += toks.length * 2;
      } else if (mode === 'phrase') {
        ok = (name + ' ' + path + ' ' + text).indexOf(phrase) >= 0;
        inName = name.indexOf(phrase) >= 0; inText = text.indexOf(phrase) >= 0;
        score += inName ? 4 : 0; score += inText ? 5 : 0;
      } else {
        for (const t of toks) {
          const a = name.indexOf(t) >= 0, b = path.indexOf(t) >= 0, c = text.indexOf(t) >= 0;
          if (!a && !b && !c) { ok = false; break; }
          if (a) { inName = true; score += 4; }
          if (b) score += 2;
          if (c) { inText = true; score += 2; }
        }
      }
      if (!ok) continue;
      if (d.noAccess) score -= 3;
      if (text) score += 0.5;
      const snip = inText && toks.length && mode !== 'name' ? snippet(d.text, toks[0]) : '';
      rows.push(Object.assign({}, d, { score: score, snippet: snip, inText: mode === 'phrase' ? inText : (mode !== 'name' && Boolean(text) && toks.some((t) => text.indexOf(t) >= 0)), inName: inName }));
    }
    rows.sort((a, b) => b.score - a.score || (b.mtimeMs || 0) - (a.mtimeMs || 0) || String(a.name).localeCompare(String(b.name)) || String(a.rel).localeCompare(String(b.rel)));
    return { rows: rows.slice(0, lim), total: rows.length, limit: lim, tookMs: Date.now() - started };
  }
  /* Counts of one folder in a remembered folder list. dir is a relative folder path ('' is the root folder).
     files: [{ rel }] (or relative path strings), dirs: relative folder paths. Same shape as js/counts.js counts. */
  function dirCounts(files, dirs, dir) {
    const base = normRel(dir || '');
    const prefix = base ? base + '/' : '';
    const fileRels = [];
    for (const f of files || []) {
      const rel = normRel(typeof f === 'string' ? f : (f && f.rel));
      if (rel) fileRels.push(rel);
    }
    const folders = new Set();
    for (const x of dirs || []) { const rel = normRel(x); if (rel) folders.add(rel); }
    for (const rel of fileRels) {
      let cur = rel;
      while (cur.includes('/')) { cur = cur.slice(0, cur.lastIndexOf('/')); if (cur) folders.add(cur); }
    }
    let nFiles = 0, treeFiles = 0, nFolders = 0, treeFolders = 0;
    for (const rel of fileRels) {
      if (base && !rel.startsWith(prefix)) continue;
      treeFiles++;
      if (!rel.slice(prefix.length).includes('/')) nFiles++;
    }
    for (const rel of folders) {
      if (base && !rel.startsWith(prefix)) continue;
      const rest = rel.slice(prefix.length);
      if (!rest) continue;
      treeFolders++;
      if (!rest.includes('/')) nFolders++;
    }
    return { files: nFiles, folders: nFolders, items: nFiles + nFolders, treeFiles: treeFiles, treeFolders: treeFolders, treeItems: treeFiles + treeFolders, complete: true };
  }
  /* Folder hits for a search in remembered folders. rows: [{ folderId, folderName, rel, name }].
     Every search word must be in the folder name or its path (mode 'all'), or the full search text (mode 'phrase'). */
  function folderHits(rows, q, opts) {
    const started = Date.now();
    const o = opts || {}, lim = Math.max(1, Number(o.limit) || 20), mode = o.mode || 'all';
    const toks = tokens(q), phrase = String(q || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const hits = [];
    for (const f of rows || []) {
      if (!f) continue;
      const name = String(f.name || '').toLowerCase();
      const path = ((f.folderName || '') + '/' + (f.rel || '')).toLowerCase();
      const all = name + ' ' + path;
      let score = 0, ok = true, inName = false;
      if (!toks.length && !phrase) ok = false;
      else if (mode === 'phrase') {
        ok = all.indexOf(phrase) >= 0;
        inName = name.indexOf(phrase) >= 0;
        score += inName ? 4 : 0; score += ok ? 2 : 0;
      } else {
        for (const t of toks) {
          const a = name.indexOf(t) >= 0, b = path.indexOf(t) >= 0;
          if (!a && !b) { ok = false; break; }
          if (a) { inName = true; score += 4; }
          if (b) score += 2;
        }
      }
      if (!ok) continue;
      hits.push(Object.assign({}, f, { score: score, inName: inName }));
    }
    hits.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)) || String(a.rel).localeCompare(String(b.rel)));
    return { rows: hits.slice(0, lim), total: hits.length, limit: lim, tookMs: Date.now() - started };
  }
  /* Put one viewed document on top of the history list, replace an older row with the same id, keep at most cap rows. */
  function mergeViews(list, rec, cap) {
    const max = Math.max(1, Number(cap) || 600);
    const id = String((rec && rec.id) || '');
    const rest = (list || []).filter((x) => x && String(x.id) !== id);
    return [rec].concat(rest).sort((a, b) => (b.lastViewedAt || 0) - (a.lastViewedAt || 0)).slice(0, max);
  }
  function when(ts, now) {
    const t = Number(ts) || 0, n = now == null ? Date.now() : Number(now);
    if (!t) return 'unknown time';
    const min = Math.floor(Math.max(0, n - t) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    const h = Math.floor(min / 60);
    if (h < 24) return h + ' h ago';
    const days = Math.floor(h / 24);
    if (days === 1) return 'yesterday';
    if (days < 7) return days + ' days ago';
    const d = new Date(t), p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  const api = { TEXT_EXT, extOf, isTextName, tokens, normRel, dirsFromRels, snippet, searchDocs, dirCounts, folderHits, mergeViews, when };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
