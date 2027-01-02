'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const doc = read('docs/CHANGES.md');

test('CHANGES.md has every FROM -> TO row and the key rules', () => {
  const rows = ['D1.1', 'D1.2', 'D1.3', 'D1.4', 'D1 limit', 'D2.1', 'D2.2', 'D2.3', 'D2.4', 'D3.1', 'D3.2', 'D3 limit',
    'D4', 'D5', 'D6', 'D7.1', 'D7.2', 'D7.3', 'D8.1', 'D8.2', 'D8.3', 'D8.4', 'D8.5',
    'D9', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18', 'A19', 'A20', 'A21', 'A22', 'A23', 'A24'];
  for (const id of rows) assert.ok(doc.includes('| **' + id + '** |'), 'row ' + id + ' is in CHANGES.md');
  for (const word of ['FROM', 'TO', 'no undo', 'No overwrite', 'preview and a confirm button', 'FileCraft-<db>-<tag>.filedb.json']) {
    assert.ok(doc.toLowerCase().includes(word.toLowerCase()), 'CHANGES.md mentions ' + word);
  }
});

test('CHANGES.md lists every disk write function and file', () => {
  const fns = ['cleanLibraryNames', 'writeDbFile', 'autoSaveFolderFiles', 'renameFolderFile', 'deleteFolderFile', 'clearData',
    'renameEntriesInDir', 'renameOneEntry', 'moveFileInDir', 'editTags', 'setCover', 'runTagSave', 'runTagUndo',
    'runAlbumCoverWrite', 'renameCaseEntry', 'undoPush', 'snapshot', 'walkHandle', 'scanInto', 'decodeAudioMono', 'tagBpmOne', 'runTagBpm', 'runTagBpmAll'];
  for (const fn of fns) assert.ok(doc.includes('`' + fn + '`'), 'CHANGES.md names ' + fn);
  const files = ['js/app.js', 'js/catalog-browser.js', 'js/tagwrite.js', 'js/albums.js', 'js/names.js', 'js/zip.js'];
  for (const f of files) assert.ok(doc.includes('`' + f + '`'), 'CHANGES.md names ' + f);
  for (const label of ['Rename in Case files', 'Save clean copies (ZIP)', 'Clean names…', 'Rename preview…', 'Undo last', 'Move copies to Duplicates']) {
    assert.ok(doc.includes(label), 'CHANGES.md names "' + label + '"');
  }
});

test('only the five listed files write to a folder handle', () => {
  const dir = path.join(ROOT, 'js');
  const writers = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.js$/.test(e.name)) continue;
      const src = fs.readFileSync(p, 'utf8');
      if (/createWritable|removeEntry\(/.test(src)) writers.push(path.relative(ROOT, p).replace(/\\/g, '/'));
    }
  };
  walk(dir);
  assert.deepEqual(writers.sort(), ['js/albums.js', 'js/app.js', 'js/catalog-browser.js', 'js/tagwrite.js', 'js/undolog.js']);
  for (const w of writers) assert.ok(doc.includes('`' + w + '`'), 'CHANGES.md names writer ' + w);
});

