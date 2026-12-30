# FileCraft — the file detective

FileCraft tells you what a file really is. Open a file in your browser and
FileCraft reads the bytes, shows the real type, previews it, reads its text
and bytes, and converts it to a copy that is easy to use.

**Live app: [xoxide101.github.io/filedetective](https://xoxide101.github.io/filedetective/)**

No account, no cloud service. The file detective keeps every file in your
browser on your computer. **File library** has a built-in database in each
browser by default; an optional local Node server adds typed folder paths, OCR
and SQLite + FTS5 search.

![FileCraft showing the sample PDF in the preview tab](docs/screenshot.png)

## What it does

- **Detect the real type from the bytes.** FileCraft checks fixed signatures,
  file structure (ZIP, OLE, RIFF, TIFF, XML and more) and readable text, not
  only the file name. It says when the name and the bytes agree, and warns you
  when a file lies about its name (for example a PNG named `.jpg`).
- **Explain the result.** Each file gets a short verdict, the evidence, the
  MIME type, size, dates, entropy, first bytes and the SHA-256, SHA-1 and MD5
  checksums. When the bytes prove a different type than the name, the file is
  marked **mislabeled**, the verdict names the right extension, and a
  **Save as .png** button (for example) saves a copy with the right name.
- **Preview common files.** Images, PDF (with page controls), plain text,
  CSV and JSON tables, audio, video, DOCX, XLSX, EPUB, ZIP lists and more.
  **HTML pages** show as the page itself in a sandboxed frame (its own
  styles kept, scripts and forms off), plus a Clean view and the source.
  Inside a ZIP, entries up to 200 MB open in place (images, text, **HTML
  pages** and **PDF**; text is cut at 200 KB for the preview), with **Save
  file** for the entry you are looking at, and **Unpack all files** makes a
  new ZIP.
- **Open dropped folders.** Drop one or more folders and they show as folder
  rows in the case list. Press a folder to go into it, press a subfolder to go
  deeper, or press the path at the top to go back. Press a file inside the
  folder to inspect it; it joins the case list with its folder path. Empty
  folders show `This folder is empty.`
- **Read the hex and the text.** A hex view and a strings view with encodings.
- **Convert to a usable copy.** Pictures to PNG, JPEG or WebP, text to TXT,
  tables to CSV, HTML pages to a safe page that keeps its styles, and unpack
  ZIP archives. The original file is never changed.
- **See the whole extension list.** 682 extensions in 14 groups, with
  **All / ✓ Supported / — Unsupported** filters and search by extension, type,
  MIME type, app or next step.

## Try it

1. Open [xoxide101.github.io/filedetective](https://xoxide101.github.io/filedetective/).
2. Click **Try sample files** to load 8 made-up files, or click **Open files…**
   or drop your own files or folders on the page.
3. Click a file in the case list. Use the **Overview**, **Preview**,
   **Convert** and **Hex & text** tabs.
4. Click **Extension list** in the top bar to see all 682 extensions.
5. **File library** in the top bar opens a local file catalog when the small
   Node server below runs. On the live GitHub Pages site it shows the setup
   steps instead; the rest of FileCraft still works there.

## Run it on your computer

FileCraft is static files. It has no build step and no dependencies to run.

```
cd filedetective
python3 -m http.server 3000
# open http://localhost:3000
```

The tests use Node.js only:

```
npm test                  # 46 pass, 0 fail
node tools/check-types.js # 682 extensions: 610 checked, 72 name only, 0 failing
```

*(The app itself does not need Node. Node is for the tests, the checker and the
optional File library.)*

### File library (local, Build 19)

The **File library** needs Node 22.5 or newer (built-in `node:sqlite` with
FTS5) and runs on the same computer:

```
node server/server.js     # http://127.0.0.1:4318/
```

Press **File library** in the top bar. Scans read named folders in place
(Documents, Google Drive or OneDrive sync folders, another folder) and keep
the folder tree. Folders dropped in the browser are copied under
`server/data/libraries/` with their subfolders and empty folders. Search covers
file names, paths and extracted text with SQLite + FTS5. OCR uses Tesseract on
`PATH` or the optional `tesseract.js` package from `npm install`; scanned PDF
pages also need Poppler's `pdftoppm`. Storage view shows largest files and
SHA-256 duplicate groups; export links make JSONL (with text, for AI and
search pipelines) and CSV. The server has no login and binds to `127.0.0.1` by
default. Start options, limits, API and the plan for a later move to
PostgreSQL/Meilisearch are in [docs/CATALOG.md](docs/CATALOG.md).

## The extension list

| | Count | Meaning |
|---|---:|---|
| All | 682 | Every extension in the catalog |
| ✓ Supported | 610 | Found from bytes (322), from text (195) or as an alias of a checked type (93). A made test file for each passes the checker. |
| — Unsupported | 72 | Name only. FileCraft says "Only the name says …" and marks the file **Name only**. Each row shows apps that open the file and the next step to add a real check. |

The full list with notes is in [docs/EXTENSIONS.md](docs/EXTENSIONS.md) and
[docs/extensions.csv](docs/extensions.csv). You can also open the Extension
list inside the app.

![The extension list with its filters and section cards](docs/types-list.png)

## Privacy

- Files are read in the browser with the File API. They are not uploaded
  anywhere unless you use the optional File library.
- The optional File library runs only on your computer (`127.0.0.1`), reads
  scanned folders in place, copies dropped folders into `server/data` and keeps
  its SQLite catalog there. It does not sign in to a cloud service; it scans
  local Google Drive or OneDrive sync folders, or a folder you drop in.
- The GitHub Pages site has no backend, no account, no cookies and no
  analytics. The page loads only its own files from GitHub Pages. The PDF
  reader (pdf.js) is bundled in `js/vendor/`.

## How it works

| Path | What it is |
|---|---|
| `index.html`, `app.css` | The single page and its styles |
| `js/identify.js` | The detector: signatures, structure checks, text sniffing, name checks |
| `js/types.js` | The catalog of 682 extensions: name, MIME type, kind, group, apps |
| `js/app.js` | The interface: case list, tabs, conversion, extension list |
| `js/catalog.js` | The File library page: sources, tree browse, search, storage, folder drop, OCR text |
| `server/` | Local library server: HTTP API, job queue, SQLite + FTS5 store, scanner, text extraction, OCR (`server.js`, `store.js`, `scanner.js`, `extract.js`, `ocr.js`) |
| `js/hash.js`, `js/zip.js`, `js/tables.js` | Checksums, ZIP reading and writing, table helpers |
| `js/vendor/` | Bundled readers: pdf.js (Apache-2.0) and CraftWorks file readers (MIT) |
| `tools/check-types.js` | Makes one test file per supported type and checks the detector and the catalog |
| `test/` | 46 `node:test` tests |
| `docs/` | Extension list (`EXTENSIONS.md`, `extensions.csv`), library design ([CATALOG.md](docs/CATALOG.md)), screenshots and [development notes](docs/DEVELOPMENT.md) |

## What was checked, and what was not

- Checked in Chromium at 1280 × 800 and 600 × 900: the sample files, the
  extension list counts and filters, and one made file for each of the 610
  supported extensions. No page errors, no horizontal overflow.
- Build 18–19 local library checked in Chromium (1280 × 800 and 600 × 900) with
  made sample files: scanned a folder as Documents (5 files including a PNG
  receipt OCR'd by real `tesseract.js`), tree browse, FTS search, OCR text
  window, storage and duplicate group, **Open in FileCraft**, dropped folder
  with nested and empty folders, incremental rescan after files changed, All
  sources search, and export requests (JSONL/CSV, status and rows). On the
  live Pages site (Build 19), the library shows the setup notes and hides the
  export links when the local server is not running; the local server page
  shows both export links.
- Build 20: a ZIP with 9.3–9.96 MB entries (text, 1800 × 1800 PNG, padded PDF)
  opens each entry in Preview on the local server and on the live Pages site,
  instead of showing the old 8 MB limit message.
- Build 22: dropped folders on the file detective open as clickable folder
  rows (synthetic folder entries). A drop with nested folders, a loose file
  and an empty folder showed folder rows with no `Empty file` rows. Clicking a
  folder, a nested folder, a breadcrumb and a file all worked; the file opened
  in the inspector with its folder path and joined the case list; the empty
  folder showed `This folder is empty.`. No sideways scroll at 600 × 900.
- Build 23: Case files is a file tree with folder twisties, type chips, name,
  type, size and location; search and a type menu filter the tree. Previewable
  files open on Preview with the report header hidden, PDF pages scaled to fit
  width and height, documents and ebooks fit to the window, and the file data
  below the preview. A made ZIP named `watercolor-set.brush` showed its PNG
  preview centred with the data below; a made EPUB opened in the reader. No
  sideways scroll at 600 × 900.
- Build 24: separate Open file and Open folder buttons in the top bar, start
  card and file tabs. Open folder uses the browser folder picker and adds the
  folder to the Case files tree; pressing a file in it opens the file.
- Build 25: RAR and 7z open on Preview with a centred archive card and the
  file data below. `.brush` and `.brushset` show their own file type in the
  tree and data row, for example `BRUSH file · ZIP archive`.
- Build 26: embedded EPUB pictures now load from inside the EPUB. Overview
  and Preview show a Full path row with Copy. Browsers do not give the disk
  path; Full path is the path from the opened folder or dropped folder root.
- Build 27: File library named databases. The page has a Database menu, a
  New database name box (Save and use) and Remove current. Each named
  database has its own SQLite file and copied drops; the browser remembers
  the selected name until changed or removed. Rename current changes the
  name of a named database and keeps its data. Needs the local Node server.
- Build 29: Databases section in File library. Select files or folders with
  check boxes or a right-click, store them in a 2nd or 3rd database, and use
  Pull again to refresh the copy. Google Drive suggestions add Windows drive
  letters such as G:\My Drive and G:\Shared drives.
- Build 30: File library browser storage is now the default. First open makes a built-in database named `My browser (<Browser-TAG>)`, unique to this browser and saved in it. Save now, Clear data, Set as default, and Remove current; the default cannot be removed. Add folder makes and uses `FileCraft-<database>-<Browser-TAG>.filedb.json` inside the chosen folder. Choose folder and drop index for this session only. Local server mode is optional for typed paths and OCR; both sides keep separate data. Browser storage is IndexedDB, not MySQL.
- Build 31: Browser library fixes. Add folder writes only this browser and database's own `FileCraft-<database>-<Browser-TAG>.filedb.json` and does not overwrite another browser's file in the same folder. Store and Pull again with a 3rd database follows the pull chain to the original folder to open files. Browser mode Store, Pull again, export, rename and source removal were checked.
- Build 32: File library Database files menu and Analysis tab. Database files: Master DB (built-in or pick another), New master, Set as master, Load / Use, Rename, Save copy, Delete, Load file as database, and folder DB file Save file / Load from file / Rename file / Delete file. Server mode lists SQLite databases with Load / Use, Rename and Delete. Analysis: size, age, extension and exclude filters; totals and zero-byte count; treemap with folder drill-down; folder size tree with percent bars; file types; file age; largest and oldest files; snapshots and compare with Current; HTML space report. TreeSize desktop features (NTFS/MFT scan, shell integration, Recycle Bin, secure delete, scheduled scans, email) are not included.
- Build 33: File library tabs (New tab, switch, pin, rename, drag reorder; tabs and pins stay after reload), Quick access pins, List/Grid views, Quick search (Alt+Space or Ctrl+K) with ext:/kind: filters and a calculator, Space quick preview with previous/next and text/picture/facts, Compare folders with Select left differences, and `ext:` / `kind:` search operators. Desktop-only RustyFiles and WinRust features are not included: Windows shell, taskbar, task manager and disk cleaner; Recycle Bin and secure delete; direct NTFS/MFT scans; bulk rename or undo on disk; FTP/SFTP/cloud mounts; Ferry, HyperDownload, background services, scheduled scans and debloat.
- Not checked: other browsers than Chromium; very large files (over a few
  hundred MB); ZIP entries larger than 200 MB; encrypted ZIP and Office files; real files from every app or
  camera listed in the catalog. The test files are made by
  `tools/check-types.js` from known signatures. For the File library, only
  made sample files were tried: real Word/Excel/EPUB files, real scanned PDFs,
  real Google Drive or OneDrive sync folders, the Tesseract command-line
  program, `pdftoppm`, a real operating-system folder drag and folders with
  many thousands of files were not tried (the Build 22 folder drop used
  synthetic folder entries, not a real drag from the desktop). For Build 31, browser CSV/JSONL download in the preview did not fire the download event (the Blob and anchor click were seen), and nested browser pulls used an in-page directory handle, not a real folder. For Build 33, Preview showed a picture only by code path (test files were text and data), drag reorder used a made drag event, tabs and pins were checked in Chromium only, and Quick search file results open in FileCraft, not in the library. For Build 32, browser folder database file checks used an in-page directory handle, not a real folder; the preview download event for Save copy and the HTML report did not fire (the Blob and anchor click were seen); snapshot compare checks file names and sizes, not an NTFS changelog. The browser download dialog for the
  export links was not observed in the cloud browser; the export requests were
  checked directly.

More detail on every build is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Credits and data sources

- Apps that open each type: the public gist [Interactive Guide to File
  Extensions](https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536)
  by madhurimarawat (data only; cleaned).
- Names and short notes: [GeeksforGeeks — File Formats with Types and
  Extensions](https://www.geeksforgeeks.org/techtips/list-of-file-formats/),
  Wikipedia [List of file formats](https://en.wikipedia.org/wiki/List_of_file_formats),
  the Library of Congress [Alphabetical List of Format
  Descriptions](https://www.loc.gov/preservation/digital/formats/fdd/browse_list.shtml)
  and the [file-extensions.org](https://www.file-extensions.org/file-types)
  file-type lists.
- Library design research (Build 18, comparison only): [TreeSize Pro](https://www.jam-software.com/treesize_pro),
  [WizTree](https://diskanalyzer.com/), [Everything](https://www.voidtools.com/),
  [DocFetcher](https://docfetcher.sourceforge.io/), [Recoll](https://www.recoll.org/)
  and [Paperless-ngx](https://docs.paperless-ngx.com/).
- OCR uses [Tesseract](https://github.com/tesseract-ocr/tesseract) when it is
  installed, or the optional `tesseract.js` package (not bundled). Scanned PDF
  OCR uses Poppler's `pdftoppm`. SQLite FTS5 is part of SQLite; `node:sqlite`
  is part of Node.
- Bundled code: pdf.js (Apache-2.0, Mozilla Foundation) and CraftWorks
  Standalone File Readers v1.9 (MIT).

## License

[MIT](LICENSE) © 2026 xoxide101
