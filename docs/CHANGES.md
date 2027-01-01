# FileCraft — FROM → TO: every change FileCraft can make

This document lists every change FileCraft can make, as FROM → TO pairs. Read it before you run a change on a live folder. Read section 5 before you run a change on millions of files.

- **FROM** = the state before you select the confirm button.
- **TO** = the state after the run is complete.
- **Disk** = files in a folder that you dropped in FileCraft or linked in the Library.
- **App** = data that exists only in FileCraft (Case files list, browser storage, local server data folder).
- `<dir>` = the linked or dropped folder. `<folder>` = a folder below it.

`test/changes.test.js` checks this document against the code. If a limit or a write function in the code changes and this document is not changed with it, the test fails.

## 1. Rules for all changes

1. **No disk change before a preview and a confirm button.** Every disk change opens a dialog that shows the FROM → TO list first. The run starts only when you select the confirm button (`Yes, write…`, `Rename on disk`, `Move…`, `Undo`).
2. **FileCraft does not overwrite your files with a rename or a move.** If the new name already exists, that one item fails with an error in the result list. The other items continue.
3. **Tag save, cover write and undo change a file in its place.** FileCraft reads the bytes, changes them, and writes the complete file again at the same path.
4. **Disk changes need edit access.** The folder must be dropped in FileCraft or linked in the Library with edit permission (`readwrite`). FileCraft cannot write to a path that you type.
5. **Errors do not stop a run.** FileCraft lists each failed item. Items that succeeded stay changed. A second run lets you retry the failed items.
6. **Undo is limited.** Only these disk changes have Undo: Tag editor *Save tags*, Tag editor *Rename or move files*, Tag editor *Move copies to Duplicates*, and *Album cover*. Undo keeps the last **30** steps, in the same browser, with the same folder handle and edit access. *Album names* rename on disk and Library *Clean names…* on disk have **no undo**.
7. **The folder database file is FileCraft's own file.** FileCraft writes `FileCraft-<db>-<browser tag>.filedb.json` in a linked folder after a scan, a rescan, a clean run and *Save database*. It never contains your file bytes. A scan skips this file.

## 2. Disk changes — the FROM → TO table