test('limits in CHANGES.md match the code', () => {
  const app = read('js/app.js');
  const cb = read('js/catalog-browser.js');
  const zip = read('js/zip.js');
  const names = read('js/names.js');
  const albums = read('js/albums.js');
  /* clean names: 5000 pairs per run */
  assert.ok(cb.includes('list.length > 5000'), 'code limit 5000 pairs');
  assert.ok(doc.includes('**5000**'), 'doc limit 5000 pairs');
  /* tag editor: 300 files */
  assert.ok(app.includes('list.slice(0, 300)'), 'code limit 300 tag editor files');
  assert.ok(doc.includes('**300**'), 'doc limit 300 tag editor files');
  /* undo history: 100 entries, ZIP copies up to 64 MB */
  const undolog = read('js/undolog.js');
  assert.ok(undolog.includes('KEEP = 100') && doc.includes('**100**'), 'undo history limit');
  assert.ok(undolog.includes('ZIP_BACKUP_MAX = 64 * 1024 * 1024') && doc.includes('**64 MB**'), 'undo ZIP copy limit');
  assert.ok(undolog.includes("'filecraft-history'") && doc.includes('filecraft-history'), 'undo store name');
  /* zip: 200 MB per entry, 512 MB total */
  assert.ok(/MAX_ENTRY\s*=\s*200\s*\*\s*1024\s*\*\s*1024/.test(zip), 'code MAX_ENTRY 200 MB');
  assert.ok(/MAX_TOTAL\s*=\s*512\s*\*\s*1024\s*\*\s*1024/.test(zip), 'code MAX_TOTAL 512 MB');
  assert.ok(doc.includes('**200 MB**') && doc.includes('**512 MB**'), 'doc zip limits');
  /* names: 255 max, 120 short */
  assert.ok(/SAVE_MAX_LEN\s*=\s*255/.test(names) && doc.includes('**255**'), 'max name length 255');
  assert.ok(/MAX_LEN\s*=\s*120/.test(names) && doc.includes('**120**'), 'short name length 120');
  /* album rename temp prefix */
  assert.ok(albums.includes("'.fc-rename-'") && doc.includes('.fc-rename-'), 'album rename temp name');
  /* duplicates folder */
  assert.ok(app.includes("'Duplicates/'") && doc.includes('Duplicates/'), 'duplicates folder');
  /* database auto-save during clean: every 4 items, 1.5 s */
  assert.ok(cb.includes('done.length % 4 !== 0'), 'code save every 4 items');
  assert.ok(cb.includes('> 1500'), 'code save at most each 1.5 s');
  assert.ok(doc.includes('**4**') && doc.includes('**1.5 s**'), 'doc auto-save cadence');
  /* folder database file name and walk skip */
  assert.ok(cb.includes("'FileCraft-' + slugify(db.name) + '-' + TAG + '.filedb.json'"), 'code db file name');
  assert.ok(doc.includes('.filedb.json'), 'doc db file name');
  /* tag formats */
  for (const fmt of ['MP3', 'FLAC', 'M4A/MP4', 'Ogg Vorbis/Opus', 'WAV', 'AIFF', 'WMA']) assert.ok(doc.includes(fmt), 'doc tag format ' + fmt);
  /* Build 94: track 01..99 / 001..999, disc number/total, own BPM analyzer */
  const bpm = read('js/bpm.js');
  assert.ok(doc.includes('**01 to 99**') && doc.includes('**001 to 999**') && doc.includes('`1/1`, `1/2`, `2/2`'), 'doc track and disc format');
  assert.ok(bpm.includes('MIN_BPM = 60, MAX_BPM = 200') && doc.includes('60–200 BPM'), 'doc BPM range');
  assert.ok(bpm.includes('FPS = 200') && bpm.includes('HARMONICS'), 'BPM analyzer is the own js/bpm.js');
  const idx = read('index.html');
  assert.ok(idx.includes('./js/bpm.js?v='), 'index loads js/bpm.js');
});

test('CHANGES.md and code cover the boolean type and name-language flags (Build 95)', () => {
  const flags = read('js/flags.js');
  const app = read('js/app.js');
  const names = read('js/names.js');
  const idx = read('index.html');
  assert.ok(doc.includes('| **A9** |') && doc.includes('**Inside**') && doc.includes('**Name**'), 'doc has the A9 flags row');
  assert.ok(doc.includes('`js/flags.js`') && doc.includes('`langFlag`') && doc.includes('`collectTreeMatches`'), 'doc code map names the flag helpers');
  assert.ok(flags.includes("id: 'music'") && flags.includes('matchesKind') && flags.includes('matchesLang'), 'flags.js has kind groups and boolean match');
  assert.ok(names.includes('function langFlag') && names.includes("en: 'English'"), 'names.js has the name language flag');
  assert.ok(app.includes('treeKinds') && app.includes('treeLangs') && app.includes('buildTreeFlagControls') && app.includes('fc-tree-kinds'), 'app.js wires the tick boxes');
  assert.ok(idx.includes('./js/flags.js?v=') && idx.includes('id="fc-tree-kinds"') && idx.includes('id="fc-tree-langs"'), 'index has the flag script and rows');
});

