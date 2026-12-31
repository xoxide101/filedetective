/* FileCraft AI — language engines for English words.
   Engines: the browser's built-in translator, local LLMs on this computer
   (Ollama, LM Studio, llama.cpp server — OpenAI-compatible chat), free API
   keys (Google Gemini, Cloudflare Workers AI, Hugging Face) and Transformers.js
   in this browser (model downloaded once and cached; runs on ONNX Runtime Web).
   Keys and settings stay in this browser (localStorage). Browser and Node.
   API: window.FileCraftAI = { STORE_KEY, DEFAULTS, ENGINES, LOCAL_IDS, getConfig, saveConfig,
     resetConfig, normalizeConfig, normalizeUrl, currentEngine, canTranslate, engineLabel,
     setupMessage, translate, detectLocal, cleanReply, modelCodes, openDialog, closeDialog,
     _setFetch, _resetMemory } */
(function (root) {
  'use strict';

  const STORE_KEY = 'filecraft.ai.v1';
  const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';
  const DEFAULTS = {
    engine: 'browser',
    ollama: { url: 'http://127.0.0.1:11434', model: '' },
    lmstudio: { url: 'http://127.0.0.1:1234', model: '' },
    llamacpp: { url: 'http://127.0.0.1:8080', model: '' },
    gemini: { key: '', model: 'gemini-3.5-flash-lite' },
    cloudflare: { account: '', token: '', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' },
    huggingface: { token: '', model: 'Qwen/Qwen2.5-7B-Instruct' },
    transformers: { model: 'auto' },
  };
  /* "auto": a small one-language model where one exists on Hugging Face (about 80-300 MB), else m2m100_418M (about 470 MB) for every language */
  const OPUS_EN = {
    ja: 'Xenova/opus-mt-ja-en', zh: 'Xenova/opus-mt-zh-en', ko: 'Xenova/opus-mt-ko-en', ru: 'Xenova/opus-mt-ru-en',
    uk: 'Xenova/opus-mt-uk-en', ar: 'Xenova/opus-mt-ar-en', hi: 'Xenova/opus-mt-hi-en', th: 'Xenova/opus-mt-th-en',
  };
  const ENGINES = [
    { id: 'browser', label: 'Browser translator', group: 'browser' },
    { id: 'ollama', label: 'Ollama', group: 'local' },
    { id: 'lmstudio', label: 'LM Studio', group: 'local' },
    { id: 'llamacpp', label: 'llama.cpp server', group: 'local' },
    { id: 'gemini', label: 'Google Gemini', group: 'api' },
    { id: 'cloudflare', label: 'Cloudflare Workers AI', group: 'api' },
    { id: 'huggingface', label: 'Hugging Face Inference', group: 'api' },
    { id: 'transformers', label: 'Transformers.js', group: 'web' },
  ];
  const LOCAL_IDS = ['ollama', 'lmstudio', 'llamacpp'];
  const LOCAL_NAME = { ollama: 'Ollama', lmstudio: 'LM Studio', llamacpp: 'llama.cpp server' };
  const API_NAME = { gemini: 'Google Gemini', cloudflare: 'Cloudflare Workers AI', huggingface: 'Hugging Face' };
  const SYSTEM_PROMPT = 'You translate short file names and text to natural English. Keep years, numbers, release tags (for example 1080p, 10bits, BluRay, x265, EAC3, DUB, MULTi, WEB-DLRip) and words that are already English unchanged. Reply with the English translation only. No quotes, no notes, no extra words.';
  const LANG_LABEL = {
    zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', uk: 'Ukrainian', el: 'Greek', he: 'Hebrew', ar: 'Arabic',
    hi: 'Hindi', bn: 'Bengali', pa: 'Punjabi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
    th: 'Thai', hy: 'Armenian', ka: 'Georgian',
    fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', sv: 'Swedish',
    da: 'Danish', cs: 'Czech', hu: 'Hungarian', ro: 'Romanian', tr: 'Turkish', vi: 'Vietnamese', id: 'Indonesian', fi: 'Finnish',
  };
  const NLLB_CODES = {
    zh: 'zho_Hans', ja: 'jpn_Jpan', ko: 'kor_Hang', ru: 'rus_Cyrl', uk: 'ukr_Cyrl', el: 'ell_Grek', he: 'heb_Hebr', ar: 'arb_Arab',
    hi: 'hin_Deva', bn: 'ben_Beng', pa: 'pan_Guru', gu: 'guj_Gujr', ta: 'tam_Taml', te: 'tel_Telu', kn: 'kan_Knda',
    ml: 'mal_Mal', th: 'tha_Thai', hy: 'hye_Armn', ka: 'kat_Geor',
    fr: 'fra_Latn', de: 'deu_Latn', es: 'spa_Latn', it: 'ita_Latn', pt: 'por_Latn', nl: 'nld_Latn', pl: 'pol_Latn',
    sv: 'swe_Latn', da: 'dan_Latn', cs: 'ces_Latn', hu: 'hun_Latn', ro: 'ron_Latn', tr: 'tur_Latn', vi: 'vie_Latn', id: 'ind_Latn', fi: 'fin_Latn',
  };

  /* ---------- small helpers ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function normalizeUrl(u) {
    let s = String(u == null ? '' : u).trim();
    if (!s) return '';
    /* A bare port ("9931" or ":9931") means 127.0.0.1 on that port. */
    if (/^:?\d{1,5}$/.test(s)) s = '127.0.0.1:' + s.replace(/^:/, '');
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s.replace(/\/+$/, '');
  }
  function normalizeConfig(raw) {
    const out = clone(DEFAULTS);
    if (!isObj(raw)) return out;
    if (ENGINES.some((e) => e.id === raw.engine)) out.engine = raw.engine;
    for (const id of Object.keys(DEFAULTS)) {
      if (id === 'engine') continue;
      const src = raw[id];
      if (!isObj(src)) continue;
      for (const f of Object.keys(DEFAULTS[id])) {
        if (typeof src[f] === 'string') out[id][f] = f === 'url' ? normalizeUrl(src[f]) : src[f].trim();
      }
      if (DEFAULTS[id].url !== undefined && !out[id].url) out[id].url = DEFAULTS[id].url;
    }
    return out;
  }

  /* ---------- settings (localStorage in the browser, memory in Node) ---------- */
  const mem = {};
  function storeGet(k) {
    try { if (root.localStorage) return root.localStorage.getItem(k); } catch (e) { /* private mode */ }
    return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
  }
  function storeSet(k, v) {
    mem[k] = v;
    try { if (root.localStorage) root.localStorage.setItem(k, v); } catch (e) { /* keep the memory copy */ }
  }
  function getConfig() {
    let raw = null;
    const txt = storeGet(STORE_KEY);
    if (txt) { try { raw = JSON.parse(txt); } catch (e) { raw = null; } }
    return normalizeConfig(raw);
  }
  function saveConfig(cfg) {
    const c = normalizeConfig(cfg);
    storeSet(STORE_KEY, JSON.stringify(c));
    return c;
  }
  function resetConfig() {
    delete mem[STORE_KEY];
    try { if (root.localStorage) root.localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
  }
  function currentEngine() { return getConfig().engine; }
  function canTranslate(cfg) {
    const c = normalizeConfig(cfg || getConfig());
    switch (c.engine) {
      case 'ollama': case 'lmstudio': case 'llamacpp': return !!(c[c.engine].url && c[c.engine].model);
      case 'gemini': return !!(c.gemini.key && c.gemini.model);
      case 'cloudflare': return !!(c.cloudflare.account && c.cloudflare.token && c.cloudflare.model);
      case 'huggingface': return !!(c.huggingface.token && c.huggingface.model);
      case 'transformers': return !!c.transformers.model;
      default: return false;
    }
  }
  function engineLabel(cfg) {
    const c = normalizeConfig(cfg || getConfig());
    const m = (id) => c[id].model || 'no model';
    switch (c.engine) {
      case 'ollama': return 'Ollama (' + m('ollama') + ') at ' + c.ollama.url;
      case 'lmstudio': return 'LM Studio (' + m('lmstudio') + ') at ' + c.lmstudio.url;
      case 'llamacpp': return 'llama.cpp server (' + m('llamacpp') + ') at ' + c.llamacpp.url;
      case 'gemini': return 'Google Gemini (' + m('gemini') + ')';
      case 'cloudflare': return 'Cloudflare Workers AI (' + m('cloudflare') + ')';
      case 'huggingface': return 'Hugging Face Inference (' + m('huggingface') + ')';
      case 'transformers': return 'Transformers.js (' + (c.transformers.model || 'auto') + ') in this browser';
      default: return 'the browser built-in translator';
    }
  }
  function setupMessage(cfg) {
    const c = normalizeConfig(cfg || getConfig());
    switch (c.engine) {
      case 'ollama': case 'lmstudio': case 'llamacpp': return LOCAL_NAME[c.engine] + ' needs its address and model. Open Language AI… and set them.';
      case 'gemini': return 'Google Gemini needs an API key. Open Language AI… and paste it.';
      case 'cloudflare': return 'Cloudflare Workers AI needs an Account ID and an API token. Open Language AI… and set them.';
      case 'huggingface': return 'Hugging Face needs a token. Open Language AI… and set it.';
      case 'transformers': return 'Transformers.js needs a model name. Open Language AI… and set it.';
      default: return 'Pick an engine in Language AI….';
    }
  }

  /* ---------- network ---------- */
  let fetchImpl = null;
  function getFetch() {
    if (fetchImpl) return fetchImpl;
    return typeof fetch === 'function' ? fetch : null;
  }
  function hintFor(label) {
    if (LOCAL_IDS.some((id) => LOCAL_NAME[id] === label)) return 'Check that ' + label + ' is running and that the Address and port in Language AI… match it. If this page is not on the same address, the LLM must allow this page (CORS): for Ollama set OLLAMA_ORIGINS=* before it starts; in LM Studio turn on CORS in the server settings; llama.cpp server allows it by default.';
    if (label === 'Cloudflare Workers AI') return 'Cloudflare does not allow browser pages to call its API (no CORS). Use Google Gemini, a local LLM or Transformers.js instead.';
    if (label === 'Google Gemini' || label === 'Hugging Face') return 'Check the internet connection and the key or token in Language AI….';
    return 'Check the internet connection, or use another engine in Language AI….';
  }
  function apiMessage(data, text) {
    if (data) {
      if (Array.isArray(data.errors) && data.errors[0] && data.errors[0].message) return String(data.errors[0].message);
      if (typeof data.error === 'string') return data.error;
      if (data.error && data.error.message) return String(data.error.message);
      if (typeof data.message === 'string') return data.message;
    }
    return String(text || '').replace(/\s+/g, ' ').slice(0, 180);
  }
  function httpError(status, data, text, label) {
    const msg = apiMessage(data, text);
    if (label === 'Hugging Face' && status === 402) return new Error('Hugging Face needs credits or PRO for Inference Providers (HTTP 402). For a free engine, use Transformers.js in this browser or a local LLM.');
    if (label === 'Google Gemini' && status === 400 && /api[_ ]key (not valid|invalid|expired)|API_KEY_INVALID/i.test(msg)) return new Error('Google Gemini did not accept the API key (HTTP 400). Get a key at https://aistudio.google.com/apikey and paste it in Language AI…, then press Test engine. ' + msg);
    if (status === 401 || status === 403) return new Error('The key was not accepted by ' + label + ' (HTTP ' + status + '). Check the key or token in Language AI….' + (msg ? ' ' + msg : ''));
    if (status === 404) return new Error(label + ' could not find the server or model (HTTP 404). Check the address and model name in Language AI….' + (msg ? ' ' + msg : ''));
    if (status === 429) return new Error(label + ' is busy or the free allowance is used up (HTTP 429). Try again later.');
    return new Error(label + ' refused the request (HTTP ' + status + ')' + (msg ? ': ' + msg : '.'));
  }
  async function requestJson(url, options, timeoutMs, label) {
    const f = getFetch();
    if (!f) throw new Error('This browser cannot call the engine (no fetch).');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) { /* ignore */ } }, timeoutMs || 60000) : 0;
    let res;
    try {
      res = await f(url, Object.assign({}, options || {}, ctrl ? { signal: ctrl.signal } : {}));
    } catch (e) {
      if (e && (e.name === 'AbortError' || /aborted/i.test(String(e.message || '')))) throw new Error(label + ' did not answer in time. ' + hintFor(label));
      throw new Error('Could not reach ' + label + '. ' + hintFor(label));
    } finally {
      clearTimeout(timer);
    }
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) throw httpError(res.status, data, text, label);
    if (data == null) throw new Error(label + ' gave an answer FileCraft cannot read. ' + hintFor(label));
    return data;
  }

  /* ---------- engine calls ---------- */
  function cleanReply(text) {
    let s = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
    if (!s) return '';
    s = s.replace(/^```[a-zA-Z]*\s*/,'').replace(/\s*```$/,'').trim();
    s = s.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '';
    s = s.replace(/^(translation|translated text|english|answer|output)\s*[:=]\s*/i, '');
    s = s.replace(/^["'`“”‘’«»]+|["'`“”‘’«»]+$/g, '').trim();
    s = s.replace(/[.。]+$/, '').trim();
    s = s.replace(/^["'`“”‘’«»]+|["'`“”‘’«»]+$/g, '').trim();
    return s.replace(/\s+/g, ' ');
  }
  function openaiText(j) {
    if (!isObj(j)) return '';
    const c = Array.isArray(j.choices) && j.choices[0];
    if (c) {
      const m = c.message;
      if (m && typeof m.content === 'string') return m.content;
      if (m && Array.isArray(m.content)) return m.content.map((p) => (p && (p.text || (typeof p === 'string' ? p : ''))) || '').join('');
      if (typeof c.text === 'string') return c.text;
    }
    return '';
  }
  function tsText(out) {
    let r = Array.isArray(out) ? out[0] : out;
    if (Array.isArray(r)) r = r[0];
    if (isObj(r)) return String(r.translation_text || r.generated_text || '');
    return typeof r === 'string' ? r : '';
  }
  function modelCodes(lang, model) {
    if (/nllb/i.test(String(model || ''))) return { src: NLLB_CODES[lang] || 'eng_Latn', tgt: 'eng_Latn' };
    return { src: lang || 'en', tgt: 'en' };
  }
  function resolveModel(lang, model) {
    const m = String(model == null ? '' : model).trim();
    if (m && m !== 'auto') return m;
    return OPUS_EN[lang] || 'Xenova/m2m100_418M';
  }
  function withTimeout(promise, ms, message) {
    let timer = 0;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  function chatBody(model, sys, user) {
    return JSON.stringify({
      model: model,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
      temperature: 0, max_tokens: 100, stream: false,
    });
  }

  /* Transformers.js: load the library from a CDN, download the model once, keep it in the browser cache */
  let tsLib = null;
  const tsPipes = new Map();
  async function tsLibLoad() {
    if (!tsLib) {
      try { tsLib = await import(TRANSFORMERS_CDN); }
      catch (e) { tsLib = null; throw new Error('Could not load Transformers.js from cdn.jsdelivr.net. Check the internet connection, or use another engine in Language AI….'); }
    }
    return tsLib;
  }
  function tsPipe(model, status) {
    const key = String(model || '');
    if (tsPipes.has(key)) return tsPipes.get(key);
    const p = (async () => {
      const lib = await tsLibLoad();
      let lastPct = -1;
      const progress = (data) => {
        if (!data || typeof status !== 'function') return;
        if (data.status === 'progress' && typeof data.progress === 'number') {
          const pct = Math.max(0, Math.min(100, Math.round(data.progress)));
          if (pct !== lastPct) { lastPct = pct; status('Getting the ' + key + ' model: ' + pct + '%'); }
        }
      };
      return lib.pipeline('translation', key, { progress_callback: progress });
    })();
    p.catch(() => { tsPipes.delete(key); });
    tsPipes.set(key, p);
    return p;
  }
  /* In a browser the model runs in a Web Worker so the page stays responsive while
     the model downloads and while it translates. Node and old browsers use the
     main-thread path above. */
  let tsWorker = null;
  let tsSeq = 0;
  const tsPending = new Map();
  function tsWorkerStart() {
    if (tsWorker) return tsWorker;
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
    const code = [
      "'use strict';",
      'let libPromise = null; const pipes = new Map();',
      'self.onmessage = async (ev) => {',
      '  const m = ev.data || {};',
      '  try {',
      "    if (m.type !== 'run') return;",
      '    if (!libPromise) libPromise = import(' + JSON.stringify(TRANSFORMERS_CDN) + ');',
      '    const L = await libPromise;',
      '    let pipe = pipes.get(m.model);',
      '    if (!pipe) {',
      '      let last = -1;',
      "      pipe = await L.pipeline('translation', m.model, { progress_callback: (d) => {",
      "        if (d && d.status === 'progress' && typeof d.progress === 'number') {",
      '          const pct = Math.max(0, Math.min(100, Math.round(d.progress)));',
      "          if (pct !== last) { last = pct; self.postMessage({ type: 'status', id: m.id, text: 'Getting the ' + m.model + ' model: ' + pct + '%' }); }",
      '        }',
      '      } });',
      '      pipes.set(m.model, pipe);',
      '    }',
      "    self.postMessage({ type: 'status', id: m.id, text: 'Translating the name…' });",
      '    const out = await pipe(m.text, { src_lang: m.src, tgt_lang: m.tgt, max_new_tokens: 48 });',
      '    const r = Array.isArray(out) ? out[0] : out;',
      "    const t = (r && (r.translation_text || r.generated_text)) || (typeof r === 'string' ? r : '');",
      "    self.postMessage({ type: 'done', id: m.id, text: String(t) });",
      "  } catch (e) { self.postMessage({ type: 'error', id: m.id, text: String(e && e.message || e) }); }",
      '};',
    ].join('\n');
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    tsWorker = new Worker(url, { type: 'module' });
    tsWorker.onmessage = (ev) => {
      const m = ev.data || {};
      const p = tsPending.get(m.id);
      if (!p) return;
      if (m.type === 'status') { if (typeof p.onStatus === 'function') p.onStatus(m.text); return; }
      tsPending.delete(m.id);
      clearTimeout(p.timer);
      if (m.type === 'done') p.resolve(m.text);
      else p.reject(new Error(m.text || 'The in-browser model failed.'));
    };
    tsWorker.onerror = (ev) => {
      const msg = (ev && ev.message) || 'The in-browser model stopped.';
      for (const [id, p] of tsPending) { clearTimeout(p.timer); p.reject(new Error('The in-browser model stopped: ' + msg)); tsPending.delete(id); }
      try { tsWorker.terminate(); } catch (e) { /* ignore */ }
      tsWorker = null;
    };
    return tsWorker;
  }
  function tsRunWorker(model, text, src, tgt, onStatus) {
    const w = tsWorkerStart();
    if (!w) return null;
    const id = ++tsSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { tsPending.delete(id); reject(new Error('The in-browser model took too long. Try again, or use another engine.')); }, 900000);
      tsPending.set(id, { resolve: resolve, reject: reject, onStatus: onStatus, timer: timer });
      w.postMessage({ type: 'run', id: id, model: model, text: text, src: src, tgt: tgt });
    });
  }

  async function translate(text, opts) {
    opts = opts || {};
    const cfg = normalizeConfig(opts.config || getConfig());
    const engine = cfg.engine;
    if (engine === 'browser') throw new Error('The built-in browser translator is used by FileCraft itself. Pick another engine in Language AI… if you want this call.');
    const src = String(text == null ? '' : text).trim();
    if (!src) return '';
    if (!canTranslate(cfg)) throw new Error(setupMessage(cfg));
    const lang = opts.lang || '';
    const status = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const e = cfg[engine];
    const sys = SYSTEM_PROMPT;
    const user = 'Translate this ' + (LANG_LABEL[lang] || '') + ' file name or short text to English: ' + src;
    let raw = '';
    if (engine === 'ollama' || engine === 'lmstudio' || engine === 'llamacpp') {
      const label = LOCAL_NAME[engine];
      const url = e.url + '/v1/chat/completions';
      const j = await requestJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: chatBody(e.model, sys, user) }, 60000, label);
      raw = openaiText(j);
    } else if (engine === 'gemini') {
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(e.model) + ':generateContent';
      const j = await requestJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': e.key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 100 },
        }),
      }, 60000, 'Google Gemini');
      const cand = Array.isArray(j.candidates) && j.candidates[0];
      raw = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((p) => (p && p.text) || '').join('') : '';
      if (!raw && j.promptFeedback && j.promptFeedback.blockReason) throw new Error('Google Gemini blocked the request (' + j.promptFeedback.blockReason + '). Use English letters or another engine.');
    } else if (engine === 'cloudflare') {
      const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(e.account) + '/ai/v1/chat/completions';
      const j = await requestJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + e.token },
        body: chatBody(e.model, sys, user),
      }, 60000, 'Cloudflare Workers AI');
      raw = openaiText(j);
      if (!raw && isObj(j.result)) raw = (typeof j.result.response === 'string' && j.result.response) || openaiText(j.result) || '';
    } else if (engine === 'huggingface') {
      const url = 'https://router.huggingface.co/v1/chat/completions';
      const j = await requestJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + e.token },
        body: chatBody(e.model, sys, user),
      }, 60000, 'Hugging Face');
      raw = openaiText(j);
    } else if (engine === 'transformers') {
      const model = resolveModel(lang, e.model);
      const codes = modelCodes(lang, model);
      status('Getting the ' + model + ' model…');
      const w = tsRunWorker(model, src, codes.src, codes.tgt, status);
      if (w) {
        raw = await w;
      } else {
        const pipe = await tsPipe(model, status);
        status('Translating the name…');
        const out = await withTimeout(Promise.resolve().then(() => pipe(src, { src_lang: codes.src, tgt_lang: codes.tgt })), 120000, 'The in-browser model took too long. Try again, or use another engine.');
        raw = tsText(out);
      }
    }
    const out = cleanReply(raw);
    if (!out) throw new Error((LOCAL_NAME[engine] || API_NAME[engine] || 'Transformers.js') + ' gave no English text. Try again, or use English letters.');
    return out;
  }

  /* ---------- find local LLMs that are present ---------- */
  async function detectLocal(opts) {
    opts = opts || {};
    const cfg = normalizeConfig(opts.config || getConfig());
    const timeoutMs = opts.timeoutMs || 1500;
    const results = await Promise.all(LOCAL_IDS.map(async (id) => {
      const base = normalizeUrl(cfg[id].url) || DEFAULTS[id].url;
      /* The typed or saved address (any port) is checked first, then the default address. */
      const bases = [base];
      if (normalizeUrl(DEFAULTS[id].url) !== base) bases.push(DEFAULTS[id].url);
      let lastErr = null;
      for (const b of bases) {
        try {
          let j;
          let models = [];
          if (id === 'ollama') {
            j = await requestJson(b + '/api/tags', {}, timeoutMs, LOCAL_NAME[id]);
            models = (Array.isArray(j.models) ? j.models : []).map((m) => m && (m.name || m.model)).filter(Boolean);
          } else {
            j = await requestJson(b + '/v1/models', {}, timeoutMs, LOCAL_NAME[id]);
            const list = Array.isArray(j.data) ? j.data : (Array.isArray(j.models) ? j.models : []);
            models = list.map((m) => (typeof m === 'string' ? m : m && (m.id || m.name || m.model))).filter(Boolean);
          }
          return { id: id, url: b, ok: true, models: models };
        } catch (e) { lastErr = e; }
      }
      return { id: id, url: base, ok: false, models: [], error: lastErr && lastErr.message ? lastErr.message : String(lastErr || '') };
    }));
    return LOCAL_IDS.map((id) => results.find((r) => r.id === id));
  }

  /* ---------- Language AI dialog (browser only) ---------- */
  let ui = null;
  let toastTimer = 0;
  function uiToast(msg) {
    const t = typeof document !== 'undefined' ? document.getElementById('fc-toast') : null;
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  /* Link that opens the key or download page in a new tab. */
  function linkOut(href, label) {
    return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="Opens in a new tab">' + esc(label || href) + '</a>';
  }
  const LOCAL_HOME = {
    ollama: ['https://ollama.com/download', 'Download Ollama'],
    lmstudio: ['https://lmstudio.ai/download', 'Download LM Studio'],
    llamacpp: ['https://github.com/ggml-org/llama.cpp/releases', 'Download llama.cpp server'],
  };
  const KEY_LINKS = {
    gemini: ['https://aistudio.google.com/apikey', 'Get a Gemini API key at aistudio.google.com/apikey'],
    cloudflare: ['https://dash.cloudflare.com/?to=/:account/settings/profile/api-tokens', 'Create a Cloudflare API token'],
    huggingface: ['https://huggingface.co/settings/tokens/new', 'Create a Hugging Face token'],
  };
  function initUi() {
    if (ui || typeof document === 'undefined') return ui;
    const modal = document.getElementById('fc-aimodal');
    if (!modal) return null;
    ui = { modal: modal, draft: getConfig(), found: null, msg: '', msgKind: '', busy: false, open: false, detecting: false, testing: false };
    const btn = document.getElementById('fc-ai-btn');
    if (btn) btn.addEventListener('click', () => openDialog());
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeDialog(); });
    modal.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-ai]');
      if (!b) return;
      const act = b.dataset.ai;
      if (act === 'close') { closeDialog(); return; }
      if (act === 'save') { saveFromUi(); return; }
      if (act === 'detect') { runDetect(); return; }
      if (act === 'test') { runTest(); return; }
    });
    modal.addEventListener('change', (e) => {
      const t = e.target;
      if (t && t.name === 'fc-ai-engine' && t.checked) {
        readDraft(); ui.draft.engine = t.value; ui.msg = ''; ui.msgKind = '';
        const f = LOCAL_IDS.includes(t.value) ? foundFor(t.value) : null;
        if (f && f.ok && f.models.length && !ui.draft[t.value].model) ui.draft[t.value].model = f.models[0];
        renderUi();
      }
    });
    modal.addEventListener('input', (e) => {
      const t = e.target;
      if (t && t.id && t.id.indexOf('fc-ai-') === 0) readDraft();
    });
    document.addEventListener('keydown', (e) => {
      if (ui && ui.open && e.key === 'Escape') { e.preventDefault(); closeDialog(); }
    }, true);
    return ui;
  }
  function inputVal(id) { const el = document.getElementById(id); return el ? el.value : null; }
  function readDraft() {
    const u = ui ? ui.draft : null;
    if (!u) return null;
    const r = document.querySelector('input[name="fc-ai-engine"]:checked');
    if (r) u.engine = r.value;
    for (const id of LOCAL_IDS) {
      const url = inputVal('fc-ai-' + id + '-url'); if (url !== null) u[id].url = url;
      const model = inputVal('fc-ai-' + id + '-model'); if (model !== null) u[id].model = model;
    }
    for (const f of ['key', 'token', 'account', 'model']) {
      for (const id of ['gemini', 'cloudflare', 'huggingface', 'transformers']) {
        if (f === 'key' && id !== 'gemini') continue;
        if (f === 'account' && id !== 'cloudflare') continue;
        if (f === 'token' && id !== 'cloudflare' && id !== 'huggingface') continue;
        if (f === 'model' && id === 'cloudflare') continue;
        const v = inputVal('fc-ai-' + id + '-' + f);
        if (v !== null) u[id][f] = v;
      }
    }
    const cfModel = inputVal('fc-ai-cloudflare-model'); if (cfModel !== null) u.cloudflare.model = cfModel;
    return u;
  }
  function foundFor(id) {
    return ui && Array.isArray(ui.found) ? ui.found.find((r) => r.id === id) : null;
  }
  function localStatusHTML(id) {
    const f = foundFor(id);
    if (ui.detecting) return '<p class="fc-ai-status">Looking at ' + esc(normalizeUrl(ui.draft[id].url) || DEFAULTS[id].url) + '…</p>';
    if (!f) return '';
    if (!f.ok) return '<p class="fc-ai-status">Not found at ' + esc(f.url) + '. Start ' + esc(LOCAL_NAME[id]) + ', or type another address below.</p>';
    const models = f.models.length ? f.models : [];
    return '<p class="fc-ai-status ok">Found at ' + esc(f.url) + (models.length ? ': ' + esc(models.slice(0, 6).join(', ')) + (models.length > 6 ? ' …' : '') : ' (no model loaded)') + '</p>';
  }
  function fieldsHTML(id) {
    const u = ui.draft;
    const inp = (fid, label, val, type, ph) => '<label>' + esc(label) + '<input id="' + fid + '" type="' + (type || 'text') + '" autocomplete="off" spellcheck="false" value="' + esc(val) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></label>';
    if (LOCAL_IDS.includes(id)) {
      const f = foundFor(id);
      const listId = 'fc-ai-' + id + '-models';
      const dl = f && f.ok && f.models.length ? '<datalist id="' + listId + '">' + f.models.map((m) => '<option value="' + esc(m) + '"></option>').join('') + '</datalist>' : '';
      const defPort = String(DEFAULTS[id].url).replace(/^.*:(\d+)$/, '$1');
      return '<div class="fc-ai-fields">' +
        inp('fc-ai-' + id + '-url', 'Address (host:port)', u[id].url, 'text', 'http://127.0.0.1:' + defPort) +
        inp('fc-ai-' + id + '-model', 'Model', u[id].model, 'text', f && f.ok && f.models[0] ? f.models[0] : (id === 'ollama' ? 'llama3.2:3b' : 'the model loaded in ' + LOCAL_NAME[id])) +
        dl +
        '<p class="fc-ai-hint">Any port works: type <b>' + defPort + '</b> or <b>http://127.0.0.1:' + defPort + '</b>' + (id === 'llamacpp' ? '; for a server started with <code>llama-server --port 9931</code> type <b>9931</b>' : '') + '. ' + esc(LOCAL_NAME[id]) + ' runs on this computer (' + linkOut(LOCAL_HOME[id][0], LOCAL_HOME[id][1]) + '). Nothing in the request leaves the computer.</p>' +
      '</div>';
    }
    if (id === 'gemini') {
      return '<div class="fc-ai-fields">' +
        inp('fc-ai-gemini-key', 'API key (Google AI Studio)', u.gemini.key, 'password', 'Paste your key') +
        inp('fc-ai-gemini-model', 'Model', u.gemini.model) +
        '<p class="fc-ai-hint">Get a key: ' + linkOut(KEY_LINKS.gemini[0], KEY_LINKS.gemini[1]) + ' → Create API key → copy it here. Free tier: yes, with a Google AI Studio key and no billing account. Google may use free-tier prompts to improve its products.</p>' +
      '</div>';
    }
    if (id === 'cloudflare') {
      return '<div class="fc-ai-fields">' +
        inp('fc-ai-cloudflare-account', 'Account ID', u.cloudflare.account) +
        inp('fc-ai-cloudflare-token', 'API token (Workers AI permission)', u.cloudflare.token, 'password', 'Paste your token') +
        inp('fc-ai-cloudflare-model', 'Model', u.cloudflare.model) +
        '<p class="fc-ai-hint">Get a token: ' + linkOut(KEY_LINKS.cloudflare[0], KEY_LINKS.cloudflare[1]) + ' with Workers AI - Read and Edit. Your Account ID is on the Workers AI page (' + linkOut('https://developers.cloudflare.com/workers-ai/get-started/rest-api/', 'step-by-step guide') + '). Free allowance: 10,000 Neurons a day on the Workers Free plan. Cloudflare does not allow browser pages to call its API (no CORS), so FileCraft cannot use this engine directly from the page. Use Google Gemini, a local LLM or Transformers.js instead.</p>' +
      '</div>';
    }
    if (id === 'huggingface') {
      return '<div class="fc-ai-fields">' +
        inp('fc-ai-huggingface-token', 'Access token', u.huggingface.token, 'password', 'Paste your token (hf_…)') +
        inp('fc-ai-huggingface-model', 'Model', u.huggingface.model) +
        '<p class="fc-ai-hint">Get a token: ' + linkOut(KEY_LINKS.huggingface[0], KEY_LINKS.huggingface[1]) + ' (role Read is enough for downloads; Inference Providers need a token with "Make calls to Inference Providers"). Hugging Face Inference Providers need PRO or bought credits now; free accounts have no monthly inference credit. For a free engine, use Transformers.js in this browser or a local LLM. Model files on Hugging Face are still free to download.</p>' +
      '</div>';
    }
    if (id === 'transformers') {
      return '<div class="fc-ai-fields">' +
        inp('fc-ai-transformers-model', 'Model', u.transformers.model) +
        '<p class="fc-ai-hint">Free. <b>auto</b> picks a small model for Japanese, Chinese, Korean, Russian, Ukrainian, Arabic, Hindi and Thai (about 80–300 MB), and m2m100_418M (about 470 MB) for the other languages. Type a model name to force one. The model downloads once from Hugging Face and stays in this browser cache. It runs here with Transformers.js and ONNX Runtime Web. The first run needs an internet connection; after that it works offline.</p>' +
      '</div>';
    }
    return '';
  }
  function renderUi() {
    if (!ui) return;
    const u = ui.draft;
    const row = (id) => {
      const e = ENGINES.find((x) => x.id === id);
      const desc = {
        browser: 'Chrome or Edge, on this device. No key and no download in FileCraft. If the built-in model does not start, FileCraft uses a free web translator and sends only the name text.',
        ollama: 'local LLM at ' + u.ollama.url,
        lmstudio: 'local LLM at ' + u.lmstudio.url,
        llamacpp: 'local LLM at ' + u.llamacpp.url,
        gemini: 'free tier with an API key',
        cloudflare: 'free daily allowance; Cloudflare blocks browser calls (no CORS)',
        huggingface: 'token; PRO or credits needed now',
        transformers: 'model downloads once and runs in this browser (auto = a small model)',
      }[id];
      return '<label class="fc-ai-opt"><input type="radio" name="fc-ai-engine" value="' + id + '"' + (u.engine === id ? ' checked' : '') + '> <b>' + esc(e.label) + '</b> <span class="fc-dim">— ' + esc(desc) + '</span></label>' +
        (LOCAL_IDS.includes(id) ? localStatusHTML(id) : '') +
        (LOCAL_IDS.includes(id) || u.engine === id ? fieldsHTML(id) : '');
    };
    let html = '<h4>On this device</h4>' + row('browser');
    html += '<h4>Local LLM — llama.cpp, Ollama, LM Studio</h4>' +
      '<p class="fc-ai-hint">FileCraft looks for these on this computer when this window opens. <button class="btn sm" type="button" data-ai="detect">Find local LLMs</button></p>' +
      row('ollama') + row('lmstudio') + row('llamacpp');
    html += '<h4>Free APIs — key stays in this browser</h4>' + row('gemini') + row('cloudflare') + row('huggingface');
    html += '<h4>Model in this browser</h4>' + row('transformers');
    html += '<p class="fc-ai-hint fc-ai-foot">Keys stay in this browser only. Files are not uploaded: only the text you translate goes to the engine you pick. The browser translator uses a free web translator (Google Translate, then MyMemory) when the browser model does not start. OCR in the File library uses Tesseract.js on the local server.</p>';
    const body = document.getElementById('fc-ai-body');
    if (body) body.innerHTML = html;
    const msg = document.getElementById('fc-ai-msg');
    if (msg) { msg.textContent = ui.msg || ''; msg.className = 'fc-ai-msg' + (ui.msgKind ? ' ' + ui.msgKind : ''); }
    const save = document.querySelector('#fc-aimodal [data-ai="save"]');
    if (save) save.disabled = !!ui.busy;
  }
  function setMsg(text, kind) {
    if (!ui) return;
    ui.msg = text || '';
    ui.msgKind = kind || '';
    const msg = typeof document !== 'undefined' ? document.getElementById('fc-ai-msg') : null;
    if (msg) { msg.textContent = ui.msg; msg.className = 'fc-ai-msg' + (ui.msgKind ? ' ' + ui.msgKind : ''); }
  }
  function openDialog() {
    initUi();
    if (!ui) return;
    ui.draft = getConfig();
    ui.found = null;
    ui.msg = '';
    ui.msgKind = '';
    ui.busy = false;
    ui.testing = false;
    ui.open = true;
    ui.modal.hidden = false;
    renderUi();
    runDetect(true);
  }
  function closeDialog() {
    if (!ui) return;
    ui.open = false;
    ui.modal.hidden = true;
  }
  async function runDetect(auto) {
    if (!ui || ui.detecting) return;
    readDraft();
    ui.detecting = true;
    if (auto) setMsg('Looking for local LLMs on this computer…', '');
    else { setMsg('Looking for local LLMs on this computer…', ''); renderUi(); }
    const res = await detectLocal({ config: ui.draft, timeoutMs: 1500 });
    if (!ui || !ui.open) { ui.detecting = false; return; }
    ui.detecting = false;
    ui.found = res;
    /* Show the address where an engine answered (for example a custom port found at the default address). */
    for (const r of res) {
      if (r && r.ok && LOCAL_IDS.includes(r.id) && normalizeUrl(ui.draft[r.id].url) !== normalizeUrl(r.url)) ui.draft[r.id].url = r.url;
    }
    const pick = res.find((r) => r.ok && r.models.length);
    const anyOk = res.find((r) => r.ok);
    const own = LOCAL_IDS.includes(ui.draft.engine) ? foundFor(ui.draft.engine) : null;
    if (own && own.ok && own.models.length && !ui.draft[ui.draft.engine].model) ui.draft[ui.draft.engine].model = own.models[0];
    const named = own && own.ok && own.models.length ? own : pick;
    if (named) setMsg(LOCAL_NAME[named.id] + ' was found (' + named.models.slice(0, 3).join(', ') + '). Pick it to use a local LLM.', 'ok');
    else if (anyOk) setMsg(LOCAL_NAME[anyOk.id] + ' is running, but it has no model loaded.', '');
    else setMsg('No local LLM was found. Start Ollama, LM Studio or llama.cpp server, or pick another engine.', '');
    renderUi();
  }
  async function runTest() {
    if (!ui || ui.testing) return;
    readDraft();
    const draft = normalizeConfig(ui.draft);
    if (draft.engine === 'browser') { setMsg('Pick an engine first (not the browser translator), then press Test.', ''); return; }
    if (!canTranslate(draft)) { setMsg(setupMessage(draft), 'err'); return; }
    ui.testing = true;
    setMsg('Testing ' + engineLabel(draft) + '…', '');
    try {
      const out = await translate('請求書', { lang: 'ja', config: draft, onStatus: (t) => { if (ui && ui.testing) setMsg(t, ''); } });
      if (ui && ui.open) setMsg('Test: 請求書 → ' + out, 'ok');
    } catch (e) {
      if (ui && ui.open) setMsg(e && e.message ? e.message : String(e), 'err');
    } finally {
      ui.testing = false;
      if (ui && ui.open) renderUi();
    }
  }
  function saveFromUi() {
    if (!ui || ui.busy) return;
    readDraft();
    const draft = normalizeConfig(ui.draft);
    if (draft.engine !== 'browser' && !canTranslate(draft)) {
      setMsg(setupMessage(draft), 'err');
      return;
    }
    saveConfig(draft);
    closeDialog();
    uiToast(draft.engine === 'browser' ? 'Language AI saved: English words use the browser built-in translator, or the free web translator when the browser model does not start.' : 'Language AI saved: English words use ' + engineLabel(draft) + '.');
  }

  /* ---------- test hooks ---------- */
  function _setFetch(fn) { fetchImpl = fn || null; }
  function _resetMemory() {
    for (const k of Object.keys(mem)) delete mem[k];
    fetchImpl = null;
    tsLib = null;
    tsPipes.clear();
    if (tsWorker) { try { tsWorker.terminate(); } catch (e) { /* ignore */ } tsWorker = null; }
    for (const p of tsPending.values()) clearTimeout(p.timer);
    tsPending.clear();
  }

  const api = {
    STORE_KEY, DEFAULTS, ENGINES, LOCAL_IDS, TRANSFORMERS_CDN,
    getConfig, saveConfig, resetConfig, normalizeConfig, normalizeUrl,
    currentEngine, canTranslate, engineLabel, setupMessage,
    translate, detectLocal, cleanReply, modelCodes, resolveModel,
    openDialog, closeDialog, _setFetch, _resetMemory,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftAI = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { initUi(); });
    else initUi();
  }
})(typeof window !== 'undefined' ? window : globalThis);
