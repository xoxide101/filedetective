'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/tables.js');

test('parse CSV with quotes, escaped quotes and commas in cells', () => {
  const t = T.parse('name,note\nAda,"said ""hi"", then left"\nGrace,"plain"\n', ',');
  assert.equal(t.rowCount, 3);
  assert.equal(t.colCount, 2);
  assert.deepEqual(t.rows[0], ['name', 'note']);
  assert.equal(t.rows[1][1], 'said "hi", then left');
  assert.equal(t.rows[2][0], 'Grace');
});

test('parse handles CRLF, trailing newline and missing final newline', () => {
  const a = T.parse('a,b\r\n1,2\r\n', ',');
  assert.deepEqual(a.rows, [['a', 'b'], ['1', '2']]);
  const b = T.parse('a,b\n1,2', ',');
  assert.deepEqual(b.rows, [['a', 'b'], ['1', '2']]);
  const c = T.parse('a\tb\n1\t2\n', '\t');
  assert.deepEqual(c.rows, [['a', 'b'], ['1', '2']]);
});

test('parseAuto picks tab, comma, semicolon and pipe', () => {
  assert.equal(T.parseAuto('a\tb\n1\t2\n').delim, '\t');
  assert.equal(T.parseAuto('a,b\n1,2\n').delim, ',');
  assert.equal(T.parseAuto('a;b;c\n1;2;3\n').delim, ';');
  assert.equal(T.parseAuto('a|b\n1|2\n').delim, '|');
  const r = T.parseAuto('a,b,c\n1,2,3\n4,5,6\n');
  assert.equal(r.delim, ',');
  assert.equal(r.colCount, 3);
});

test('toCSV and toTSV quote when needed', () => {
  const rows = [['name', 'note'], ['Ada', 'a,b'], ['Bob', 'say "hi"'], ['Cyd', 'line\nbreak']];
  const csv = T.toCSV(rows);
  assert.equal(csv, 'name,note\r\nAda,"a,b"\r\nBob,"say ""hi"""\r\nCyd,"line\nbreak"\r\n');
  const back = T.parse(csv, ',');
  assert.deepEqual(back.rows, rows);
  const tsv = T.toTSV([['a', 'x\ty'], ['b', 'c']]);
  assert.ok(tsv.includes('"x\ty"'));
  assert.deepEqual(T.parse(tsv, '\t').rows, [['a', 'x\ty'], ['b', 'c']]);
});

test('rowsToJSON uses a header row and jsonToRows round trips', () => {
  const rows = [['Name', 'Type', 'Depth cm'], ['Basil', 'Herb', '1'], ['Carrot', 'Root', '2']];
  const json = T.rowsToJSON(rows);
  const back = JSON.parse(json);
  assert.deepEqual(back, [{ Name: 'Basil', Type: 'Herb', 'Depth cm': '1' }, { Name: 'Carrot', Type: 'Root', 'Depth cm': '2' }]);
  const out = T.jsonToRows(json);
  assert.equal(out.error, null);
  assert.deepEqual(out.rows, rows);
});

test('rowsToJSON without a header exports plain rows', () => {
  const rows = [['1', '2'], ['3', '4']];
  assert.deepEqual(JSON.parse(T.rowsToJSON(rows)), rows);
});

test('jsonToRows errors and single-object handling', () => {
  assert.match(T.jsonToRows('{bad').error, /not valid JSON/);
  assert.match(T.jsonToRows('42').error, /single value/);
  assert.deepEqual(T.jsonToRows('[1,2,3]').rows, [['value'], ['1'], ['2'], ['3']]);
  const kv = T.jsonToRows('{"name":"Lib","books":["a","b"]}');
  assert.equal(kv.error, null);
  const wrapped = T.jsonToRows('{"name":"Lib","items":[{"a":1},{"a":2}]}');
  assert.deepEqual(wrapped.rows, [['a'], ['1'], ['2']]);
  const single = T.jsonToRows('{"name":"Lib","year":2026}');
  assert.deepEqual(single.rows, [['key', 'value'], ['name', 'Lib'], ['year', '2026']]);
  const nested = T.jsonToRows('[{"a":{"x":1}},{"a":null}]');
  assert.deepEqual(nested.rows, [['a'], ['{"x":1}'], ['']]);
});

test('cellsToRows builds a grid from A1 keys', () => {
  const rows = T.cellsToRows({ A1: 'Name', B1: 'Qty', A2: 'Pen', C2: '5' });
  assert.deepEqual(rows, [['Name', 'Qty', ''], ['Pen', '', '5']]);
  assert.deepEqual(T.cellsToRows({}), []);
  const wide = T.cellsToRows({ AA1: 'far' });
  assert.equal(wide[0][26], 'far');
});

test('htmlTable escapes and limits rows and columns', () => {
  const html = T.htmlTable([['<b>', 'x'], ['1', '&']], { maxRows: 1 });
  assert.equal(html, '<table class="fc-grid"><tr><th>&lt;b&gt;</th><th>x</th></tr></table>');
  const wide = T.htmlTable([['a', 'b', 'c']], { maxCols: 2 });
  assert.ok(!wide.includes('<th>c</th>'));
});