test('CHANGES.md and code cover folder views, album edit actions, real-file test and WAV tag read (Build 96)', () => {
  const flags = read('js/flags.js');
  const app = read('js/app.js');
  const albums = read('js/albums.js');
  const idx = read('index.html');
  assert.ok(doc.includes('| **A10** |') && doc.includes('**Views**') && doc.includes('**Music folders**'), 'doc has the A10 folder views row');
  assert.ok(doc.includes('| **A11** |') && doc.includes('**Album edit actions**') && doc.includes('**Set all rows**'), 'doc has the A11 album edit actions row');
  assert.ok(doc.includes('| **A12** |') && doc.includes('LIST INFO') && doc.includes('`ID3 ` chunk'), 'doc has the A12 WAV/AIFF read row');
  assert.ok(flags.includes('const VIEWS') && flags.includes('viewById') && flags.includes('viewFor'), 'flags.js has folder views');
  assert.ok(app.includes('applyTreeView') && app.includes('syncTreeFlagBoxes') && app.includes('fc-tree-views'), 'app.js wires folder views');
  assert.ok(app.includes('teAlbumSetAll') && app.includes('teAlbumNumberTracks') && app.includes('teAlbumFillFromFirst') && app.includes('te-all-set'), 'app.js has album edit actions');
  assert.ok(albums.includes('put(k, v, true)') && albums.includes('The ID3 chunk wins over an old LIST INFO chunk'), 'albums.js lets the ID3 chunk win over LIST INFO');
  assert.ok(idx.includes('id="fc-tree-views"') && idx.includes('./js/flags.js?v='), 'index has the folder views row');
  assert.ok(fs.existsSync(path.join(ROOT, 'test', 'real-files.test.js')) && fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'real', 'real-id3.mp3')), 'real-file test and fixtures exist');
});

test('CHANGES.md and code cover ID3v2.3 year, local Chromaprint, Opus, audio columns and Album names tags (Build 97)', () => {
  const tw = read('js/tagwrite.js'), app = read('js/app.js'), idx = read('index.html');
  assert.ok(doc.includes('| **D9** |') && doc.includes('`TYER`') && doc.includes('`TDRC`'), 'doc has the D9 TYER row');
  assert.ok(tw.includes("id3TextFrame('TYER'") && tw.includes("year: 'TDRC'"), 'tagwrite writes TYER in v2.3 and TDRC in v2.4');
  assert.ok(doc.includes('| **A13** |') && doc.includes('js/vendor/chromaprint/'), 'doc has the A13 Chromaprint row');
  assert.ok(app.includes('./js/vendor/chromaprint/index.js') && !app.includes('cdn.jsdelivr.net/npm/@unimusic'), 'Chromaprint loads from local vendor files');
  for (const f of ['index.js', 'chromaprint.js', 'chromaprint.wasm', 'LICENSE.md']) assert.ok(fs.existsSync(path.join(ROOT, 'js', 'vendor', 'chromaprint', f)), 'vendored ' + f);
  assert.ok(fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'real', 'real.opus')), 'real Opus fixture exists');
  assert.ok(doc.includes('| **A14** |') && app.includes('musicbrainzAlbumArtistId') && app.includes('folderTagCols'), 'doc A14 and the audio columns');
  assert.ok(doc.includes('| **A15** |') && app.includes('albumRowTagsHTML') && app.includes('fc-album-tags'), 'doc A15 and tags in Album names rows');
  assert.ok(doc.includes('| **A16** |') && read('js/albums.js').includes('function readFileTags') && fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'real', 'real-tail.m4a')), 'doc A16 and the full-file tag read fallback');
  assert.ok(doc.includes('| D9 |') && doc.includes('| A13 |') && doc.includes('| A14 |') && doc.includes('| A15 |') && doc.includes('| A16 |'), 'doc code map rows');
  assert.ok(idx.includes('./js/app.js?v='), 'index loads app.js with a version query');
});

