#!/usr/bin/env node
/* FileCraft type checker.
   For every extension in js/types.js that claims byte or text detection, this script makes a small
   valid test file, runs the detector on it, and ticks the entry off (v: 1) only if the detector
   names the right type, agrees with the file name, and is not guessing.
   It also writes docs/extensions.csv and docs/EXTENSIONS.md.
   Usage: node tools/check-types.js [--no-write] */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Types = require(path.join(ROOT, 'js/types.js'));
const I = require(path.join(ROOT, 'js/identify.js'));

const TF = require(path.join(ROOT, 'js/testfiles.js'));

/* One test file per extension comes from js/testfiles.js, the same file the Extension list makes. */
async function validate(t) {
  if (t.how === 'name') return { ok: false, nameOnly: true, detail: 'no byte signature; the name is the only clue' };
  if (!TF.has(t)) return { ok: false, detail: 'the checker has no test file for this entry' };
  const s = await TF.build(t, Types.types);
  if (!s) return { ok: false, detail: 'the checker has no test file for this entry' };
  const name = 'sample.' + t.ext;
  let v;
  try {
    v = I.identify(s.bytes, name);
  } catch (e) {
    return { ok: false, detail: 'detector threw: ' + e.message };
  }
  if (t.how === 'alias') {
    const want = I.canonExt(t.aliasOf);
    if (I.canonExt(v.ext) !== want) return { ok: false, detail: 'alias sample found as \"' + (v.ext || v.family) + '\", expected ' + want };
    if (v.nameMatches !== true) return { ok: false, detail: 'name did not agree (nameMatches=' + v.nameMatches + ')' };
    if (v.confidence === 'guess') return { ok: false, detail: 'detector guessed' };
    return { ok: true, detail: 'found as ' + v.ext + ' (' + v.family + ')' };
  }
  if (v.ext !== t.ext) return { ok: false, detail: 'found as \"' + (v.ext || v.family) + '\" [' + v.evidence + '], expected ' + t.ext };
  if (v.kind !== t.kind) return { ok: false, detail: 'kind is ' + v.kind + ', catalog says ' + t.kind };
  if (v.nameMatches !== true) return { ok: false, detail: 'name did not agree (nameMatches=' + v.nameMatches + ')' };
  if (v.confidence === 'guess') return { ok: false, detail: 'detector guessed (' + v.evidence + ')' };
  return { ok: true, detail: 'found as ' + v.ext + ' (' + v.family + ')' };
}
async function main() {
const rows = [];
let fails = 0;
for (const t of Types.types) {
  const r = await validate(t);
  const validated = r.ok ? 1 : 0;
  if (!r.ok && !r.nameOnly) fails++;
  rows.push({ t, ok: r.ok, nameOnly: !!r.nameOnly, detail: r.detail, validated });
}
const checked = rows.filter((x) => x.ok).length;
const nameOnly = rows.filter((x) => x.nameOnly).length;
const broken = rows.filter((x) => !x.ok && !x.nameOnly);

/* ---- update js/types.js flags ---- */
const noWrite = process.argv.includes('--no-write');
if (!noWrite) {
  const file = path.join(ROOT, 'js/types.js');
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const entryLines = [];
  lines.forEach((ln, i) => { if (ln.startsWith("    { ext: '")) entryLines.push(i); });
  if (entryLines.length !== rows.length) throw new Error('types.js has ' + entryLines.length + ' catalog lines but ' + rows.length + ' entries');
  let changed = 0;
  rows.forEach((row, k) => {
    const idx = entryLines[k];
    const next = lines[idx].replace(/\bv: [01]\b/, 'v: ' + row.validated);
    if (next !== lines[idx]) { lines[idx] = next; changed++; }
    row.t.v = row.validated;
  });
  fs.writeFileSync(file, lines.join('\n'));
  console.log('types.js: ' + changed + ' check mark(s) changed');

  /* ---- docs/extensions.csv ---- */
  const csvCell = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
  const csv = ['extension,name,mime,kind,group,detected_by,preview,convert,checked,alias_of,note,app,todo'];
  for (const { t, ok } of rows) {
    csv.push([t.ext, t.name, t.mime, t.kind, t.group, t.how, t.pv, t.cv, ok ? 'yes' : 'no', t.aliasOf, t.note, t.app, t.todo].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(ROOT, 'docs/extensions.csv'), csv.join('\n') + '\n');

  /* ---- docs/EXTENSIONS.md ---- */
  const howLabel = { bytes: 'Bytes', text: 'Text', alias: 'Alias', name: 'Name only' };
  const md = [];
  md.push('# FileCraft extension list');
  md.push('');
  md.push('This list is made from `js/types.js`. Every extension with **Bytes**, **Text** or **Alias** has a made test file in `js/testfiles.js` (the same file the Extension list makes). The checker runs the detector on that file and ticks the entry off only when the detector finds the right type, agrees with the file name, and does not guess. Every **Name only** row also has a small sample file in `js/testfiles.js`; the detector must still say "Name only" for it.');
  md.push('');
  md.push('Run `node tools/check-types.js` in `apps/filecraft` to check again and rewrite this file. `npm test` runs it too.');
  md.push('');
  md.push('| Count | Number |');
  md.push('| --- | ---: |');
  md.push('| Extensions in the list | ' + rows.length + ' |');
  md.push('| Checked with a test file | ' + checked + ' |');
  md.push('| Checked: from bytes | ' + rows.filter((x) => x.ok && x.t.how === 'bytes').length + ' |');
  md.push('| Checked: from text | ' + rows.filter((x) => x.ok && x.t.how === 'text').length + ' |');
  md.push('| Checked: alias of a checked type | ' + rows.filter((x) => x.ok && x.t.how === 'alias').length + ' |');
  md.push('| Name only (no byte test yet) | ' + nameOnly + ' |');
  md.push('| Failing | ' + broken.length + ' |');
  md.push('');
  md.push('- **Bytes**: the detector finds this type from a byte signature or file structure.');
  md.push('- **Text**: the detector finds this type from readable text.');
  md.push('- **Alias**: another file extension for a type in `alias_of`. The test file uses the same bytes.');
  md.push('- **Name only (unsupported)**: FileCraft has no byte test for it. The guess comes from the name alone and says "Name only". The **Sample** button makes a small sample file; it stays **Name only**.');
  md.push('- **Preview** and **Convert** show what FileCraft offers for that type. Every file can also be saved with the right name and as Base64.');
  md.push('- **Apps that open it** come from the public gist “Interactive Guide to File Extensions: Descriptions & Tools” by madhurimarawat (https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536), with our own picks for the 14 unsupported types and the 7 names added from the GeeksforGeeks page “File Formats with Types and Extensions” (https://www.geeksforgeeks.org/techtips/list-of-file-formats/). An alias name uses the apps of its type.');
  md.push('');
  const unsupported = rows.filter((x) => x.nameOnly);
  md.push('## Unsupported (name only) — ' + unsupported.length);
  md.push('');
  md.push('These extensions have no byte test yet. FileCraft knows the name only and marks them **Name only**. In the app, press **Unsupported** in the Extension list to see this list, with the same app and next step for each row. Each row has a **Sample** button that makes a small sample file; it stays **Name only**.');
  md.push('');
  md.push('| Extension | Type | Apps that open it | Next step |');
  md.push('| --- | --- | --- | --- |');
  for (const { t } of unsupported) md.push('| `.' + t.ext + '` | ' + t.name + ' | ' + (t.app || '—') + ' | ' + (t.todo || '—') + ' |');
  md.push('');
  let checkedGroups = Types.groups;
  for (const g of checkedGroups) {
    const list = rows.filter((x) => x.t.group === g);
    md.push('## ' + g + ' (' + list.length + ')');
    md.push('');
    md.push('| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |');
    md.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const { t, ok } of list) {
      const how = howLabel[t.how] + (t.aliasOf ? ' (.' + t.aliasOf + ')' : '');
      md.push('| `.' + t.ext + '` | ' + t.name + ' | ' + how + ' | ' + t.pv + ' | ' + t.cv + ' | ' + (t.app || '—') + ' | ' + (ok ? '✓' : '—') + ' |');
    }
    md.push('');
  }
  fs.writeFileSync(path.join(ROOT, 'docs/EXTENSIONS.md'), md.join('\n'));
}

console.log('FileCraft types: ' + rows.length + ' extensions; ' + checked + ' checked with a test file; ' + nameOnly + ' name only; ' + broken.length + ' failing.');
if (broken.length) {
  for (const b of broken) console.log('  FAIL .' + b.t.ext + ' [' + b.t.how + ']: ' + b.detail);
}
process.exitCode = broken.length ? 1 : 0;
}

main().catch((e) => { console.error(e && e.stack || e); process.exitCode = 1; });