| ID | Where in FileCraft | FROM (disk) | TO (disk) | Rules, limits, undo |
|---|---|---|---|---|
| **D1.1** | Library → folder → **Clean names…** → `Rename files` | `<dir>/<folder>/<old name>.ext` | `<dir>/<folder>/<clean name>.ext` | Same folder only. New name is English letters, digits and safe characters (`js/names.js`), extension kept, **255** characters maximum (**120** with *Short names*). No overwrite. The file stays a file: large files are not read into memory (`move()` when the browser has it, else streamed copy then remove old). |
| **D1.2** | Library → folder → **Clean names…** → `Rename files` | `<dir>/<parent>/<old folder>/…all content…` | `<dir>/<parent>/<new folder>/…same content…` | Same parent folder only. The whole tree moves with the folder. Parents are renamed before children. `move()` when the browser has it, else copy the tree, then remove the old folder. If the copy fails, FileCraft removes the incomplete new folder and the old folder stays. The stored paths in the database change with the folder. |
| **D1.3** | Library → folder → **Clean names…** → `Rename files` (ticked ZIP archive with changed entry names, or a changed archive name) | `<dir>/<old>.zip` with entries `<old entry>` | `<dir>/<new>.zip` with entries `<new entry>` | FileCraft reads the archive, builds a new archive with the new entry names, writes it (new name or same name), then removes the old file when the name changed. Entry contents stay the same. Limits: **200 MB** per entry, **512 MB** unpacked total. An archive with password-protected entries fails with an error and stays unchanged. The indexed text of the archive is cleared until the next rescan. |
| **D1.4** | Library → folder → **Clean names…** → `Rename files` | `<dir>/FileCraft-<db>-<tag>.filedb.json` (old snapshot) | Same file, new snapshot with the new paths | Written during a long run after every **4** finished items, at most one write each **1.5 s**, and again at the end. |
| **D1 limit** | Library → folder → **Clean names…** | — | — | Maximum **5000** rename pairs in one run ("Too many names to rename at once."). A run also needs write access to the folder. No undo. |
| **D2.1** | Album names in a folder → **Rename preview…** → `Rename on disk` (file row) | `<dir>/<folder>/<old file name>` | `<dir>/<folder>/<new file name>` | One folder only; files do not move to a different folder. No overwrite: if the new name exists and is not in the same rename list, that item fails. |
| **D2.2** | Album names in a folder → **Rename preview…** → `Rename on disk` (folder row) | `<dir>/<folder>/<old folder>/…all content…` | `<dir>/<folder>/<new folder>/…same content…` | Whole tree. `move()` or copy tree then remove old folder. If the copy fails, the incomplete new folder is removed and the old folder stays. |
| **D2.3** | Album names in a folder → **Rename preview…** → `Rename on disk` (name swap, e.g. A↔B) | `A` → `B`, `B` → `A` | `A` → `.fc-rename-<stamp>-0` → `A`/`B` final names | When a new name is already used in that folder, FileCraft first renames the item to a temporary name `.fc-rename-<stamp>-<n>`, then to the final name. If the second step fails, it renames the item back; if that also fails, the item keeps the temporary name and the error is shown. Saved folder levels in this browser move to the new folder names. No undo. |
| **D3.1** | Tag editor → **Rename or move files** (mask or template, same folder) | `<dir>/<old name>` | `<dir>/<new name from mask>` | From the changed tags of the file. Same-folder rename when the mask has no `/`. No overwrite. |
| **D3.2** | Tag editor → **Rename or move files** (mask or template with folders, e.g. the Music templates) | `<dir>/<old name>` | `<dir>/<sub folder>/…/<new name>` | Missing folders are created. The file is moved with `move()` or copied then the old file is removed. An old folder that is now empty stays. Undo: last move only, moves the files back to the old paths. |
| **D3 limit** | Tag editor | — | — | Shows and changes at most **300** audio files: the direct audio files of one folder, not subfolders. Open the folder you want to change. |
| **D4** | Tag editor → **Save tags** → `Yes, write…` | `<dir>/<name>` with old tags | Same path, new bytes with changed tags and, if set, the new or removed cover. Old tags stay the same. | File formats: MP3 (ID3v2), FLAC, M4A/MP4, Ogg Vorbis/Opus, WAV, AIFF, WMA. A format that cannot hold the tags fails for that file with an error. Track is written as **01 to 99**, or **001 to 999** when the number or the total has 3 digits; a total stays after a slash (`03/12`). Disc is always **number/total** (`1/1`, `1/2`, `2/2`). Vorbis files get TRACKNUMBER + TRACKTOTAL and DISCNUMBER + DISCTOTAL. Audio data stays the same. Undo: last save (30 steps), old tags and old cover only. |
| **D5** | Tag editor → Find duplicates → **Move copies to Duplicates** | `<dir>/<name>` | `<dir>/Duplicates/<name>` | Only the copies you did not select as keeper. No overwrite: if `Duplicates/<name>` exists, that file fails. Undo: last move only. |
| **D6** | Album names in a folder → **Cover…** (Cover Art Archive image, Amazon image link) → confirm | `<dir>/<name>` for each audio file in that folder, with old cover or no cover | Same path, new cover image bytes; tags stay the same | Writes into every audio file of the folder in the dialog list (no 300 cap; all audio files of the folder). A file type that cannot hold a cover fails for that file. The change is in the undo log as *Album cover*: Undo last in the tag editor of that folder puts the old cover back. |
| **D7.1** | Tag editor → **Undo last** (last step is a tag save or cover write) | `<dir>/<name>` with the current tags | Same path with the old tags and old cover of that save | Writes complete file bytes. Changes made to these files after the save are lost (the confirm dialog says so). On error the failed item stays as it is and the step stays in the log. |
| **D7.2** | Tag editor → **Undo last** (last step is a move) | `<dir>/<new path>` | `<dir>/<old path>` | Files are moved back in reverse order. If the old path is taken, that file fails and stays at the new path. Empty folders can stay. |
| **D7.3** | Tag editor → **Undo last** | — | — | Needs edit access to the folder. The log is in IndexedDB `filecraft-undo` in this browser, last **30** steps. A different browser or a cleared browser site data has no undo. |
| **D8.1** | Library → **Add folder** (browser storage mode) | No database file in the folder | New `<dir>/FileCraft-<db>-<tag>.filedb.json` | FileCraft's own file: database name, folder rows (with file count and bytes), file rows (path, size, mtime, type, tags, indexed text). Not your file bytes. |
| **D8.2** | Library → **Rescan**, **Save database**, or the end of a scan or clean run | `<dir>/FileCraft-*.filedb.json` | Same file rewritten with the full snapshot of that library | Full snapshot on each save. With millions of files this write is large (section 5). |
| **D8.3** | Library → database file name → **Rename** | `<dir>/<old>.filedb.json` | `<dir>/<new>.filedb.json` | Writes the new file first, then removes the old file. If the write fails, the old file stays and the name does not change. |
| **D8.4** | Library → database file → **Delete** | `<dir>/FileCraft-*.filedb.json` | File removed from the folder | The library stays in the browser, without a file link. Your other files stay. |
| **D8.5** | Library → **Empty / Clear all** | `<dir>/FileCraft-*.filedb.json` | Same file, short `{ "cleared": true }` marker | Only when browser access to the folder is already granted; FileCraft does not open a permission prompt and waits at most 1.5 s per folder. Your other files stay. |
| **D9** | Tag editor → **Save tags** on an MP3, WAV or AIFF with an ID3v2.3 tag: the Year cell | `TDRC` frame in an ID3v2.3 tag (a frame for ID3v2.4 only; v2.3 players do not read it) | `TYER` frame with the 4 digits of the year (for example `2024`); `TDRC` stays only in ID3v2.4 tags | The old `TYER`, `TDRC` and `TDAT` frames are replaced. A full date in the Year cell keeps only the 4-digit year in `TYER`. A v2.4 file keeps `TDRC`. Same save, confirm and undo rules as D4. |