test('CHANGES.md and code cover the LAN example and PDF eval fixes (Build 98)', () => {
  const app = read('js/app.js'), idx = read('index.html');
  assert.ok(doc.includes('| **A17** |') && doc.includes('| **A18** |'), 'doc has the Build 98 rows');
  assert.ok(!/(?:192\.168\.\d|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.)/.test(app), 'no private LAN address in app.js');
  assert.ok(app.includes('fileserver') && read('README.md').includes('fileserver'), 'generic example server name');
  assert.ok(/getDocument\(\{[^}]*isEvalSupported: false/.test(app), 'browser PDF calls turn eval off');
  assert.ok(idx.includes('./js/app.js?v='), 'index loads app.js with a version query');
  assert.ok(doc.includes('| A17 |') && doc.includes('| A18 |'), 'doc code map rows');
});

test('CHANGES.md and code cover the MIDI player (Build 99)', () => {
  const app = read('js/app.js'), idx = read('index.html'), types = read('js/types.js');
  const Midi = require('../js/midi.js');
  assert.ok(doc.includes('| **A19** |') && doc.includes('MIDI player'), 'doc has the A19 MIDI player row');
  assert.ok(doc.includes('| A19 |') && doc.includes('js/midi.js'), 'doc code map names the MIDI player');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'midi.js')) && fs.existsSync(path.join(ROOT, 'test', 'midi.test.js')), 'midi.js and its test exist');
  assert.ok(app.includes('function mountMidi(') && app.includes('function midiStop(') && app.includes('function isMidiEntry('), 'app has the MIDI player');
  assert.ok(idx.includes('./js/midi.js?v=') && idx.includes('id="fc-build">Build '), 'index loads midi.js for the current build');
  assert.ok(types.includes("ext: 'mid', name: 'MIDI music', mime: 'audio/midi', kind: 'audio', group: 'Sound', how: 'bytes', pv: 'MIDI player'"), 'types.js shows MIDI player as the preview');
  assert.ok(read('docs/EXTENSIONS.md').includes('| `.mid` | MIDI music | Bytes | MIDI player |'), 'EXTENSIONS.md lists the MIDI player');
  const r = Midi.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample.mid')));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.bpm, 120);
});

test('CHANGES.md and code cover the real-music MIDI fixture and the Discogs cover source (Build 100)', () => {
  const app = read('js/app.js'), alb = read('js/albums.js'), idx = read('index.html');
  const Midi = require('../js/midi.js');
  assert.ok(doc.includes('| **A20** |') && doc.includes('Discogs cover'), 'doc A20 Discogs cover');
  assert.ok(doc.includes('| A20 |') && doc.includes('js/albums.js'), 'doc code map A20');
  assert.ok(alb.includes('async function discogsRelease(') && alb.includes('discogsRelease,') && alb.includes('artwork: str(r.cover_image || r.thumb)'), 'albums.js has the Discogs cover source');
  assert.ok(alb.includes('return art.replace(/^http:\\/\\//i, \'https://\');'), 'webCoverUrl accepts a Discogs artwork link');
  assert.ok(app.includes('data-source="discogs"') && app.includes('Discogs cover…') && app.includes('A.discogsRelease(cov.releaseId'), 'app.js has the Discogs cover picker');
  assert.ok(idx.includes('id="fc-build">Build '), 'index has a build badge');
  assert.ok(fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'real-music.mid')) && fs.existsSync(path.join(ROOT, 'tools', 'make-midi-fixtures.py')), 'real-music MIDI fixture and builder');
  const r = Midi.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'real-music.mid')));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, 1);
  assert.equal(r.notes.length, 342);
  assert.equal(r.drums, true);
  assert.deepEqual(r.programs, [0, 32, 48]);
  assert.equal(r.tempos.length, 2);
});

