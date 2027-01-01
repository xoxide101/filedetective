# Library mode

Open it with **Library view** at the top of the right-hand side (or the Library mode button at the top of the page), or add `#library` to the page address. **File details** switches back, as does picking a file in the list. The choice is remembered. Before any file is open, the Library fills the window and **‹ Files** closes it.

Library mode shelves music, movies and TV, books, comics, magazines and newspapers, and opens them in its own reader or player. It works offline and never writes to your files or to another app's library.

## Adding things

### What FileCraft already has

Files open as case files, and everything in the **File library**, appear in Library mode by themselves: each time it is opened it reads those lists again, so nothing has to be added twice. Removing something there removes it here. This is read-only and never asks for folder permission on its own; a folder that needs it is read when you open one of its files. Loose `.txt`, `.md` and HTML files are left out (add them by hand if wanted). The local server's catalog is included when the File library is set to server mode.

### Where a thing is

The two views say the same things about a file:

- In the file list, a book, magazine, newspaper or comic book has a small colour icon beside its file type: **Bk**, **Mg**, **Np** or **Cm** (music and video keep a small shelf chip beside the Temp / in "database" chip), and an open file has **Read** (or **Play**) and **Show on shelf**.
- The **Read:** tick boxes show any of the ticked types, and folders that hold one. Typing `magazine` (or another type) in the list's search box finds them too. **Sort** orders the list by type or name; folders stay first.
- A magazine or newspaper filed as a book can be moved with right-click. The guess comes from folder names, then known titles.
- On a Library card, a chip says `in "database"`, `Temp` or `Not in File library`. The `⋯` menu (or right-click) adds where it was found, and **Show in Files** goes back to it without adding a second copy.
- **Show in Files** and picking a file in the list both go back to **File details**.

### Other ways

| Source | How it behaves |
|---|---|
| Add folder | Uses the browser's folder picker. The folder is remembered; the browser may ask again before reading it. |
| Add files | Fallback for browsers without a folder picker. The list is remembered, but the files must be chosen again after a reload. |
| This computer's FileCraft catalog | Uses the local server's libraries (see [CATALOG.md](CATALOG.md)). |

PDF and text files are shelved by folder name (put magazines under a `Magazines` folder and newspapers under `Newspapers`) or by a well-known publication name such as The Wall Street Journal. A compact date in the name (`20261223`) is read as the issue date.

### Drag and drop, and files already open

Drop files or folders onto Library mode and choose a shelf, or leave it on **Automatic**. Dropping onto a shelf tab preselects that shelf. In the normal view, use **Add to Library…** above the file, or right-click it in the file list and press a shelf name (Books, Comics, Magazines, Newspapers and so on) to add it in one click.

**Move to shelf…** in an item's menu (or **Move all to shelf…** for a series) corrects a wrong shelf; the choice is kept when the folder is rescanned.

**Find similar in its folder…** in the add dialog scans a folder you pick for files of the same type and offers to add them.

A file dropped without a file handle is kept as a copy in the browser (up to 500 MB); a larger one must be added again after a reload.

### Duplicates

Local files of the same size are compared by a hash of their contents. Identical files appear once, with a "+N" badge for the extra copies. Nothing is deleted from your disk.

Calibre `metadata.opf` and covers, Calibre's `metadata.db` (when the chosen folder holds the library root; title, authors, series and year), `ComicInfo.xml` and Kodi `.nfo` files are read automatically. An iTunes or Apple Music library XML can be imported from **Sources**.

### Library servers

**Sources → Connect a library server** reaches OPDS (Calibre content server, Komga, Kavita), Jellyfin, Plex and Audiobookshelf. Nothing is contacted until you enter an address. Credentials stay in this browser. Where the server refuses browser requests, tick the option to relay through the local FileCraft server (same origin only, loopback only, read-only).

## Reader

| Format | Notes |
|---|---|
| EPUB, FB2, MOBI, AZW, AZW3, PRC | Paged, with contents, bookmarks and saved position. |
| PDF | Contents from the outline, fit and zoom. Scripts are not evaluated. |
| CBZ, CBT, CBR, CB7 | Fit, zoom, two pages and right-to-left. |
| DjVu | Page images with fit, zoom and two pages; no contents or text search. |
| HTML, TXT, Markdown | Shown as sanitised text pages. |

DjVu is read with the vendored [djvu-rs](../js/vendor/djvu/NOTICE.md). It needs the page served over http(s), refuses files over 512 MB, and opens single-file documents only, not ones split across several files.

CBR and CB7 are unpacked in memory by the vendored [libarchive.js](../js/vendor/libarchive/NOTICE.md), which is loaded only when one is opened. They need the page served over http(s), not opened from disk. Archives over 1 GB are refused. Scanning reads their `ComicInfo.xml` for series and order; above 300 MB it is skipped and the comic gets a drawn cover.

Kindle books are read with the vendored [foliate-js](../js/vendor/foliate/NOTICE.md) MOBI module. KF8/AZW3 and HUFF/CDIC books need the page served over http(s); opened from disk, only the simpler older MOBI books open.

DRM or password protected files are reported as unsupported; FileCraft does not try to open them.

### Zoom and magnifier

The reader's status bar holds the zoom controls: fit and zoom for PDF, comic and DjVu pages, text size for books. Select the percentage to go back to 100%.

The magnifying-glass button (or **Z**) puts a lens on the page that follows the mouse or a finger, at 1.5× to 4×. On a touch screen it sits above the finger. PDF and DjVu pages are redrawn more sharply inside it. While it is on, turn pages with the arrows; **Esc** turns it off.

## Music and video

Playback uses the browser's own codecs. A file the browser cannot play says so, and can be saved to open in a desktop player.

## Covers, spines and backs

Every item has a front, a spine and a back, used by the **Spines** shelf and by **⋯ → Covers and spine** (single faces, full wrap, or standing and turnable). Missing faces are drawn from the title.

Art is taken, in this order, from:

1. Pictures you load in the case view, including one full wrap that is cut into back, spine and front.
2. Pictures next to the item: `Title.spine.jpg`, `Title.back.jpg`, or `spine.jpg` and `back.jpg` in its folder.
3. Pictures inside an EPUB or CBZ (front covers are also read from CBR and CB7).

Online search is optional: Cover Art Archive (music), Open Library (books) and Openverse. Each shows what will be sent before you press **Search**. Check a picture's licence before sharing it.

**Export for ABDGCraft** saves a ZIP with `name.front.jpg`, `name.spine.jpg`, `name.back.jpg` and `name.json` (title and size in millimetres). Page counts are not detected, so spine thickness is a typical value for the kind of item.

## Adding actions

What can be done with an item is a small registry, so another app can be added without changing the Library:

```js
FileCraftLibCore.registerAction({
  id: 'my-app', label: 'Send to My App', order: 80,
  test: (item) => item.shelf === 'comics',
  run: async (item) => { const blob = await FileCraftLibSources.blobFor(item, true); /* … */ },
});
```

Art can be handed back with `FileCraftArt.set(item, 'back', blob, credit)`.

## Limits

- Jellyfin, Plex and Audiobookshelf support has not been tried against real servers, and OPDS only against a test stand-in.
- The back cover embedded in a music file's tags is not read.
