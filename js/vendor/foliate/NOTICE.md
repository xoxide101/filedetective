`mobi.js` is from [foliate-js](https://github.com/johnfactotum/foliate-js) 1.0.1, MIT licence (see `LICENSE`). Local changes: the HUFF/CDIC decoder has size, depth and zero-length limits against malformed books (marked `FileCraft`), `huffcdic` is exported for tests, and `open()` takes `headerOnly` for reading covers. `package.json` is added so older Node releases load the file as a module.

FileCraft uses it for KF8 (AZW3) and HUFF/CDIC compressed Kindle books, through `js/reader/kindle.js`. Its output is sanitised like any other book content.