test('CHANGES.md and code cover Discogs release details, retry countdown and cover thumbnails (Build 101)', () => {
  const app = read('js/app.js'), alb = read('js/albums.js'), css = read('app.css'), idx = read('index.html');
  assert.ok(doc.includes('| **A21** |') && doc.includes('Discogs result **Details…**'), 'doc A21');
  assert.ok(doc.includes('| A21 |') && doc.includes('coverSlotHTML'), 'doc code map A21');
  assert.ok(alb.includes('async function waitRetry(') && alb.includes('function retryNote(') && alb.includes('function discogsDetails('), 'albums.js retry and Discogs details helpers');
  assert.ok(alb.includes("waitRetry(res, attempt, 'Cover Art Archive', o.onRetry)"), 'Cover Art Archive retries with countdown');
  assert.ok(alb.includes("waitRetry(res, attempt, 'MusicBrainz', onRetry)") && alb.includes("waitRetry(res, attempt, 'Discogs', o.onRetry)"), 'MusicBrainz and Discogs retry with countdown');
  assert.ok(alb.includes('details: discogsDetails(data)'), 'discogsRelease returns release details');
  assert.ok(app.includes('album-discogs-details') && app.includes('function openDiscogsDetails(') && app.includes('Discogs release details'), 'Discogs details dialog');
  assert.ok(app.includes('function coverSlotHTML(') && app.includes('function hydrateCovers(') && app.includes('function folderCoverUrl(') && app.includes('function coverUrlForFile('), 'cover thumbnail helpers');
  assert.ok(app.includes("coverSlotHTML(() => folderCoverUrl(entry, node), 'fc-cov-hero')") && app.includes("coverSlotHTML(() => coverUrlForRec(fileRec), 'fc-cov-row')"), 'covers on folder header and track rows');
  assert.ok(app.includes('function retryText(') && app.includes('onRetry: onRetryCover'), 'UI passes the retry countdown callback');
  assert.ok(css.includes('.fc-covs.fc-cov-hero') && css.includes('.fc-covthumb'), 'cover thumbnail CSS');
  assert.ok(/id="fc-build">Build 1(0[1-9]|[1-9]\d)</.test(idx), 'index is Build 101 or later');
});

test('CHANGES.md and code cover picker Details and the folder cover scan limit (Build 102)', () => {
  const app = read('js/app.js'), idx = read('index.html');
  assert.ok(doc.includes('| **A22** |') && doc.includes('FOLDER_COVER_SCAN'), 'doc A22');
  assert.ok(doc.includes('| A22 |') && doc.includes('albumDetailsBack'), 'doc code map A22');
  assert.ok(app.includes('const FOLDER_COVER_SCAN = 20;') && app.includes('.slice(0, folderCoverLimit(node))'), 'folder cover scan limit 20');
  assert.ok(!app.includes('ALBUM_EXTS.test(f.name))).slice(0, 300)'), 'folder cover does not scan 300 audio files');
  assert.ok(app.includes('function albumDetailsBack(') && app.includes('data-from="pick"') && app.includes("btn.dataset.from === 'pick'"), 'Details in pick dialog returns to picker');
  assert.ok(app.includes("label: d.fromPick && state.albumPick ? 'Back to results' : 'Close'"), 'Back to results label');
  assert.ok(/id="fc-build">Build 1(0[2-9]|[1-9]\d)</.test(idx), 'index is Build 102 or later');
});

test('CHANGES.md and code cover backdrop, token buttons, MusicBrainz details, scan more covers, layouts and structure folders (Build 103)', () => {
  const app = read('js/app.js'), alb = read('js/albums.js'), tw = read('js/tagwrite.js'), css = read('app.css'), idx = read('index.html');
  assert.ok(doc.includes('| **A23** |') && doc.includes('cleanLayouts') && doc.includes('Layout folder (keep)'), 'doc A23');
  assert.ok(doc.includes('| A23 |') && doc.includes('dialogBackdropClose'), 'doc code map A23');
  assert.ok(app.includes('function dialogBackdropClose(') && app.includes('if (e.target === dlgEl) dialogBackdropClose();') && app.includes('if (state.dialog) { dialogBackdropClose(); return; }'), 'backdrop and Escape keep the picker');
  assert.ok(app.includes('album-discogs-test') && app.includes('album-discogs-forget') && alb.includes('async function discogsTestToken('), 'token test and forget buttons');
  assert.ok(app.includes('function openMbDetails(') && app.includes('function renderMbDetails(') && app.includes('album-mb-details') && app.includes('function msText('), 'MusicBrainz release details');
  assert.ok(app.includes('FOLDER_COVER_SCAN_MAX = 300') && app.includes('function folderCoverScanMore(') && app.includes('folder-cover-more') && app.includes('Scan more cover files'), 'scan more cover files');
  assert.ok(alb.includes("id: 'structure'") && alb.includes('STRUCTURE_RE') && alb.includes('function isStructureLevel('), 'layout folder (keep) level');
  assert.ok(app.includes("lv === 'structure' ? 'Kept name'"), 'Album names dialog keeps layout folder names');
  assert.ok(app.includes('function albumFolderCanLookup(') && app.includes('if (!albumFolderCanLookup(A, ctx.items[i])) continue;') && app.includes('ctx.items.some((it) => albumFolderCanLookup(A, it))'), 'Look up all skips kept layout folders');
  assert.ok(app.includes('TAG_LAYOUTS_KEY') && app.includes('tagLayoutsAll') && app.includes('tagLayoutOptionsHTML') && app.includes('te-layout-save') && app.includes('te-layout-del') && app.includes('fc-te-layout-name'), 'saved naming layouts');
  assert.ok(tw.includes('function cleanLayouts(') && tw.includes('cleanLayouts,'), 'cleanLayouts in tagwrite.js');
  assert.ok(css.includes('.fc-covs.fc-cov-hero.has + .fc-cov-more'), 'Scan more cover files CSS');
  assert.ok(/id="fc-build">Build 1(0[3-9]|[1-9]\d)</.test(idx), 'index is Build 103 or later');
});