**Not changed by D1 (Clean names… on disk):** file contents of plain files, unticked items, names in the FileCraft list of Case files, names inside ZIP archives that were not ticked. The *Clean names* dialog in Case files has its own buttons that do not change disk files (section 3).

## 3. App-only and download changes — disk files do not change

| ID | Where in FileCraft | FROM | TO | Rules |
|---|---|---|---|---|
| **A1** | Case files → English name → **Rename** | List entry `<old name>` | List entry `<new name>` | Case files list only. The file on disk keeps its old name. |
| **A2** | Clean names (Case files) → **Rename in Case files** | Ticked top-level names and folder names inside them in the list | New names in the list | List only. Files inside folders and names inside ZIP archives change only in the new ZIP. Unticked items stay as they are. |
| **A3** | Clean names (Case files) → **Save clean copies (ZIP)** | Ticked items under their old names | One new ZIP download with the new names and the same file contents | Originals stay unchanged. A ZIP with locked entries is saved unchanged under the clean name. Unpacking limits: **400** entries and **200 MB** total. |
| **A4** | Convert, **Save a copy**, ZIP entry save, Export database | The open item or database | One new download file (`<name>-clean.zip`, `<name>-files.zip`, `FileCraft-<db>-<tag>.master.filedb.json`, converted copy, …) | New download only. The source item does not change. |
| **A5** | **Remove**, **Clear all**, tab close | Case files entry, Temp store entry | Entry removed from FileCraft | The file on disk stays. |
| **A6** | Local server mode: **Remove library**, **Clear** | Copied files under the server data folder (`libraries/<slug>`), database rows in the server data folder | Removed | The server only writes its own data folder and SQLite databases. It never writes a folder that you add as a source path. Disk rename tools (*Clean names…* on disk, tag save, album rename) are browser-only. |
| **A7** | Library tab (read-only sources, `js/library/*`) | Folder opened with `mode: 'read'` | No change on disk | Read-only. Data is stored in the browser only. |
| **A9** | Case files (Explorer) → **Inside** and **Name** tick boxes, and the type and language chips on each row | No filter and no flags | Filtered list of folders and files with boolean flags | Read-only view: FileCraft uses the folder names and file kinds it already loaded. Each folder row shows a chip for each kind inside (Music, Images, Video, Docs, Text, Archives, Other) with a count, and each folder or file name shows its language flag (EN = English letters or words, or JA, ZH, KO, other code). In **Inside**, every ticked kind must be inside the folder at any depth; a file matches when its own kind is ticked. In **Name**, a name matches any ticked language. No change on disk and no stored change. |
| **A10** | Case files (Explorer) → **Views** buttons above the Inside and Name ticks | No filter | One folder view applied: **All**, **Music folders**, **Image folders**, **Video folders**, **Document folders**, **Text and code folders**, **Archive folders**, **English names**, **Other languages**, **English music folders** | Read-only view: a view sets the Inside and Name ticks for you and shows the same list as the ticks (folders with at least one file of each ticked kind inside, and names in the ticked languages). Press the active view again to show all. No change on disk and no stored change. |
| **A11** | Tag editor → **Album edit actions**: Field + value + **Set all rows**, **Number tracks**, **Fill empty from row 1** | No cell edits | Cells changed in the tag editor table (unsaved edits, marked with * in the style of edited cells) | App only: **Set all rows** puts one value in the chosen field (Album, Album artist, Year, Genre, Label, Disc, Comment) for every row; an empty value clears the field. **Number tracks** sets Track 01, 02, ... in row order and keeps an existing track total. **Fill empty from row 1** copies Album, Album artist, Year, Genre and Label from row 1 into empty cells. Nothing is written to the files until **Save tags** (row D4). |
| **A12** | Tag reading for a WAV or AIFF file that holds both a RIFF `LIST INFO` chunk and an `ID3 ` chunk | Old `LIST INFO` values win over the `ID3 ` chunk | The `ID3 ` chunk values win over the `LIST INFO` chunk | Read only, no disk change. A real WAV from ffmpeg has `LIST INFO` tags; FileCraft saves tags into an `ID3 ` chunk. After a save, FileCraft now reads the new values, not the old `LIST INFO` values. |
| **A13** | AcoustID **AcoustID** button and **Scan folder with AcoustID…** → Chromaprint module | Chromaprint loaded from the jsDelivr CDN (`@unimusic/chromaprint@0.1.4`) | Chromaprint loaded from local files in `js/vendor/chromaprint/` (`index.js`, `chromaprint.js`, `chromaprint.wasm`, `LICENSE.md`, MIT) | App only: no CDN request and no cross-origin module. The module loads only on first use (the first AcoustID button press). Only the fingerprint, the length and the key go to acoustid.org. No change on disk and no stored change. |
| **A14** | Folder view → **Audio tags** table | 11 tag columns (Title to BPM) | All 24 tag columns of the tag editor: adds Label, Record number, Copyright, Title sort, Artist sort, Album artist sort, Album sort and the six MusicBrainz IDs | Read-only table of the tags read from the files (first 300 audio files; file rows after 300 are not listed). The table scrolls sideways. Column labels come from the tag editor field list. No change on disk and no stored change. |
| **A15** | Album names dialog → audio file rows | File name and name guess only | A **Tags** line under each audio file row: Album, Album artist, Artist, Year, Genre, Track, Disc, Label and BPM read from the file ("no tags in this file" when empty; "reading the file…" while it loads) | Read-only: tags come from the file bytes for the name guess. Nothing is saved to the file. No change on disk and no stored change. |
| **A16** | Reading tags from an audio file (folder Audio tags table, Album names rows, tag editor open) | Only the first 512 KB (or 1 MB in Album names) of the file looked for tags; M4A/MP4 with the tag block at the end gave no tags | First 512 KB, then the whole file when no tags are found (up to 256 MB) | Read only, no disk change. A real 608 KB M4A with `moov` after the audio data now shows its tags in all three places; a larger file over 256 MB stays without tags in the table. Nothing is saved to the file. The read also waits for an unloaded folder, so the table fills when the folder files arrive instead of staying empty. |
| **A17** | PDF reader in the browser (Preview of a PDF, PDF inside a ZIP/archive preview) | pdf.js 3.11.174 runs with its default eval support for fonts and functions in the PDF | Both browser `getDocument` calls pass `isEvalSupported: false` (no eval of JavaScript in the PDF) | Mitigation for CVE-2024-4367 in pdf.js 3.11.174. The page does not eval PDF content. PDF bytes and files are not changed. The server PDF extract (`server/extract.js`) already had the same setting. A full pdf.js update is not done. |
| **A18** | Full path examples (dialog text, placeholder, docs, code comment) | Example folder showed a real private LAN server path | Example shows `\\fileserver\folder\folder` (a made-up name) | Text only; no disk change. No private LAN address is left in the current app, server, docs or page files. Old Git commits still contain the old text (history was not rewritten). |
| **A19** | Preview of a MIDI music file (`.mid`, `.midi`, `.rmi`/`.rmid` RIFF MIDI) | Hex & text only | MIDI player: Play/Pause, Stop, position slider, time, format, tracks, instruments, BPM and note count; plays with a small built-in browser synth | Read only; the file is not changed and nothing is uploaded. Standard MIDI File format 0 and 1 with tempo changes; SMPTE timing approximated; up to 20,000 notes (more are counted but not played); drums on channel 10 use a short square tone; no sound font, so instruments are simple tones picked by General MIDI family; files with only a head (big files) keep the no-preview view. A window resize does not stop or restart the player. |
| **A20** | Cover picker from an album lookup result: Album names → result rows → **Album cover…** (MusicBrainz) and **Discogs cover…** (Discogs); tag editor **Find cover on the web** | Only MusicBrainz results had the cover picker; Discogs was no cover source | Discogs results show a cover thumbnail and a **Discogs cover…** button; the picker lists the Discogs release images (primary, back, others) and writes one into every audio file of the folder. The tag editor **Find cover on the web** tries Discogs too when a Discogs token is saved | Needs the user's free Discogs personal token (same as Discogs search). Images come from `https://api.discogs.com/releases/<id>?token=…`; cover files come from i.discogs.com, so the download needs browser access (CORS) from that host. No size choice for Discogs (250 in the picker list is the uri150 thumbnail; 500 and 1200 are the full image). Writing uses the same confirm and Undo-last path as the Cover Art Archive picker (D6, D7). No disk change before the confirm button. |
| **A8** | Tag editor → **BPM** on a row or **Analyze BPM…** | No BPM value (or an old value) in the BPM cell | BPM cell set to a whole number, for example `128` (not saved yet) | App only: FileCraft decodes the file in the browser (`AudioContext`) and measures the tempo with `js/bpm.js` (`FileCraftBpm.analyze`, 60–200 BPM, no network, no model file). The cell is written to the file only through **Save tags** (row D4). The whole file is decoded in memory, so run it one folder at a time. A file the browser cannot decode, a silent file and a file shorter than 3 seconds give an error, not a number. Uniform accents near 180–200 BPM can show half tempo (90–100). |

