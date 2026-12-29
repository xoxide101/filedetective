/* FileCraft Tables — CSV / TSV / JSON / spreadsheet-cell helpers.
   Browser and Node. API: window.FileCraftTables = { parse, parseAuto, toDelimited, toCSV, toTSV, rowsToJSON, jsonToRows, cellsToRows, htmlTable, grid } */
(function (root) {
  'use strict';

  const MAX_ROWS = 50000;
  const MAX_CELLS = 2000000;

  /* Parse delimited text into rows of strings. Handles quotes ("" inside quotes), CRLF and LF. */
  function parse(text, delim) {
    delim = delim || ',';
    const s = String(text == null ? '' : text);
    const rows = [];
    let row = [], cell = '', inQ = false, cells = 0, truncated = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQ) {
        if (c === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; }
          else inQ = false;
        } else cell += c;
        continue;
      }
      if (c === '"' && cell === '') { inQ = true; continue; }
      if (c === delim) {
        row.push(cell); cell = '';
        cells++;
        continue;
      }
      if (c === '\r') { if (s[i + 1] === '\n') i++; c; /* fall through as newline */ }
      if (c === '\n' || c === '\r') {
        row.push(cell); cell = '';
        rows.push(row); row = [];
        cells += 1;
        if (rows.length >= MAX_ROWS || cells >= MAX_CELLS) { truncated = true; break; }
        continue;
      }
      cell += c;
    }
    if (!truncated && (cell !== '' || row.length)) { row.push(cell); rows.push(row); }
    // drop a trailing empty row (from a final newline)
    if (rows.length > 1) {
      const last = rows[rows.length - 1];
      if (last.length === 1 && last[0] === '') rows.pop();
    }
    return { rows, delim, rowCount: rows.length, colCount: rows.reduce((m, r) => Math.max(m, r.length), 0), truncated };
  }

  /* Pick the best delimiter for a text. */
  function parseAuto(text) {
    const sample = String(text || '').split(/\r?\n/).filter((l) => l !== '').slice(0, 12);
    if (!sample.length) return { rows: [], delim: ',', rowCount: 0, colCount: 0, truncated: false };
    let best = ',', bestScore = -1;
    for (const d of ['\t', ',', ';', '|']) {
      const counts = sample.map((l) => l.split(d).length);
      const max = Math.max.apply(null, counts);
      const same = counts.filter((c) => c === max).length;
      const score = max > 1 ? same / counts.length * 1000 + max : 0;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    if (bestScore <= 0) best = ',';
    return parse(text, best);
  }

  function cellText(v) {
    if (v === null || v === undefined) return '';
    return String(v);
  }
  function quoteCell(v, d) {
    const s = cellText(v);
    if (s.includes('"') || s.includes('\n') || s.includes('\r') || s.includes(d) || (s && (s[0] === ' ' || s[s.length - 1] === ' '))) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }
  function toDelimited(rows, d) {
    return (rows || []).map((r) => (r || []).map((c) => quoteCell(c, d)).join(d)).join('\r\n') + '\r\n';
  }
  const toCSV = (rows) => toDelimited(rows, ',');
  const toTSV = (rows) => toDelimited(rows, '\t');

  /* Rows with a header in row 1 -> JSON text of objects. No header look -> JSON text of rows. */
  function rowsToJSON(rows, opts) {
    opts = opts || {};
    rows = (rows || []).filter((r) => r && r.some((c) => cellText(c).trim() !== ''));
    if (!rows.length) return '[]';
    let header = opts.header;
    if (header === undefined) {
      const first = rows[0];
      const allText = first.every((c) => cellText(c).trim() !== '' && !/^-?\d+(\.\d+)?$/.test(cellText(c).trim()));
      const uniq = new Set(first.map((c) => cellText(c).trim())).size === first.length;
      header = rows.length > 1 && first.length > 1 && allText && uniq;
    }
    if (header) {
      const keys = rows[0].map((c) => cellText(c).trim() || 'column');
      const out = rows.slice(1).map((r) => {
        const o = {};
        keys.forEach((k, i) => { o[k] = r[i] === undefined ? null : r[i]; });
        return o;
      });
      return JSON.stringify(out, null, 2);
    }
    return JSON.stringify(rows, null, 2);
  }

  /* JSON text -> rows of strings. Accepts [[...], ...] or [{...}, ...]. Returns { rows, error }. */
  function jsonToRows(text) {
    let data;
    try { data = JSON.parse(String(text)); } catch (e) { return { rows: null, error: 'The text is not valid JSON: ' + e.message }; }
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      // a wrapper object with one array (common in exports): use that array
      const keys = Object.keys(data);
      const arrKey = keys.find((k) => Array.isArray(data[k]));
      if (arrKey) data = data[arrKey];
      else return { rows: [['key', 'value']].concat(keys.map((k) => [k, typeof data[k] === 'object' && data[k] !== null ? JSON.stringify(data[k]) : String(data[k])])), error: null };
    }
    if (!Array.isArray(data)) return { rows: null, error: 'The JSON is a single value, not a list or table.' };
    if (!data.length) return { rows: [['(empty list)']], error: null };
    if (data.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      const keys = [];
      for (const o of data) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
      const rows = [keys];
      for (const o of data) rows.push(keys.map((k) => {
        const v = o[k];
        if (v === undefined || v === null) return '';
        return typeof v === 'object' ? JSON.stringify(v) : String(v);
      }));
      return { rows, error: null };
    }
    if (data.every((x) => Array.isArray(x))) {
      const rows = data.map((r) => r.map((v) => (v === null || v === undefined) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)));
      return { rows, error: null };
    }
    // list of simple values
    return { rows: [['value']].concat(data.map((v) => [v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)])), error: null };
  }

  /* CraftWorksImport cell map {A1: value, B2: ...} -> rows. */
  function colOf(ref) {
    const m = /^([A-Z]+)(\d+)$/.exec(String(ref).toUpperCase());
    if (!m) return null;
    let c = 0;
    for (let i = 0; i < m[1].length; i++) c = c * 26 + (m[1].charCodeAt(i) - 64);
    return { c: c - 1, r: Number(m[2]) - 1 };
  }
  function cellsToRows(cells) {
    if (!cells || typeof cells !== 'object') return [];
    let maxR = -1, maxC = -1;
    const put = [];
    for (const k of Object.keys(cells)) {
      const p = colOf(k);
      if (!p) continue;
      if (p.r > 5000 || p.c > 200) continue;
      put.push([p.r, p.c, cells[k]]);
      if (p.r > maxR) maxR = p.r;
      if (p.c > maxC) maxC = p.c;
    }
    if (maxR < 0) return [];
    const rows = [];
    for (let r = 0; r <= maxR; r++) { const row = new Array(maxC + 1); for (let c = 0; c <= maxC; c++) row[c] = ''; rows.push(row); }
    for (const [r, c, v] of put) rows[r][c] = cellText(v);
    return rows;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function htmlTable(rows, opts) {
    opts = opts || {};
    const maxR = opts.maxRows || 1000, maxC = opts.maxCols || 100;
    rows = rows || [];
    let h = '<table class="fc-grid">';
    rows.slice(0, maxR).forEach((r, i) => {
      h += '<tr>';
      for (let c = 0; c < Math.min(maxC, Math.max(r.length, 0)); c++) {
        const tag = i === 0 && opts.header !== false ? 'th' : 'td';
        h += '<' + tag + '>' + esc(r[c] == null ? '' : r[c]) + '</' + tag + '>';
      }
      h += '</tr>';
    });
    return h + '</table>';
  }

  const api = { parse, parseAuto, toDelimited, toCSV, toTSV, rowsToJSON, jsonToRows, cellsToRows, htmlTable, MAX_ROWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftTables = api;
})(typeof window !== 'undefined' ? window : globalThis);