test('CHANGES.md and code cover move into layout and layout folder names (Build 104)', () => {
  const app = read('js/app.js'), alb = read('js/albums.js'), css = read('app.css'), idx = read('index.html');
  assert.ok(doc.includes('| **A24** |') && doc.includes('Move into layout') && doc.includes('fc.layoutFolders.v1'), 'doc A24');
  assert.ok(doc.includes('| **D2.4** |') && doc.includes('| A24 |') && doc.includes('layoutTagsFor'), 'doc D2.4 and code map A24');
  assert.ok(alb.includes('const STRUCTURE_NAMES = [') && alb.includes('function cleanLayoutNames(') && alb.includes('function layoutTagsFor('), 'albums.js layout names and move tags');
  assert.ok(alb.includes('function guessLevel(name, custom)') && alb.includes('function resolveLevels(chain, stored, custom)'), 'custom layout folder names in guessLevel and resolveLevels');
  assert.ok(app.includes('LAYOUT_NAMES_KEY') && app.includes('layoutNamesAll') && app.includes('openLayoutNamesDialog') && app.includes('layoutNameAddFrom') && app.includes('layoutNameRemoveFrom') && app.includes('layout-names-open'), 'layout folder names UI');
  assert.ok(app.includes('data-action="album-folder-move"') && app.includes('openAlbumMove') && app.includes('albumMovePreview') && app.includes('albumMoveRun') && app.includes('MOVE_MASK_KEY') && app.includes('albumMoveSafePath'), 'Move into layout dialog');
  assert.ok(app.includes('moveFileInDir(dir, x.oldName, x.newName)'), 'Move into layout uses moveFileInDir');
  assert.ok(app.includes('resolveLevels(chain, albumLevelsAll(), layoutNamesAll())') && app.includes('guessLevel(d.name, layoutNamesAll())'), 'dialog passes the custom names');
  assert.ok(css.includes('.fc-layout-name-list') && css.includes('.fc-move-dup'), 'Build 104 CSS');
  assert.ok(/id="fc-build">Build 1(0[4-9]|[1-9]\d)</.test(idx), 'index is Build 104 or later');
});

test('the Library flow of Build 106: Back closes the reader, albums play through, search works on a selection', () => {
  const reader = read('js/reader/reader.js'), ui = read('js/library/ui.js'), idx = read('index.html');
  assert.ok(reader.includes("addEventListener('popstate'"), 'Back closes the reader');
  assert.ok(ui.includes('Play album') && ui.includes('function search_('), 'album play and search from a selection');
  assert.ok(/id="fc-build">Build 1(0[6-9]|[1-9]\d)</.test(idx), 'index is Build 106 or later');
  assert.ok(/const BUILD = 1(0[6-9]|[1-9]\d);/.test(read('js/app.js')), 'app.js writes the same number into the header');
});

test('File details has a Read tab, and the Library view previews the selected item without running its content', () => {
  const idx = read('index.html'), app = read('js/app.js'), ui = read('js/library/ui.js'), peek = read('js/library/preview.js');
  assert.ok(idx.includes('data-action="read"') && app.includes('FileCraftLibrary.canRead(entry.file.name)') && ui.includes('canRead, read'), 'Read tab');
  assert.ok(idx.includes('js/library/preview.js') && ui.includes('window.FileCraftPreview'), 'preview in the Library view');
  assert.ok(peek.includes("sandbox: ''") && peek.includes("default-src \\'none\\'"), 'preview frame has no scripts and no network');

});

