# FileCraft file library (Build 18)

The file library is a local catalog for files on this computer. It scans
folders that you name, keeps the folder tree, extracts text from common file
types, runs OCR on pictures and scanned PDFs when an OCR engine is present,
and lets you browse, search, sort and export the result. It runs on a small
Node server with SQLite and FTS5. All data stays in a folder on this computer.

The main FileCraft page is still a static browser app. When `/api/health` does
not answer (for example on GitHub Pages), the **File library** button shows
the setup steps instead of the library.

## 1. Start it

Node 22.5 or newer is needed for the built-in `node:sqlite` module. This
workspace was checked with Node 24.22 and SQLite 3.53.

```
cd apps/filecraft
node server/server.js
```

Open `http://127.0.0.1:4318/` and press **File library** in the top bar.

Options:

```
node server/server.js --port 4318 --host 127.0.0.1 --data <folder>
```

| Setting | Default | Use |
| --- | --- | --- |
| `--port` / `FILECRAFT_PORT` | 4318 | HTTP port |
| `--host` | 127.0.0.1 | Bind address. Use 0.0.0.0 only on a trusted network; there is no login. |
| `--data` / `FILECRAFT_DATA_DIR` | `server/data` | Catalog database, OCR cache and copied drop folders |
| `FILECRAFT_OCR_LANG` | `eng` | Tesseract language list, for example `eng+deu` |
| `FILECRAFT_OCR=off` | off | Disable OCR detection |
| `FILECRAFT_OCR_JS=0` | on | Do not use the `tesseract.js` package |
| `FILECRAFT_READ_FULL_MAX` | 64 MB | Larger files get name, size, date and hash only (no text read) |
| `FILECRAFT_HASH_MAX` | 512 MB | Larger files are not hashed |
| `FILECRAFT_EXTRACT_MAX_BYTES` | 64 MB | Limit passed to the document reader |
| `FILECRAFT_MAX_TEXT_CHARS` | 1,000,000 | Stored text cap per file |
| `FILECRAFT_OCR_MAX_BYTES` | 25 MB | Pictures larger than this are not OCR'd |

`npm run library` is the same as `node server/server.js`.

Data in the default data folder:

```
catalog.db, catalog.db-wal, catalog.db-shm   SQLite catalog and full-text index
ocr-cache/                                   downloaded Tesseract language data
libraries/<slug>/files/                      copies of folders dropped in the browser
```

Use one server process for one data folder. A backup can copy the folder
while the server is stopped, or use `sqlite3 catalog.db ".backup backup.db"`.

## 2. What was looked at first

The design was based on a comparison of common file tools:

| Tool | What it is good at | What this build takes from it |
| --- | --- | --- |
| [TreeSize Pro](https://www.jam-software.com/treesize_pro) | Folder-size trees, searches by name, date, size and content, duplicate finding, reports and exports | The tree shows folder totals; Storage shows the largest files, duplicate groups and wasted space; export to JSONL/CSV |
| [WizTree](https://diskanalyzer.com/) | Very fast disk scans by reading the NTFS master file table directly | The idea that scanning must be fast. This build uses an incremental walk and skips unchanged files, but it does not read NTFS internals and is not Windows-only |
| [Everything](https://www.voidtools.com/) | Instant filename search with a small index | An index separate from the files, so lookups do not walk the disk again |
| [DocFetcher](https://docfetcher.sourceforge.io/) / [Recoll](https://www.recoll.org/) | Full-text search inside documents | One full-text index over names, paths and extracted text |
| [Paperless-ngx](https://docs.paperless-ngx.com/) | OCR document archive with tags, correspondents and workflows | OCR text with the source marked, plus a plain-text view for each file |

No code was copied from these programs. The build uses the bundled
CraftWorks reader and PDF.js for text, Tesseract for OCR, and SQLite FTS5 for
search.

## 3. Sources and folder structure

A source is one named folder in the library. There are two ways to add one:

- **Scan a folder on this computer.** Give a path, or press a suggestion for
  Documents, Google Drive or OneDrive. The files are indexed in place and are
  never copied or changed. Remove deletes only the catalog rows and leaves the
  folder on disk.
- **Drop a folder in the browser.** The browser sends each file with its
  relative path; the server copies it to
  `<data>/libraries/<slug>/files/`. Empty folders are sent too. The source
  keeps the name you give it and the tree under it. Remove deletes that
  source's copied folder. Dropping the same folder again into the same source
  updates files in place.

A scan path is shown under the source name. Under the source folder,
each path keeps its relative folders. For example, scanning
`C:\Users\me\Documents` as **Documents** makes `Documents/Invoices/2026/...`
and `Documents/Scans/...`. Select a source on the left, or **All sources** to
search across all of them. Press a folder row to go down; use the crumbs to go
back up. Each source folder can be rescanned or OCR'd on its own.

Google Drive and OneDrive suggestions point to their normal local sync
folders, for example `~/Google Drive`, `~/Library/CloudStorage/...` or
`~/OneDrive`. A cloud folder can also be dropped in. There is no Google or
Microsoft sign-in and no live API connection in this build. Cloud placeholder
files may download when scanned, so scan a synced folder after it is on disk.

## 4. Text and OCR

Text comes from three places and is stored with a source label:

| Source | Files | How |
| --- | --- | --- |
| `text` | Plain text, Markdown, code, CSV, JSON, XML and other text files | Read as text, with the same byte checks as FileCraft |
| `document` | Office files, OpenDocument, RTF, EPUB, mail, HTML and the other CraftWorks formats | Bundled `js/vendor/craftworks-import.js`, the same reader the preview uses |
| `pdf` | PDFs with a text layer | Bundled PDF.js in Node |
| `ocr` | Pictures, and PDFs with no text layer when a rasterizer is present | OCR engine (below) |

A file's text state is `ok`, `empty`, `none` (no text for that type),
`skipped` (over a limit), `error` or `no_engine` (a PDF waiting for OCR).
Search indexes the file name, relative
path and text together. OCR text is tagged `ocr` in results, details and
export. A `.txt` copy can be downloaded from the Text window, and the search
result can be opened in the main FileCraft viewer.

OCR needs one of these engines, found in this order:

1. **Tesseract command-line program** (`tesseract --version` on `PATH`). For
   example `apt install tesseract-ocr` or `brew install tesseract`. Add
   language packs for other languages and set `FILECRAFT_OCR_LANG`.
2. **The optional `tesseract.js` npm package.** Run `npm install` in
   `apps/filecraft` (it is listed in `optionalDependencies`, not required by
   `npm test`). The first OCR run downloads `eng.traineddata` into
   `<data>/ocr-cache/` and needs network access if the file is not there.

Pictures (PNG, JPEG, TIFF, BMP, WebP and GIF) can be OCR'd by either engine.
**Scanned PDF pages** also need Poppler's
`pdftoppm` to turn each page into a picture before OCR. Without `pdftoppm`, a
PDF with no text layer stays in the catalog with the note that PDF OCR needs
Poppler. You can still open the file and search it by name. Use the **Run OCR** button on a
source (or the OCR check box when adding it) to OCR files that have no text
yet. Scans do this automatically when OCR is available.

OCR quality depends on the picture. In the test image here, Tesseract.js read
the invoice line correctly (`Invoice 2026-1042 total 318 dollars`) and made
small errors in the heading. Check important text before you rely on it.

## 5. Storage and exports

**Storage** shows total size, file and folder counts, text and OCR counts,
largest files, and duplicate groups found by SHA-256 content hash. Hashes are
computed only for files up to `FILECRAFT_HASH_MAX` (512 MB by default) and are
reused on later scans when size and modified time are the same.

The top bar has two export links. They use the current source and kind filter:

- **Export for AI (.jsonl)** — one JSON object per line with keys
  `library`, `path`, `name`, `folder`, `ext`, `kind`, `mime`, `size`,
  `modified`, `sha256`, `textSource`, `ocr`, `textChars` and `text`. JSONL is
  easy to feed to a script, a search tool or an AI pipeline. Each file's text
  is cut at `FILECRAFT_MAX_TEXT_CHARS` when it was read.
- **Export CSV** — the same facts without the text column, for a spreadsheet.

There is no zip or single giant archive; each file can also be opened and
saved through the viewer and raw file endpoint.

## 6. How it is built and why it is fast

```
index.html, app.css, js/catalog.js   library page, calls the local API
js/app.js                            leaves and returns to the main app, opens a file from a result
server/server.js                     HTTP server, API routes, static files, one job queue per process
server/store.js                      all SQL, schema, full-text query builder, ranking, export rows
server/scanner.js                    folder walk, incremental scan, OCR pass, folder totals
server/extract.js                    text extraction by type, PDF.js
server/ocr.js                        engine detection, Tesseract CLI / tesseract.js wrapper
test/catalog.test.js                 catalog, search, OCR hook, upload and API tests
```

**Store first, server second.** Every SQL statement is inside
`CatalogStore` in `server/store.js`. The HTTP layer only validates requests
and calls store or scanner functions. That keeps a later move to another
database in one file.

SQLite settings: WAL journal, `synchronous=NORMAL`, foreign keys on, a 32 MB
page cache, and prepared statements for the scan loop. The schema:

- `libraries` — name, slug, kind (`documents`, `folder`, `drop`, `gdrive`,
  `google-drive`, `onedrive`), source (`scan` or `upload`), root path, OCR flag,
  status.
- `folders` — one row per relative folder, with `parent_id`, `depth`,
  `file_count` and `total_bytes` for the whole subtree. Folder totals are
  recalculated at the end of a scan.
- `files` — one row per file keyed by `(library_id, rel_path)`, with size,
  modified time, SHA-256, guessed kind and MIME, text source/state/character
  count, OCR flag and folder link. Indexes cover library+folder, library+ext,
  SHA-256, size and modified time.
- `file_text` — the extracted text, separate so list queries do not read it.
- `files_fts` — an FTS5 table over `name`, `rel_path` and `text`, with the
  `unicode61` tokenizer and diacritic folding.

**Incremental scan.** A file is read again only when its path is new, size or
modified time changed, or a forced rescan is asked for. The file walk collects
paths first, then removes rows whose paths are gone, so moved and deleted
files do not stay in the index. Extraction and hashing happen only for
pending files.

**Search.** Words are quoted and given a prefix wildcard (`"invo"*` finds
`invoice`), joined with AND across name, path and text. Modes are **All
words**, **Exact phrase** and **Name only**. Results use SQLite BM25 ranking
for word searches and sort by name, size, modified time or path when
browsing. Snippets come from FTS5 `snippet()` and mark hits with `\x01` and
`\x02`; the page draws those as `<mark>`. Filters: source, kind, extension,
mode, sort, and paging with `limit`/`offset`. Empty search is a normal
browse query with the same filters and sort.

**Jobs.** Scans, OCR passes and dropped-folder finishes share one in-process
queue. Each job updates the source status; the page shows "Scanning…" and
polls until it is ready. Interrupted jobs become an error state on the next
start and can be rescanned.

## 7. HTTP API

All routes are JSON unless noted. Errors return `{ "error": "message" }` with
a 4xx status. The server has no authentication, so keep it on `127.0.0.1`.

| Method and path | Use |
| --- | --- |
| `GET /api/health` | Build, SQLite version, OCR engine status, folder suggestions |
| `GET /api/libraries` | List sources with counts and current job |
| `POST /api/libraries` | Add a scan source `{name, kind, path, ocr}` or a drop target `{name, kind, upload: true}` |
| `GET /api/libraries/:id` | One source with counts and job |
| `DELETE /api/libraries/:id` | Remove the source from the catalog; deletes copied files only for a dropped source |
| `POST /api/libraries/:id/rescan` | Scan again; `{force: true}` reads all files again |
| `POST /api/libraries/:id/ocr` | OCR files that have no text; `{force: true}` reads text files again too |
| `POST /api/libraries/:id/finish` | Index a dropped folder after its uploads |
| `PUT /api/libraries/:id/files?path=rel/path` | Copy one dropped file (body is the raw bytes) |
| `POST /api/libraries/:id/folders` | Keep an empty dropped folder `{path}` |
| `GET /api/libraries/:id/browse?path=` | Folders and files at a path, with totals and crumbs |
| `GET /api/libraries/:id/storage` | Totals, largest files, duplicate groups |
| `GET /api/libraries/:id/export?format=jsonl\|csv` | Download the source's rows |
| `GET /api/search?q=&library=&mode=&kind=&ext=&sort=&limit=&offset=` | Search or browse across all sources or one |
| `GET /api/export?format=jsonl\|csv&library=&kind=` | Download all rows or one source |
| `GET /api/storage?library=` | Storage for one source or all |
| `GET /api/files/:id` | File facts and extracted text |
| `GET /api/files/:id/text` | Text plus source, state and OCR flag |
| `GET /api/files/:id/raw[?download=1]` | Original bytes, read from disk now |

## 8. Moving to a stronger backend later

This build uses SQLite first. That fits one computer and one user. Move to a
shared or larger backend when more than one computer must see the same
catalog, when two people write at the same time, or when the index no longer
fits well on one disk.

The parts that make the move smaller:

1. **One store boundary.** Replace `CatalogStore` (or add a second store with
   the same methods) for SQL. The routes, scanner and page do not know which
   database is used. `GET /api/health` already reports `backend.engine`.
2. **Portable rows.** `GET /api/export?format=jsonl` has every fact and the
   text for each file. It can seed a new database without reading the files
   again; paths and hashes let a later scan reconcile changes.
3. **A pull-based text index.** FTS5 is only an index over `name`, `rel_path`
   and `text`. For many users, copy the metadata to PostgreSQL and send the
   same rows to a dedicated search engine, with SQLite or files still holding
   the original files.

Suggested target if the time comes:

- **PostgreSQL** for sources, folders, files and text. Use `pg_trgm` for
  partial names and `tsvector`/GIN for full-text search; keep the same
  `UNIQUE(library_id, rel_path)` key and recompute folder totals with
  recursive CTEs.
- **Meilisearch or OpenSearch** as a separate, rebuildable search index if
  searches need typo tolerance, faceting or cross-computer scale. It does not
  need to be the source of truth: rebuild it from the database or the JSONL
  export.
- **Vector search** (for example `pgvector`) over chunks of the same text if
  AI retrieval needs semantic matches. Keep `textSource`, path and hash with
  each chunk so answers can point back to a file.

None of this second backend is built yet. The schema version is stored in
`meta.schema_version` so a future migration can tell which layout it is
reading.

## 9. Limits and what was not tried

- No login. Do not expose the server to the public internet. The default bind
  address is `127.0.0.1`.
- No live Google Drive or OneDrive sign-in. Use synced folders or drop a
  folder. Placeholder-only cloud files may fail or download when read.
- No file watcher. New and changed files show up after **Rescan**, not by
  themselves. The browser page polls only while a job is running.
- No NTFS master-file-table scan. The scan walks directories with Node's
  file system calls.
- OCR of PDF pages needs both an OCR engine and `pdftoppm`; this workspace did
  not have `pdftoppm` or the Tesseract command-line program, so only the
  `tesseract.js` image path was tested with a real engine here. The PDF OCR
  path was tested with a stand-in engine and a made PDF.
- Other OCR languages, handwriting, rotated or poor pictures and very large
  pictures were not checked.
- Search snippets can be empty for a hit that is only in a very long word or
  outside the snippet window; the file still appears.
- Files over the text, hash or OCR limits are listed with those facts missing
  and say why in the file details.
- The cloud browser used for checks did not report download events, even for a
  plain data link. The export routes were checked with direct requests
  (`Content-Disposition`, row count, JSONL text) and the buttons are normal
  links, but the final save dialog was not observed there.
- Real PDF OCR, real Office files, scanned documents and large folders (many
  thousands of files) were not tried in this build. Made text, HTML, PDF and
  PNG files were used.