## 4. Browser storage changes (not your files)

| Stored in | What changes | Cleared by |
|---|---|---|
| IndexedDB `filecraft-undo` | Last **30** undo steps: old tags, old cover bytes, old/new paths, folder handle | Each undo of a step, browser site data |
| FileCraft browser database (IndexedDB) | Libraries, folder rows, file rows, indexed text, pulls, handles | *Clear all*, browser site data |
| Temp store / Case files | Open files and generated copies with their bytes | *Remove*, *Clear all*, page refresh (Case files that are not saved) |
| localStorage | Settings, saved folder levels (`ALBUM_LEVELS_KEY`), clean-name ticks, tag actions, API keys, learned words | Browser site data |
| Library mode store (`js/library/*`, `js/reader/*`) | The read-only library list and indexes built from a folder you picked | *Remove* in the Library, browser site data |

## 5. Before a live run on millions of files

Read this list first. Give each item a check mark on your own folder before you run anything on the live library.

| Limit | Value | In the code |
|---|---|---|
| Clean names on disk: rename pairs per run | **5000** | `js/catalog-browser.js` (`cleanLibraryNames`) |
| Tag editor: audio files in one folder view | **300** | `js/app.js` (tag editor open) |
| Undo log | **30** steps | `js/app.js` (`undoPush`) |
| ZIP with new entry names | **200 MB** per entry, **512 MB** unpacked total | `js/zip.js` (`MAX_ENTRY`, `MAX_TOTAL`) |
| Clean name length | **255** chars, **120** with *Short names* | `js/names.js` (`SAVE_MAX_LEN`, `MAX_LEN`) |
| BPM analysis | Decodes the whole file in memory, first 120 s analyzed; 60–200 BPM | `js/bpm.js` (`analyze`) |
| Database file snapshots | Full snapshot of that library on each save; during a clean run after every **4** items, at most one write each **1.5 s** | `js/catalog-browser.js` (`snapshot`, `writeDbFile`, `cleanLibraryNames`) |
| Folder scan | Walks the whole folder tree into memory before it writes rows | `js/catalog-browser.js` (`walkHandle`, `scanInto`) |