test('CHANGES.md and code cover test files for all extensions (Build 105)', () => {
  const app = read('js/app.js'), tf = read('js/testfiles.js'), idx = read('index.html'), css = read('app.css');
  assert.ok(doc.includes('| **A25** |') && doc.includes('| A25 |') && doc.includes('js/testfiles.js'), 'doc A25 and code map');
  assert.ok(tf.includes('FileCraftTestFiles') && tf.includes('async function makeAll') && tf.includes('function bmpPicture(') && tf.includes('async function buildZip('), 'testfiles.js module');
  assert.ok(app.includes('function makeTypeTestFiles(') && app.includes("if (a === 'types-make-one')") && app.includes("if (a === 'types-make-all')") && app.includes('TestFiles.build(list[i], all)'), 'Extension list test file actions');
  assert.ok(app.includes('addFiles(files, { byNameOnly: true })') && app.includes('opts.byNameOnly') && doc.includes('`byNameOnly`'), 'test files add by name only');
  assert.ok(css.includes('.fc-tmake') && css.includes('.fc-types-make'), 'test file buttons CSS');
  assert.ok(idx.includes('id="fc-types-make-all"') && /\.\/js\/testfiles\.js\?v=10[5-8]/.test(idx) && /id="fc-build">Build 1(0[5-9]|[1-9]\d)</.test(idx), 'index Build 105 or later');
  assert.ok(read('test/testfiles.test.js').includes('BMP test file is a real 64 x 40 picture'), 'testfiles test exists');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'testfiles.js')), 'testfiles.js exists');
});

test('CHANGES.md and code cover name-only samples and real ZIP package parts (Build 107)', () => {
  const app = read('js/app.js'), tf = read('js/testfiles.js'), idx = read('index.html');
  assert.ok(doc.includes('| **A25** |') && doc.includes('name-only sample'), 'doc A25 names name-only samples');
  assert.ok(tf.includes('function nameOnlyBytes(') && tf.includes('FileCraft name-only sample') && tf.includes("if (type.how === 'name') return true;"), 'name-only sample builder');
  assert.ok(tf.includes('function contentTypesXml(') && tf.includes('function rootRels(') && tf.includes('PPT_THEME') && tf.includes('OEBPS/toc.ncx') && tf.includes('mergedimage.png'), 'valid ZIP package parts');
  assert.ok(app.includes("'Make test files (' + c.total + ')'") && app.includes("t.how === 'name'") && app.includes('>Sample</button>'), 'Extension list counts all 682 and has Sample buttons');
  assert.ok(app.includes('makeTypeTestFiles(Types.types)') && app.includes('test files and samples'), 'Make all makes all 682 samples');
  assert.ok(/\.\/js\/testfiles\.js\?v=10[5-8]/.test(idx) && /id="fc-build">Build 1(0[7-9]|[1-9]\d)</.test(idx) && idx.includes('>Make test files (682)<'), 'index Build 107 or later');
});

test('CHANGES.md and code cover item counts per folder, tree and album (Build 108)', () => {
  const app = read('js/app.js'), ui = read('js/library/ui.js'), idx = read('index.html'), counts = read('js/counts.js');
  assert.ok(doc.includes('| **A26** |') && doc.includes('| A26 |') && doc.includes('js/counts.js') && doc.includes('item counts'), 'doc A26 and code map');
  assert.ok(counts.includes('FileCraftCounts') && counts.includes('function nodeCounts(') && counts.includes('function describe(') && counts.includes('function albumCount('), 'counts.js module');
  assert.ok(app.includes('Counts.describe(c)') && app.includes('fcCounts') && app.includes('fc-fold-cnt') && app.includes('dirCountText') && app.includes('Counts.short(dc)'), 'app folder and album counts');
  assert.ok(app.includes('treeFolders += 1 + c.treeFolders') && app.includes('if (ch.fcCounts) child.fcCounts = ch.fcCounts') && app.includes('if (root.fcCounts) node.fcCounts = root.fcCounts'), 'folder counts keep nested folders and picked-tree counts');
  assert.ok(ui.includes('Counts.treeOnly(c)') && ui.includes('Counts.albumCount(tracks.length, c)') && ui.includes('lib-counts'), 'library counts');
  assert.ok(idx.includes('./js/counts.js?v=108') && /id="fc-build">Build 1(0[89]|[1-9]\d)</.test(idx) && /js\/library\/ui\.js\?v=(1[1-9]|[2-9]\d|\d{3,})\b/.test(idx), 'index Build 108');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'counts.js')) && fs.existsSync(path.join(ROOT, 'test', 'counts.test.js')), 'counts files exist');
  assert.ok(read('README.md').includes('item counts') && doc.includes('N items'), 'docs mention item counts');
});

