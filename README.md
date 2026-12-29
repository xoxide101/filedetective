# FileCraft — the file detective

FileCraft tells you what a file really is. Open a file in your browser and
FileCraft reads the bytes, shows the real type, previews it, reads its text
and bytes, and converts it to a copy that is easy to use.

**Live app: [xoxide101.github.io/filedetective](https://xoxide101.github.io/filedetective/)**

No account. No server. No upload. Every file stays in your browser on your
computer.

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
  Inside a ZIP, images, text, **HTML pages** and **PDF** open in place, with
  **Save file** for the entry you are looking at, and **Unpack all files**
  makes a new ZIP.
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
   or drop your own files on the page.
3. Click a file in the case list. Use the **Overview**, **Preview**,
   **Convert** and **Hex & text** tabs.
4. Click **Extension list** in the top bar to see all 682 extensions.

## Run it on your computer

FileCraft is static files. It has no build step and no dependencies to run.

```
cd filedetective
python3 -m http.server 3000
# open http://localhost:3000
```

The tests use Node.js only:

```
npm test                  # 39 pass, 0 fail
node tools/check-types.js # 682 extensions: 610 checked, 72 name only, 0 failing
```

*(The app itself does not need Node. Node is only for the tests and the
checker.)*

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
  anywhere.
- There is no backend, no account, no cookies and no analytics.
- The page loads only its own files from GitHub Pages. The PDF reader
  (pdf.js) is bundled in `js/vendor/`.

## How it works

| Path | What it is |
|---|---|
| `index.html`, `app.css` | The single page and its styles |
| `js/identify.js` | The detector: signatures, structure checks, text sniffing, name checks |
| `js/types.js` | The catalog of 682 extensions: name, MIME type, kind, group, apps |
| `js/app.js` | The interface: case list, tabs, conversion, extension list |
| `js/hash.js`, `js/zip.js`, `js/tables.js` | Checksums, ZIP reading and writing, table helpers |
| `js/vendor/` | Bundled readers: pdf.js (Apache-2.0) and CraftWorks file readers (MIT) |
| `tools/check-types.js` | Makes one test file per supported type and checks the detector and the catalog |
| `test/` | 39 `node:test` tests |
| `docs/` | Extension list (`EXTENSIONS.md`, `extensions.csv`), screenshots and [development notes](docs/DEVELOPMENT.md) |

## What was checked, and what was not

- Checked in Chromium at 1280 × 800 and 600 × 900: the sample files, the
  extension list counts and filters, and one made file for each of the 610
  supported extensions. No page errors, no horizontal overflow.
- Not checked: other browsers than Chromium; very large files (over a few
  hundred MB); encrypted ZIP and Office files; real files from every app or
  camera listed in the catalog. The test files are made by
  `tools/check-types.js` from known signatures.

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
- Bundled code: pdf.js (Apache-2.0, Mozilla Foundation) and CraftWorks
  Standalone File Readers v1.9 (MIT).

## License

[MIT](LICENSE) © 2026 xoxide101
