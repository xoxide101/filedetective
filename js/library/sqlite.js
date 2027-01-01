/* Minimal read-only SQLite table reader (no SQL), enough to list the rows of
   another app's library database. Browser and Node. API: window.FileCraftSqlite */
(function (root) {
  'use strict';

  const MAX_ROWS = 500000;

  function open(bytes) {
    if (bytes.length < 512 || String.fromCharCode.apply(null, bytes.subarray(0, 15)) !== 'SQLite format 3') throw new Error('Not an SQLite database.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pageSize = view.getUint16(16) === 1 ? 65536 : view.getUint16(16);
    const usable = pageSize - bytes[20];
    if (pageSize < 512 || usable < 480) throw new Error('The database header is damaged.');
    const decoder = new TextDecoder(['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][view.getUint32(56)] || 'utf-8');
    const pages = Math.floor(bytes.length / pageSize);

    function varint(at) {
      let v = 0;
      for (let i = 0; i < 8; i++) {
        const b = bytes[at + i];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return [v, at + i + 1];
      }
      return [v * 256 + bytes[at + 8], at + 9];
    }

    function payload(at, size) {
      const max = usable - 35;
      if (size <= max) return bytes.subarray(at, at + size);
      if (size > bytes.length) throw new Error('The database is damaged.');
      const min = Math.floor(((usable - 12) * 32) / 255) - 23;
      const k = min + ((size - min) % (usable - 4));
      const local = k <= max ? k : min;
      const out = new Uint8Array(size);
      out.set(bytes.subarray(at, at + local));
      let done = local, next = view.getUint32(at + local);
      while (done < size) {
        if (next < 1 || next > pages) throw new Error('The database is damaged.');
        const page = (next - 1) * pageSize, n = Math.min(usable - 4, size - done);
        out.set(bytes.subarray(page + 4, page + 4 + n), done);
        done += n;
        next = view.getUint32(page);
      }
      return out;
    }

    function value(data, at, type) {
      if (type === 0) return [null, at];
      if (type === 8 || type === 9) return [type - 8, at];
      if (type === 7) return [new DataView(data.buffer, data.byteOffset + at, 8).getFloat64(0), at + 8];
      if (type >= 12) {
        const n = (type - 12) >> 1, part = data.subarray(at, at + n);
        return [type % 2 ? decoder.decode(part) : part, at + n];
      }
      const n = [0, 1, 2, 3, 4, 6, 8][type] || 0;
      let v = n && data[at] & 0x80 ? -1 : 0;
      for (let i = 0; i < n; i++) v = v * 256 + data[at + i];
      return [v, at + n];
    }

    function record(data) {
      let head = 0, headerSize = 0;
      const read = () => {
        let v = 0, b;
        do { b = data[head++]; v = v * 128 + (b & 0x7f); } while (b & 0x80 && head < data.length);
        return v;
      };
      headerSize = read();
      const out = [];
      let at = headerSize;
      while (head < headerSize && head < data.length) {
        const [v, next] = value(data, at, read());
        out.push(v);
        at = next;
      }
      return out;
    }

    /* [rowid, columns] for every row of the b-tree rooted at a page. */
    function walk(rootPage) {
      const rows = [], seen = new Set(), todo = [rootPage];
      while (todo.length) {
        const number = todo.pop();
        if (number < 1 || number > pages || seen.has(number)) continue;
        seen.add(number);
        const page = (number - 1) * pageSize, head = page + (number === 1 ? 100 : 0);
        const type = bytes[head], cells = view.getUint16(head + 3);
        if (type === 0x05) {
          todo.push(view.getUint32(head + 8));
          for (let i = cells - 1; i >= 0; i--) todo.push(view.getUint32(page + view.getUint16(head + 12 + i * 2)));
        } else if (type === 0x0d) {
          for (let i = 0; i < cells; i++) {
            const [size, afterSize] = varint(page + view.getUint16(head + 8 + i * 2));
            const [rowid, start] = varint(afterSize);
            rows.push([rowid, record(payload(start, size))]);
            if (rows.length > MAX_ROWS) throw new Error('The database has too many rows.');
          }
        }
      }
      return rows;
    }

    const schema = walk(1).map((r) => r[1]).filter((c) => c[0] === 'table');

    /* Rows of a table as objects keyed by column name; [] when the table does not exist. */
    function table(name) {
      const entry = schema.find((c) => String(c[1]).toLowerCase() === name.toLowerCase());
      if (!entry) return [];
      const columns = columnsOf(String(entry[4] || ''));
      return walk(entry[3]).map(([rowid, values]) => {
        const row = {};
        columns.forEach((col, i) => { row[col.name] = col.rowid && values[i] == null ? rowid : values[i]; });
        return row;
      });
    }

    return { table };
  }

  function columnsOf(sql) {
    const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')).replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
    const parts = [];
    let depth = 0, quote = '', from = 0;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && !depth) { parts.push(body.slice(from, i)); from = i + 1; }
    }
    parts.push(body.slice(from));
    return parts.map((p) => p.trim()).filter((p) => p && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(p))
      .map((p) => ({ name: p.split(/\s+/)[0].replace(/^["'`[]|["'`\]]$/g, ''), rowid: /\bINTEGER\s+PRIMARY\s+KEY\b/i.test(p) }));
  }

  root.FileCraftSqlite = { open };
  if (typeof module !== 'undefined') module.exports = root.FileCraftSqlite;
})(typeof window !== 'undefined' ? window : globalThis);