test('CHANGES.md and code cover folder covers, search hit counts and card count wrap (Build 113)', () => {
  const app = read('js/app.js'), ui = read('js/library/ui.js'), css = read('js/library/library.css'), acss = read('app.css'), hist = read('js/history.js'), cov = read('js/covers.js'), idx = read('index.html');
  assert.ok(doc.includes('| **A30** |') && doc.includes('| A30 |') && doc.includes('js/covers.js') && doc.includes('cover thumbnails') && doc.includes('History search lists folder hits with their item counts'), 'doc A30 and code map');
  assert.ok(cov.includes('FileCraftCovers') && cov.includes('function byteKey(') && cov.includes('function complete(') && cov.includes('function digest(') && cov.includes('function pick('), 'covers.js module');
  assert.ok(app.includes('function coverPickHTML(') && app.includes('function folderCoverCandidates(') && app.includes('fc.folderCovers.v1') && app.includes('foldercovers|') && app.includes("b.setAttribute('data-action', 'folder-cover-pick')"), 'folder cover candidates and pick');
  assert.ok(app.includes("Tw.imageInfo(buf, '')") && acss.includes('.fc-cov-pick.on') && acss.includes('.fc-covs.fc-cov-hero.has + .fc-cov-more { display: inline-flex; }'), 'folder image files as covers and candidate CSS');
  assert.ok(hist.includes('function dirCounts(') && hist.includes('function folderHits(') && app.includes('folderCounts: H.dirCounts') && app.includes('folderHits(fInput, q') && app.includes('fc-hist-cnt') && app.includes('history-folder-open'), 'history search hit counts');
  assert.ok(css.includes('.lib-card.is-group .lib-open small { white-space: normal;') && ui.includes('lib-search-count') && ui.includes('sub.title = sub.textContent'), 'library card count wrap and search count');
  assert.ok(idx.includes('./js/covers.js?v=113') && /id="fc-build">Build 1(1[3-9]|[2-9]\d)</.test(idx) && /js\/library\/ui\.js\?v=(1[5-9]|[2-9]\d)/.test(idx) && /js\/library\/library\.css\?v=(1[7-9]|[2-9]\d)/.test(idx), 'index Build 113 or later');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'covers.js')) && fs.existsSync(path.join(ROOT, 'test', 'covers.test.js')), 'covers files exist');
  assert.ok(read('README.md').includes('folder cover thumbnails') && doc.includes('fc.folderCovers.v1'), 'docs mention folder covers');
});

test('CHANGES.md and code cover name search hits for non-text files (Build 114)', () => {
  const cat = read('js/catalog-browser.js'), app = read('js/app.js'), idx = read('index.html');
  assert.ok(doc.includes('| **A31** |') && doc.includes('| A31 |') && doc.includes('name hit'), 'doc A31 and code map');
  assert.ok(cat.includes('/* Build 114: every scanned file is a name hit') && cat.includes("{ text: '', nameOnly: true }") && cat.includes('tooBig: true'), 'histFolderScan name-only docs');
  assert.ok(app.includes("r.nameOnly && !r.inText ? ' · name only' : ''"), 'app shows name only on non-text hits');
  assert.ok(/\.\/js\/catalog-browser\.js\?v=(11[4-9]|1[2-9]\d|[2-9]\d\d)/.test(idx) && /id="fc-build">Build 1(1[4-9]|[2-9]\d)</.test(idx), 'index Build 114 or later');
  assert.ok(read('README.md').includes('name hits') && doc.includes('found by name only'), 'docs mention name hits');
});
