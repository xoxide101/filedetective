/* FileCraft downloads — HTTP/HTTPS download manager for the local server.
   Uses several Range connections per file, keeps partial parts, resumes after
   pause or restart, limits active downloads, checks optional SHA-256. */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const USER_AGENT = 'FileCraft-Downloads/1.0';
const MAX_CONNECTIONS = 8;
const MAX_ACTIVE = 5;

function derr(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
function clampInt(v, lo, hi, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}
function sanitizeName(name) {
  let s = String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  s = s.replace(/[. ]+$/, '');
  if (!s) s = 'download.bin';
  if (s.length > 180) {
    const ext = path.extname(s).slice(0, 16);
    s = s.slice(0, 180 - ext.length) + ext;
  }
  return s || 'download.bin';
}
function nameFromDisposition(cd) {
  const s = String(cd || '');
  if (!s) return '';
  let m = /filename\*=UTF-8''([^;]+)/i.exec(s);
  if (m) { try { return decodeURIComponent(m[1].trim().replace(/^"|"$/g, '')); } catch (e) { return m[1].trim(); } }
  m = /filename="?([^";]+)"?/i.exec(s);
  return m ? m[1].trim() : '';
}
function nameFromUrl(u) {
  try {
    const p = new URL(u).pathname;
    const base = decodeURIComponent(p.split('/').filter(Boolean).pop() || '');
    return base || '';
  } catch (e) { return ''; }
}
function cleanSha(v) {
  const s = String(v || '').replace(/\s+/g, '').toLowerCase();
  if (!s) return '';
  if (!/^[a-f0-9]{64}$/.test(s)) throw derr(400, 'SHA-256 must be 64 hex characters.');
  return s;
}
function expandDir(p) {
  const s = String(p || '').trim().replace(/^"|"$/g, '');
  if (!s) return '';
  if (s === '~') return os.homedir();
  if (/^~[\\/]/.test(s)) return path.join(os.homedir(), s.slice(2));
  return path.resolve(s);
}
async function sha256File(file) {
  return await new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    rs.on('data', (c) => h.update(c));
    rs.on('end', () => resolve(h.digest('hex')));
  });
}
function abortError() {
  const e = new Error('Aborted');
  e.name = 'AbortError';
  return e;
}

function cleanJob(j) {
  return {
    id: j.id, url: j.url, filename: j.filename, filenameAuto: Boolean(j.filenameAuto),
    target: j.target || 'downloads', libraryId: j.libraryId || 0, libraryName: j.libraryName || '',
    dbSlug: j.dbSlug || '', dir: j.dir, status: j.status,
    size: j.size == null ? null : j.size, received: j.received || 0,
    segments: j.segments ? j.segments.map((g) => ({ start: g.start, end: g.end, pos: g.pos })) : null,
    requestedConnections: j.requestedConnections || 4,
    resumable: j.resumable !== false,
    error: j.error || '', sha256: j.sha256 || '', expectedSha256: j.expectedSha256 || '',
    sha256Ok: j.sha256Ok == null ? null : Boolean(j.sha256Ok),
    finalPath: j.finalPath || '', createdAt: j.createdAt || Date.now(),
    startedAt: j.startedAt || 0, completedAt: j.completedAt || 0, speed: 0,
  };
}

class DownloadManager {
  constructor(opts) {
    this.dataDir = path.resolve(opts.dataDir);
    this.getStore = opts.getStore || (() => null);
    this.getDbSlug = opts.getDbSlug || (() => 'default');
    this.onComplete = opts.onComplete || (() => {});
    this.jobsFile = path.join(this.dataDir, 'downloads.json');
    this.settingsFile = path.join(this.dataDir, 'downloads-settings.json');
    this.defaultDir = path.join(this.dataDir, 'downloads');
    this.settings = { downloadDir: this.defaultDir, maxActive: 2, connections: 4 };
    this.jobs = [];
    this.nextId = 1;
    this.closed = false;
    this.load();
  }