Checks to do before a live run:

1. **Make a small test copy first.** Copy 20–50 files (one music album, one folder with a ZIP, files with non-English names) to a test folder. Link or drop the test folder. Run each operation from the table on the copy. Look at the result in the file manager.
2. **Clean names on disk has no undo.** Before you run it on the live folder, make a backup or make sure the source is also somewhere else. Run it one top-level folder at a time, with no more than 5000 ticked pairs in a run.
3. **Watch memory and the database file size.** The database file is a single JSON snapshot of every file in that library. For millions of files, keep one library per top-level folder and check the size of `FileCraft-*.filedb.json` after the test run. Do not start a clean run when the browser is low on memory. Do not close the tab during a run: finished items stay done, and the database file is written after each group of 4 items.
4. **Run tag and album operations one folder at a time.** The tag editor shows up to 300 audio files of one folder. For a music library build, open the top folder and apply one mask or template per folder, then check the result list and the Undo count.
5. **ZIP archives:** a clean run reads a ZIP fully into memory to rebuild it. ZIPs above 512 MB unpacked (or with an entry above 200 MB) fail with an error and stay unchanged. A ZIP with password-protected entries fails in a clean run on disk.
6. **Folder rename in a browser without `move()`** copies the whole folder tree, then removes the old folder. On a large folder this takes time and needs free disk space for the copy. The old folder stays until the copy is complete.
7. **Keep one browser and one folder handle for undo.** Undo works only in the same browser with edit access to the folder. A different browser has no undo for a step made in this browser.
8. **Read the result list.** Every run shows done and failed items. Failed items stay as they were. A second run with a fresh preview is safe: FileCraft refuses a new name that already exists.

