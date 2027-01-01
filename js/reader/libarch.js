/* RAR (CBR) and 7-Zip (CB7) reading through the vendored libarchive.js worker,
   loaded only when such a file is opened. API: window.FileCraftLibArchive */
(function (root) {
  'use strict';

  const MAX_ARCHIVE = 1024 * 1024 * 1024;
  const MAX_ENTRY = 100 * 1024 * 1024;
  const MAX_TOTAL = 1536 * 1024 * 1024;
  const VENDOR = 'js/vendor/libarchive/';

  const kind = (head) => {
    if (head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return 'rar';
    if (head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf) return '7z';
    return '';
  };

  let loading;
  function load() {
    if (!loading) {
      loading = (async () => {
        if (root.location && root.location.protocol === 'file:') throw new Error('CBR and CB7 comics need FileCraft to be served over http(s); a page opened straight from disk cannot start the unpacker.');
        const base = new URL(VENDOR, root.document.baseURI);
        const { Archive } = await import(new URL('libarchive.js?v=2.0.2', base).href);
        return { Archive, workerUrl: new URL('worker-bundle.js?v=2.0.2', base).href };
      })().catch((e) => { loading = null; throw e; });
    }
    return loading;
  }

  const TIMEOUT = 60000;

  /* A worker that fails without an error event would otherwise leave the caller waiting for ever. */
  function within(promise, ms) {
    let timer;
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('The RAR/7-Zip unpacker did not answer in time.')), ms); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  async function openWorker(blob, timeout) {
    const { Archive, workerUrl } = await load();
    let worker, fail;
    const failed = new Promise((resolve, reject) => { fail = reject; });
    failed.catch(() => {});
    Archive.init({
      getWorker() {
        worker = new Worker(workerUrl, { type: 'module' });
        worker.addEventListener('error', () => fail(new Error('The RAR/7-Zip unpacker could not start in this browser.')));
        return worker;
      },
    });
    let archive;
    try {
      archive = await within(Promise.race([Archive.open(blob), failed]), timeout);
    } catch (e) {
      if (worker) worker.terminate();
      throw e;
    }
    // The wrapper's tree API turns entry names into object keys, so only the worker's flat lists are used.
    return { client: archive.client, failed, close: () => worker.terminate() };
  }

  /* { entries: [{ name, size }], read(entry) -> Uint8Array, close() }.
     bulk unpacks everything in one pass on the first read, which solid archives need for page turning. */
  async function open(blob, options) {
    const { bulk = false, connect = openWorker, timeout = TIMEOUT } = options || {};
    if (blob.size > MAX_ARCHIVE) throw new Error('This archive is over 1 GB, which is too large to unpack in the browser.');
    const w = await connect(blob, timeout);
    /* A terminated worker never answers, so closing has to reject whatever is still waiting. */
    let stop;
    const closed = new Promise((resolve, reject) => { stop = reject; });
    closed.catch(() => {});
    const call = (p) => Promise.race([p, w.failed, closed]);
    const protectedError = () => new Error('This archive is password protected. FileCraft does not open protected files.');
    let list, all;
    try {
      if (await within(call(w.client.hasEncryptedData()), timeout) === true) throw protectedError();
      list = (await within(call(w.client.listFiles()), timeout)).filter((e) => e.type === 'FILE');
      if (!list.length) throw new Error('No files could be read from this archive. It may be damaged or password protected.');
      if (list.reduce((sum, e) => sum + e.size, 0) > MAX_TOTAL) throw new Error('This archive unpacks to more than the safety size limit.');
    } catch (e) {
      w.close();
      throw e;
    }
    const damaged = (e) => {
      throw new Error(/passphrase|encrypt/i.test(e && e.message) ? protectedError().message : 'This archive could not be unpacked. It may be damaged or use an unsupported method.');
    };
    return {
      entries: list.map((e) => ({ name: e.path, size: e.size })),
      async read(entry) {
        if (entry.size > MAX_ENTRY) throw new Error('An entry is over the safety size limit.');
        if (!bulk) return (await within(call(w.client.extractSingleFile(entry.name)), timeout).catch(damaged)).fileData;
        if (!all) {
          // Unpacking everything expands every member, not only the one asked for.
          if (list.some((e) => e.size > MAX_ENTRY)) throw new Error('This archive has an entry over the safety size limit.');
          all = call(w.client.extractFiles())
            .then((files) => new Map(files.map((f) => [f.path, f.fileData])), damaged)
            .finally(() => w.close());
        }
        const data = (await all).get(entry.name);
        if (!data) throw new Error('This page is missing from the archive.');
        return data;
      },
      close: () => { stop(new Error('This archive was closed.')); w.close(); },
    };
  }

  root.FileCraftLibArchive = { kind, open };
  if (typeof module !== 'undefined') module.exports = root.FileCraftLibArchive;
})(typeof window !== 'undefined' ? window : globalThis);