  load() {
    try {
      const rawS = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'));
      if (rawS && typeof rawS === 'object') {
        if (rawS.downloadDir) this.settings.downloadDir = path.resolve(expandDir(rawS.downloadDir));
        this.settings.maxActive = clampInt(rawS.maxActive, 1, MAX_ACTIVE, 2);
        this.settings.connections = clampInt(rawS.connections, 1, MAX_CONNECTIONS, 4);
      }
    } catch (e) { /* first run */ }
    try {
      const raw = JSON.parse(fs.readFileSync(this.jobsFile, 'utf8'));
      if (raw && Array.isArray(raw.jobs)) {
        for (const j of raw.jobs) {
          if (!j || typeof j !== 'object' || !j.id || !j.url) continue;
          const job = cleanJob(j);
          job.id = Number(j.id) || 0;
          if (!job.id) continue;
          if (job.status === 'downloading') job.status = 'queued';
          if (job.status === 'pausing') job.status = 'paused';
          if (job.status === 'removed') continue;
          // A crash may leave segments behind without their partial file.
          if (job.status === 'queued' && job.segments) {
            const part = this._partPath(job);
            if (!fs.existsSync(part)) {
              job.segments.forEach((g) => { g.pos = g.start; });
              job.received = 0;
            }
          }
          job._running = false;
          this.jobs.push(job);
        }
        this.nextId = Math.max(Number(raw.nextId) || 1, ...this.jobs.map((j) => j.id + 1));
      }
    } catch (e) { /* no saved downloads */ }
    this.save();
    // Jobs that were active before the restart continue on their own.
    setImmediate(() => { if (!this.closed) this.pump(); });
  }

  clean(j) { return cleanJob(j); }