## 6. Code map (where each change lives)

| Change | Write function | File |
|---|---|---|
| D1.1–D1.4 | `cleanLibraryNames` (uses `createWritable`, `removeEntry`, `move`) | `js/catalog-browser.js` |
| D2.1–D2.3 | `renameEntriesInDir` → `renameOneEntry` | `js/albums.js` |
| D3.1–D3.2, D5, D7.2 | `moveFileInDir` (`createWritable`, `removeEntry`, `move`) | `js/tagwrite.js` |
| D4, D7.1 | `runTagSave`, `runTagUndo` (`editTags`, `setCover`, `createWritable`) | `js/app.js` (tags: `js/tagwrite.js`) |
| D6 | `runAlbumCoverWrite` (`setCover`, `createWritable`) | `js/app.js` (tags: `js/tagwrite.js`) |
| D8.1–D8.5 | `writeDbFile`, `autoSaveFolderFiles`, `renameFolderFile`, `deleteFolderFile`, `clearData` | `js/catalog-browser.js` |
| A1, A2 | `renameCaseEntry` | `js/app.js` |
| A8 | `decodeAudioMono`, `tagBpmOne`, `runTagBpm`, `runTagBpmAll` (with `js/bpm.js` `analyze`) | `js/app.js`, `js/bpm.js` |
| A9 | (view only) `buildTreeFlagControls`, `treeItemMatches`, `collectTreeMatches` (with `js/flags.js` `matchesKind`, `matchesLang`; `js/names.js` `langFlag`) | `js/app.js`, `js/flags.js`, `js/names.js` |
| D9 | `id3Build`, `writeId3` | `js/tagwrite.js` |
| A13 | `loadChromaprint` (local `js/vendor/chromaprint/index.js`, `chromaprint.js`, `chromaprint.wasm`) | `js/app.js`, `js/vendor/chromaprint/` |
| A14 | `FOLDER_TAG_ORDER`, `folderTagCols`, `folderTagsHTML` | `js/app.js` |
| A15 | `albumRowTagsHTML`, `albumFolderHTML`, `albumFolderFillTags` | `js/app.js` |
| A16 | `readFileTags`, `TAG_PREFIX`, `TAG_FULL_MAX` | `js/albums.js` |
| A17 | `pdfLoad`, the browser `getDocument` calls (`isEvalSupported: false`); `server/extract.js` keeps it | `js/app.js`, `server/extract.js` |
| A18 | (text only) folder path examples | `js/app.js`, `js/catalog.js`, `README.md`, `docs/DEVELOPMENT.md` |
| A19 | `isMidiEntry`, `mountMidi`, `midiStop`; `js/midi.js` `parse`, `instrumentName`, `waveForProgram` | `js/app.js`, `js/midi.js` |
| A20 | `discogsRelease`, `discogsCandidate` artwork, `webCoverUrl`; `openAlbumCoverPicker`, `renderAlbumCoverPicker`, `tagCoverWeb` | `js/albums.js`, `js/app.js` |
| A10 | (view only) `applyTreeView`, `syncTreeFlagBoxes` (with `js/flags.js` `VIEWS`, `viewById`, `viewFor`) | `js/app.js`, `js/flags.js` |
| A11 | (cells only, saved through D4) `teAlbumSetAll`, `teAlbumNumberTracks`, `teAlbumFillFromFirst` | `js/app.js` |
| A12 | (read only) `riffTags`, `parseTags` | `js/albums.js` |

Only these four files write to a folder handle: `js/app.js`, `js/catalog-browser.js`, `js/tagwrite.js`, `js/albums.js`. `test/changes.test.js` checks that no other JS file calls `createWritable` or `removeEntry`.