  save() {
    if (this._saving) { this._dirty = true; return; }
    this._saving = true;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.jobsFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ nextId: this.nextId, jobs: this.jobs.map(cleanJob) }));
      fs.renameSync(tmp, this.jobsFile);
    } catch (e) { /* disk problem; next save tries again */ }
    this._saving = false;
    if (this._dirty) { this._dirty = false; this.save(); }
  }

  saveSettings() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.settingsFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.settings, null, 2));
      fs.renameSync(tmp, this.settingsFile);
    } catch (e) { /* ignore */ }
  }

  publicSettings() {
    return {
      downloadDir: this.settings.downloadDir,
      defaultDir: this.defaultDir,
      maxActive: this.settings.maxActive,
      connections: this.settings.connections,
    };
  }

  updateSettings(body) {
    const b = body || {};
    if (b.downloadDir != null) {
      const raw = String(b.downloadDir).trim();
      const dir = raw ? path.resolve(expandDir(raw)) : this.defaultDir;
      try { fs.mkdirSync(dir, { recursive: true }); if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder'); }
      catch (e) { throw derr(400, 'Could not use that download folder: ' + (e.message || e)); }
      this.settings.downloadDir = dir;
    }
    if (b.maxActive != null) this.settings.maxActive = clampInt(b.maxActive, 1, MAX_ACTIVE, this.settings.maxActive);
    if (b.connections != null) this.settings.connections = clampInt(b.connections, 1, MAX_CONNECTIONS, this.settings.connections);
    this.saveSettings();
    return this.publicSettings();
  }

  snapshot(job) {
    const out = cleanJob(job);
    out.speed = job.status === 'downloading' ? (job.speed || 0) : 0;
    out.percent = job.size > 0 ? Math.min(100, Math.round((job.received / job.size) * 1000) / 10) : (job.status === 'complete' ? 100 : 0);
    out.parts = job.segments ? job.segments.length : 1;
    out.connections = job.requestedConnections || this.settings.connections;
    if (job.status === 'downloading' && job.speed > 0 && job.size > 0 && job.received < job.size) {
      out.etaSeconds = Math.max(1, Math.round((job.size - job.received) / job.speed));
    } else out.etaSeconds = null;
    return out;
  }

  list() {
    const downloads = this.jobs.slice().sort((a, b) => b.id - a.id).map((j) => this.snapshot(j));
    return { downloads, settings: this.publicSettings(), dataDir: this.dataDir };
  }

  get(id) {
    const job = this.jobs.find((j) => j.id === Number(id));
    if (!job) throw derr(404, 'Download not found.');
    return this.snapshot(job);
  }

  async add(input) {
    const body = input || {};
    const rawUrl = String(body.url || '').trim();
    if (!rawUrl) throw derr(400, 'Type or paste an http or https link.');
    if (rawUrl.length > 4096) throw derr(400, 'The link is too long.');
    let u;
    try { u = new URL(rawUrl); } catch (e) { throw derr(400, 'That link is not a valid URL.'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw derr(400, 'Only http and https links can be downloaded. Magnet links and torrent files are not supported.');
    }
    const expectedSha256 = cleanSha(body.sha256);
    let dir = this.settings.downloadDir;
    let libraryId = 0, libraryName = '';
    const target = String(body.target || '').trim();
    if (/^library:\d+$/.test(target)) {
      libraryId = Number(target.slice(8));
      const lib = this.getStore() && this.getStore().getLibrary(libraryId);
      if (!lib) throw derr(404, 'The source for this download was not found.');
      if (lib.source === 'pull') throw derr(400, 'Choose a folder source, not a pulled copy. A downloaded file needs a real folder.');
      if (!lib.rootPath) throw derr(400, 'This source has no folder on disk.');
      dir = path.resolve(lib.rootPath);
      libraryName = lib.name;
    } else if (target && target !== 'downloads') {
      throw derr(400, 'Bad download target.');
    }
    try { fs.mkdirSync(dir, { recursive: true }); }
    catch (e) { throw derr(400, 'Could not make the download folder: ' + (e.message || e)); }
    const auto = !String(body.filename || '').trim();
    const want = sanitizeName(auto ? (nameFromUrl(rawUrl) || 'download.bin') : body.filename);
    const filename = this._uniqueName(dir, want, null);
    const job = {
      id: this.nextId++, url: rawUrl, filename, filenameAuto: auto,
      target: libraryId ? 'library:' + libraryId : 'downloads', libraryId, libraryName,
      dbSlug: this.getDbSlug(), dir, status: 'queued', size: null, received: 0, segments: null,
      requestedConnections: this.settings.connections, resumable: true, error: '',
      sha256: '', expectedSha256, sha256Ok: null, finalPath: '',
      createdAt: Date.now(), startedAt: 0, completedAt: 0, speed: 0,
      _running: false, _abort: null, _fh: null, _speedTimer: null, _saveAt: 0, _promise: null,
    };
    this.jobs.push(job);
    this.save();
    this.pump();
    return this.snapshot(job);
  }

  _uniqueName(dir, name, exceptJob) {
    const safe = sanitizeName(name);
    const ext = path.extname(safe);
    const stem = ext && ext.length < safe.length ? safe.slice(0, -ext.length) : safe;
    const taken = (cand) => {
      try { if (fs.existsSync(path.join(dir, cand))) return true; } catch (e) { return false; }
      return this.jobs.some((j) => j !== exceptJob && j.dir === dir && j.filename === cand &&
        ['queued', 'downloading', 'paused', 'error'].indexOf(j.status) >= 0);
    };
    if (!taken(safe)) return safe;
    for (let i = 2; i < 10000; i++) {
      const cand = stem + ' (' + i + ')' + ext;
      if (!taken(cand)) return cand;
    }
    return stem + '-' + Date.now() + ext;
  }

  _partPath(job) { return path.join(job.dir, '.' + job.filename + '.fcpart'); }

  async _removePart(job) {
    try { await fsp.rm(this._partPath(job), { force: true }); } catch (e) { /* ignore */ }
  }

  activeCount() { return this.jobs.filter((j) => j._running).length; }

  pump() {
    if (this.closed) return;
    while (this.activeCount() < this.settings.maxActive) {
      const next = this.jobs.slice().sort((a, b) => a.id - b.id).find((j) => j.status === 'queued' && !j._running);
      if (!next) break;
      this._start(next);
    }
  }

  _start(job) {
    job._running = true;
    job._abort = new AbortController();
    job._promise = this._run(job).catch(() => {}).finally(() => {
      job._running = false;
      job._abort = null;
      job._fh = null;
      job._speedTimer = null;
      job._promise = null;
      if (!this.closed) this.pump();
    });
  }

  _startSpeed(job) {
    job._lastBytes = job.received || 0;
    job._lastAt = Date.now();
    clearInterval(job._speedTimer);
    job._speedTimer = setInterval(() => {
      const now = Date.now();
      const dt = (now - job._lastAt) / 1000;
      if (dt > 0) {
        job.speed = Math.max(0, Math.round(((job.received || 0) - job._lastBytes) / dt));
        job._lastBytes = job.received || 0;
        job._lastAt = now;
      }
    }, 700);
  }

  _maybeSave(job) {
    const now = Date.now();
    if (now - (job._saveAt || 0) > 450) { job._saveAt = now; this.save(); }
  }

  async _run(job) {
    const signal = job._abort.signal;
    job.status = 'downloading';
    job.startedAt = job.startedAt || Date.now();
    job.error = '';
    job.speed = 0;
    let fh = null;
    try {
      const partPath = this._partPath(job);
      fs.mkdirSync(job.dir, { recursive: true });
      if (!job.segments && !job.finalPath && !job.received) {
        // First start: ask for one byte to learn the size and Range support.
        const probe = await fetch(job.url, {
          headers: { 'User-Agent': USER_AGENT, Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
          redirect: 'follow', signal,
        });
        if (!probe.ok && probe.status !== 206) {
          throw new Error('The site answered ' + probe.status + (probe.statusText ? ' ' + probe.statusText : '') + '.');
        }
        const disp = probe.headers.get('content-disposition');
        if (job.filenameAuto) {
          const cand = sanitizeName(nameFromDisposition(disp) || nameFromUrl(probe.url || job.url) || job.filename);
          if (cand !== job.filename) job.filename = this._uniqueName(job.dir, cand, job);
        }
        const cr = probe.headers.get('content-range') || '';
        let total = 0;
        if (probe.status === 206) {
          const m = /\/(\d+)\s*$/.exec(cr);
          if (m) total = Number(m[1]) || 0;
        } else {
          total = Number(probe.headers.get('content-length')) || 0;
        }
        try { if (probe.body && probe.body.cancel) await probe.body.cancel(); } catch (e) { /* ignore */ }
        if (probe.status === 206 && total > 0) {
          job.size = total;
          const want = clampInt(job.requestedConnections, 1, MAX_CONNECTIONS, 4);
          const n = Math.max(1, Math.min(want, Math.ceil(total / (64 * 1024))));
          job.segments = [];
          const chunk = Math.ceil(total / n);
          for (let i = 0; i < n; i++) {
            const start = i * chunk;
            const end = Math.min(total, start + chunk) - 1;
            if (start <= end) job.segments.push({ start, end, pos: start });
          }
          job.resumable = true;
        } else {
          job.size = total || 0;
          job.segments = null;
          job.resumable = false;
        }
        job.received = 0;
        this.save();
      }

      const exists = fs.existsSync(partPath);
      if (job.segments && exists) {
        fh = await fsp.open(partPath, 'r+');
        job.received = job.segments.reduce((s, g) => s + Math.max(0, g.pos - g.start), 0);
        if (job.size > 0) { try { const st = await fh.stat(); if (st.size < job.size) await fh.truncate(job.size); } catch (e) { /* ignore */ } }
      } else if (job.segments) {
        fh = await fsp.open(partPath, 'w+');
        job.segments.forEach((g) => { g.pos = g.start; });
        job.received = 0;
        if (job.size > 0) { try { await fh.truncate(job.size); } catch (e) { /* ignore */ } }
      } else {
        // Single connection: always start from zero after a pause.
        fh = await fsp.open(partPath, 'w+');
        job.received = 0;
      }
      job._fh = fh;
      this._startSpeed(job);
      this.save();

      if (job.segments) {
        const pending = job.segments.filter((g) => g.pos <= g.end);
        const workers = Math.max(1, Math.min(job.requestedConnections || 4, pending.length || 1));
        let cursor = 0;
        let firstErr = null;
        const worker = async () => {
          while (true) {
            if (signal.aborted || job.status !== 'downloading') return;
            const g = pending[cursor++];
            if (!g) return;
            try { await this._fetchSegment(job, g, fh, signal); }
            catch (e) {
              if (!firstErr && job.status === 'downloading' && !signal.aborted) {
                firstErr = e;
                try { job._abort.abort(); } catch (e2) { /* ignore */ }
              }
              throw e;
            }
          }
        };
        const results = await Promise.allSettled(Array.from({ length: workers }, worker));
        if (firstErr) throw firstErr;
        if (signal.aborted || job.status !== 'downloading') {
          const bad = results.find((r) => r.status === 'rejected');
          if (bad && bad.reason && bad.reason.name !== 'AbortError') throw bad.reason;
          job.speed = 0; this.save(); return;
        }
      } else {
        await this._fetchWhole(job, fh, signal);
        if (signal.aborted || job.status !== 'downloading') { job.speed = 0; this.save(); return; }
        if (!job.size) job.size = job.received;
      }
      if (job.status !== 'downloading') { job.speed = 0; this.save(); return; }
      if (job.size > 0 && job.received < job.size) throw new Error('The download stopped before the file was complete (' + job.received + ' of ' + job.size + ' bytes).');
      await fh.close(); fh = null; job._fh = null;
      clearInterval(job._speedTimer); job._speedTimer = null;
      const finalName = this._uniqueName(job.dir, job.filename, job);
      const finalPath = path.join(job.dir, finalName);
      await fsp.rename(partPath, finalPath);
      job.filename = finalName;
      job.finalPath = finalPath;
      job.received = job.size = Math.max(job.size || 0, job.received);
      job.sha256 = await sha256File(finalPath);
      job.sha256Ok = job.expectedSha256 ? job.sha256 === job.expectedSha256 : null;
      if (job.expectedSha256 && !job.sha256Ok) {
        job.status = 'error';
        job.error = 'SHA-256 does not match. The file was saved, but its hash is different.';
      } else {
        job.status = 'complete';
        job.error = '';
      }
      job.completedAt = Date.now();
      job.speed = 0;
      this.save();
      if (typeof this.onComplete === 'function') { try { this.onComplete(job); } catch (e) { /* ignore */ } }
    } catch (e) {
      const soft = e && (e.name === 'AbortError' || job.status === 'paused' || job.status === 'cancelled' || job.status === 'removed' || (this.closed && job.status === 'queued'));
      if (!soft) {
        job.status = 'error';
        job.error = (e && e.message) ? String(e.message) : String(e);
      }
      job.speed = 0;
      this.save();
    } finally {
      clearInterval(job._speedTimer); job._speedTimer = null;
      if (fh) { try { await fh.close(); } catch (e) { /* ignore */ } }
      job._fh = null;
      if (job.status === 'cancelled' || job.status === 'removed') await this._removePart(job);
    }
  }

  async _fetchSegment(job, g, fh, signal) {
    const res = await fetch(job.url, {
      headers: { 'User-Agent': USER_AGENT, Range: 'bytes=' + g.pos + '-' + g.end, 'Accept-Encoding': 'identity' },
      redirect: 'follow', signal,
    });
    if (res.status !== 206 && res.status !== 200) throw new Error('The site answered ' + res.status + (res.statusText ? ' ' + res.statusText : '') + '.');
    if (res.status === 200 && g.start !== 0) throw new Error('The site stopped supporting range requests. Press Retry to start again.');
    if (job.status !== 'downloading') { try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (e) { /* ignore */ } throw abortError(); }
    if (!res.body) throw new Error('The site sent no data.');
    const reader = res.body.getReader();
    try {
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        if (signal.aborted || job.status !== 'downloading') throw abortError();
        const buf = Buffer.from(step.value);
        let off = 0;
        while (off < buf.length) {
          const remain = g.end - g.pos + 1;
          if (remain <= 0) break;
          const n = Math.min(remain, buf.length - off);
          await fh.write(buf, off, n, g.pos);
          g.pos += n; job.received += n; off += n;
          this._maybeSave(job);
        }
        if (g.pos > g.end) { try { await reader.cancel(); } catch (e) { /* ignore */ } break; }
      }
    } finally {
      try { reader.releaseLock(); } catch (e) { /* ignore */ }
    }
    if (g.pos <= g.end) {
      if (signal.aborted || job.status !== 'downloading') throw abortError();
      throw new Error('The site closed the connection before the part was complete. Press Resume to try again.');
    }
  }

  async _fetchWhole(job, fh, signal) {
    const res = await fetch(job.url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity' },
      redirect: 'follow', signal,
    });
    if (!res.ok && res.status !== 206) throw new Error('The site answered ' + res.status + (res.statusText ? ' ' + res.statusText : '') + '.');
    const cl = Number(res.headers.get('content-length'));
    if (!job.size && cl > 0) job.size = cl;
    if (!res.body) throw new Error('The site sent no data.');
    const reader = res.body.getReader();
    let pos = 0;
    try {
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        if (signal.aborted || job.status !== 'downloading') throw abortError();
        const buf = Buffer.from(step.value);
        let off = 0;
        while (off < buf.length) {
          const n = buf.length - off;
          await fh.write(buf, off, n, pos);
          pos += n; job.received = pos; off += n;
          this._maybeSave(job);
        }
      }
    } finally {
      try { reader.releaseLock(); } catch (e) { /* ignore */ }
    }
  }

  pause(id) {
    const job = this.jobs.find((j) => j.id === Number(id));
    if (!job) throw derr(404, 'Download not found.');
    if (job._running) {
      job.status = 'paused'; job.speed = 0;
      try { job._abort.abort(); } catch (e) { /* ignore */ }
      this.save();
    } else if (job.status === 'queued') {
      job.status = 'paused'; this.save();
    }
    return this.snapshot(job);
  }

  _resetJob(job) {
    job.received = 0; job.size = null; job.segments = null; job.resumable = true;
    job.sha256 = ''; job.sha256Ok = null; job.finalPath = ''; job.completedAt = 0;
    job.error = ''; job.speed = 0; job.startedAt = 0;
    job.filename = this._uniqueName(job.dir, job.filename, job);
  }

  resume(id) {
    const job = this.jobs.find((j) => j.id === Number(id));
    if (!job) throw derr(404, 'Download not found.');
    if (job._running || job.status === 'downloading' || job.status === 'queued' || job.status === 'complete') return this.snapshot(job);
    if (job.status === 'cancelled' || job.finalPath) this._resetJob(job);
    job.status = 'queued'; job.error = '';
    this.save();
    this.pump();
    return this.snapshot(job);
  }

  retry(id) {
    const job = this.jobs.find((j) => j.id === Number(id));
    if (!job) throw derr(404, 'Download not found.');
    if (job._running) return this.snapshot(job);
    this._resetJob(job);
    job.status = 'queued';
    this.save();
    this.pump();
    return this.snapshot(job);
  }

  cancel(id) {
    const job = this.jobs.find((j) => j.id === Number(id));
    if (!job) throw derr(404, 'Download not found.');
    if (job.status === 'complete') throw derr(400, 'This download is complete. Use Remove record to hide it.');
    if (job._running) {
      job.status = 'cancelled'; job.speed = 0;
      try { job._abort.abort(); } catch (e) { /* ignore */ }
      this.save();
    } else {
      if (job.status !== 'cancelled') { job.status = 'cancelled'; this.save(); }
      this._removePart(job);
    }
    return this.snapshot(job);
  }

  remove(id) {
    const idx = this.jobs.findIndex((j) => j.id === Number(id));
    if (idx < 0) throw derr(404, 'Download not found.');
    const job = this.jobs[idx];
    if (job._running) {
      job.status = 'removed';
      try { job._abort.abort(); } catch (e) { /* ignore */ }
    } else {
      this._removePart(job);
    }
    this.jobs.splice(idx, 1);
    this.save();
    return { ok: true, id: Number(id) };
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    const running = [];
    for (const job of this.jobs) {
      if (job._running) {
        // Resume from the saved parts at the next start.
        job.status = 'queued';
        job.speed = 0;
        if (job._promise) running.push(job._promise);
        try { if (job._abort) job._abort.abort(); } catch (e) { /* ignore */ }
      }
    }
    if (running.length) {
      await Promise.race([
        Promise.allSettled(running),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    this.save();
  }
}

module.exports = { DownloadManager, sanitizeName, cleanSha };
