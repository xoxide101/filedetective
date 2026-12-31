'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../js/ai.js');

function reply(obj, status) {
  return Promise.resolve({ ok: (status || 200) < 400, status: status || 200, text: () => Promise.resolve(typeof obj === 'string' ? obj : JSON.stringify(obj)) });
}
function openai(content) { return { choices: [{ message: { role: 'assistant', content: content } }] }; }
function setup(cfg, handler) {
  AI._resetMemory();
  const calls = [];
  AI._setFetch(async (url, opts) => {
    calls.push({ url: url, opts: opts || {}, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return handler(url, opts || {}, calls.length - 1);
  });
  if (cfg) AI.saveConfig(cfg);
  return calls;
}

test('defaults: browser translator, no engine set up', () => {
  AI._resetMemory();
  const c = AI.getConfig();
  assert.equal(c.engine, 'browser');
  assert.equal(c.ollama.url, 'http://127.0.0.1:11434');
  assert.equal(AI.canTranslate(), false);
  assert.equal(AI.engineLabel(), 'the browser built-in translator');
  assert.equal(AI.currentEngine(), 'browser');
});

test('config normalize, save and load', () => {
  AI._resetMemory();
  const c = AI.normalizeConfig({ engine: 'ollama', ollama: { url: 'localhost:11434/', model: ' qwen2.5:3b ' }, gemini: { key: ' k1 ' }, bogus: 1, nope: { x: 1 } });
  assert.equal(c.engine, 'ollama');
  assert.equal(c.ollama.url, 'http://localhost:11434');
  assert.equal(c.ollama.model, 'qwen2.5:3b');
  assert.equal(c.gemini.key, 'k1');
  assert.equal(c.nope, undefined);
  assert.equal(AI.normalizeConfig({ engine: 'unknown' }).engine, 'browser');
  AI.saveConfig(c);
  assert.equal(AI.getConfig().ollama.model, 'qwen2.5:3b');
  assert.equal(AI.canTranslate(), true);
  assert.equal(AI.engineLabel(), 'Ollama (qwen2.5:3b) at http://localhost:11434');
  assert.match(AI.engineLabel({ engine: 'lmstudio', lmstudio: { model: 'm' } }), /LM Studio \(m\) at http:\/\/127\.0\.0\.1:1234/);
  assert.match(AI.engineLabel({ engine: 'llamacpp', llamacpp: { model: 'm' } }), /llama\.cpp server \(m\)/);
  assert.match(AI.engineLabel({ engine: 'gemini' }), /Google Gemini \(gemini-3\.5-flash-lite\)/);
  assert.match(AI.engineLabel({ engine: 'cloudflare' }), /Cloudflare Workers AI/);
  assert.match(AI.engineLabel({ engine: 'huggingface' }), /Hugging Face Inference/);
  assert.match(AI.engineLabel({ engine: 'transformers' }), /Transformers\.js \(auto\) in this browser/);
  assert.match(AI.engineLabel({ engine: 'transformers', transformers: { model: 'Xenova/opus-mt-ja-en' } }), /Transformers\.js \(Xenova\/opus-mt-ja-en\) in this browser/);
  AI.resetConfig();
  assert.equal(AI.getConfig().engine, 'browser');
});

test('canTranslate needs the required fields for each engine', () => {
  assert.equal(AI.canTranslate({ engine: 'ollama', ollama: { url: 'http://127.0.0.1:11434', model: '' } }), false);
  assert.equal(AI.canTranslate({ engine: 'ollama', ollama: { url: 'http://127.0.0.1:11434', model: 'x' } }), true);
  assert.equal(AI.canTranslate({ engine: 'gemini', gemini: { key: '', model: 'm' } }), false);
  assert.equal(AI.canTranslate({ engine: 'gemini', gemini: { key: 'k', model: 'm' } }), true);
  assert.equal(AI.canTranslate({ engine: 'cloudflare', cloudflare: { account: 'a', token: '', model: 'm' } }), false);
  assert.equal(AI.canTranslate({ engine: 'cloudflare', cloudflare: { account: 'a', token: 't', model: 'm' } }), true);
  assert.equal(AI.canTranslate({ engine: 'huggingface', huggingface: { token: '', model: 'm' } }), false);
  assert.equal(AI.canTranslate({ engine: 'huggingface', huggingface: { token: 't', model: 'm' } }), true);
  assert.equal(AI.canTranslate({ engine: 'transformers' }), true);
  assert.equal(AI.canTranslate({ engine: 'browser' }), false);
  assert.match(AI.setupMessage({ engine: 'gemini' }), /API key.*Language AI/);
  assert.match(AI.setupMessage({ engine: 'ollama' }), /Ollama needs its address and model/);
});

test('cleanReply keeps one English line and drops quotes, fences and labels', () => {
  assert.equal(AI.cleanReply('  Invoice.  '), 'Invoice');
  assert.equal(AI.cleanReply('"Annual Report"'), 'Annual Report');
  assert.equal(AI.cleanReply('```\nPhoto\n```'), 'Photo');
  assert.equal(AI.cleanReply('Translation: Tax form 2024.\nNote: from Japanese'), 'Tax form 2024');
  assert.equal(AI.cleanReply('«Summary»'), 'Summary');
  assert.equal(AI.cleanReply(''), '');
});

test('local LLM (Ollama) OpenAI-compatible chat request and reply', async () => {
  const calls = setup({ engine: 'ollama', ollama: { model: 'qwen2.5:3b' } }, () => reply(openai('"Invoice 2024".')));
  const out = await AI.translate('請求書 2024', { lang: 'ja' });
  assert.equal(out, 'Invoice 2024');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(calls[0].opts.method, 'POST');
  assert.match(calls[0].opts.headers['Content-Type'], /application\/json/);
  assert.equal(calls[0].body.model, 'qwen2.5:3b');
  assert.equal(calls[0].body.temperature, 0);
  assert.equal(calls[0].body.stream, false);
  assert.equal(calls[0].body.messages[0].role, 'system');
  assert.match(calls[0].body.messages[0].content, /English translation only/);
  assert.equal(calls[0].body.messages[1].role, 'user');
  assert.match(calls[0].body.messages[1].content, /Japanese/);
  assert.match(calls[0].body.messages[1].content, /請求書 2024/);
});

test('LM Studio and llama.cpp use their own addresses', async () => {
  let calls = setup({ engine: 'lmstudio', lmstudio: { model: 'gemma-3-4b' } }, () => reply(openai('Report')));
  assert.equal(await AI.translate('报告', { lang: 'zh' }), 'Report');
  assert.equal(calls[0].url, 'http://127.0.0.1:1234/v1/chat/completions');
  assert.equal(calls[0].body.model, 'gemma-3-4b');
  calls = setup({ engine: 'llamacpp', llamacpp: { url: 'http://192.168.1.5:8080/', model: 'local-gguf' } }, () => reply(openai('Photo')));
  assert.equal(await AI.translate('写真', { lang: 'ja' }), 'Photo');
  assert.equal(calls[0].url, 'http://192.168.1.5:8080/v1/chat/completions');
  assert.equal(calls[0].body.model, 'local-gguf');
});

test('Google Gemini generateContent request, header and reply', async () => {
  const calls = setup({ engine: 'gemini', gemini: { key: 'gem-key', model: 'gemini-3.5-flash-lite' } }, () => reply({ candidates: [{ content: { parts: [{ text: 'Invoice' }] } }] }));
  assert.equal(await AI.translate('請求書', { lang: 'ja' }), 'Invoice');
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(calls[0].opts.headers['x-goog-api-key'], 'gem-key');
  assert.equal(calls[0].opts.headers.Authorization, undefined);
  assert.match(calls[0].body.systemInstruction.parts[0].text, /English translation only/);
  assert.match(calls[0].body.contents[0].parts[0].text, /請求書/);
  assert.equal(calls[0].body.generationConfig.temperature, 0);
});

test('Cloudflare Workers AI OpenAI-compatible request and both reply shapes', async () => {
  const cfg = { engine: 'cloudflare', cloudflare: { account: 'acc123', token: 'cf-token' } };
  let calls = setup(cfg, () => reply(openai('Summary')));
  assert.equal(await AI.translate('说明', { lang: 'zh' }), 'Summary');
  assert.equal(calls[0].url, 'https://api.cloudflare.com/client/v4/accounts/acc123/ai/v1/chat/completions');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer cf-token');
  assert.equal(calls[0].body.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  calls = setup(cfg, () => reply({ success: true, result: { response: 'Report' } }));
  assert.equal(await AI.translate('报告', { lang: 'zh' }), 'Report');
  calls = setup(cfg, () => reply({ success: false, errors: [{ message: 'Insufficient Neurons' }] }, 403));
  await assert.rejects(() => AI.translate('报告', { lang: 'zh' }), /key was not accepted by Cloudflare Workers AI \(HTTP 403\).*Insufficient Neurons/);
});

test('Hugging Face router request and error messages', async () => {
  const cfg = { engine: 'huggingface', huggingface: { token: 'hf_x', model: 'Qwen/Qwen2.5-7B-Instruct' } };
  const calls = setup(cfg, () => reply(openai('Photo')));
  assert.equal(await AI.translate('写真', { lang: 'ja' }), 'Photo');
  assert.equal(calls[0].url, 'https://router.huggingface.co/v1/chat/completions');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer hf_x');
  assert.equal(calls[0].body.model, 'Qwen/Qwen2.5-7B-Instruct');
  setup(cfg, () => reply({ error: { message: 'Purchase pre-paid credits to continue using Inference Providers' } }, 402));
  await assert.rejects(() => AI.translate('写真', { lang: 'ja' }), /needs credits or PRO.*HTTP 402.*Transformers\.js/);
});

test('error messages: bad key, missing model, busy, network', async () => {
  const gem = { engine: 'gemini', gemini: { key: 'bad', model: 'gemini-3.5-flash-lite' } };
  setup(gem, () => reply({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }, 400));
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Google Gemini did not accept the API key \(HTTP 400\)\. Get a key at https:\/\/aistudio\.google\.com\/apikey/);
  setup(gem, () => reply({}, 429));
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /busy or the free allowance is used up \(HTTP 429\)/);
  setup({ engine: 'ollama', ollama: { model: 'm' } }, () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Could not reach Ollama\..*OLLAMA_ORIGINS=\*/);
  setup({ engine: 'cloudflare', cloudflare: { account: 'a', token: 't' } }, () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Could not reach Cloudflare Workers AI\..*does not allow browser pages to call its API \(no CORS\)/);
  setup(gem, () => { throw new Error('aborted'); });
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Google Gemini did not answer in time/);
});

test('translate needs a set-up engine and trims empty text', async () => {
  AI._resetMemory();
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /built-in browser translator/);
  AI.saveConfig({ engine: 'gemini', gemini: { key: '', model: 'm' } });
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Google Gemini needs an API key/);
  assert.equal(await AI.translate('   ', { lang: 'ja' }), '');
});

test('detectLocal finds Ollama, LM Studio and llama.cpp when present', async () => {
  AI._resetMemory();
  AI._setFetch(async (url) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return reply({ models: [{ name: 'llama3.2:3b' }, { name: 'qwen2.5:7b' }] });
    if (url === 'http://127.0.0.1:1234/v1/models') return reply({ data: [{ id: 'gemma-3-4b' }] });
    throw new TypeError('Failed to fetch');
  });
  const res = await AI.detectLocal();
  assert.deepEqual(res.map((r) => r.id), ['ollama', 'lmstudio', 'llamacpp']);
  const ollama = res.find((r) => r.id === 'ollama');
  assert.equal(ollama.ok, true);
  assert.deepEqual(ollama.models, ['llama3.2:3b', 'qwen2.5:7b']);
  const lm = res.find((r) => r.id === 'lmstudio');
  assert.equal(lm.ok, true);
  assert.deepEqual(lm.models, ['gemma-3-4b']);
  const lc = res.find((r) => r.id === 'llamacpp');
  assert.equal(lc.ok, false);
  assert.match(lc.error, /Could not reach llama\.cpp server/);
});

test('custom ports for local LLMs: bare port, typed address, fallback to the default address', async () => {
  AI._resetMemory();
  assert.equal(AI.normalizeUrl('9931'), 'http://127.0.0.1:9931');
  assert.equal(AI.normalizeUrl(':9931'), 'http://127.0.0.1:9931');
  assert.equal(AI.normalizeUrl('http://127.0.0.1:9931/'), 'http://127.0.0.1:9931');
  assert.equal(AI.normalizeUrl('192.168.1.5:9931'), 'http://192.168.1.5:9931');
  assert.equal(AI.normalizeConfig({ engine: 'llamacpp', llamacpp: { url: '9931', model: 'qwen' } }).llamacpp.url, 'http://127.0.0.1:9931');
  const seen = [];
  AI._setFetch(async (url) => {
    seen.push(url);
    if (url === 'http://127.0.0.1:9931/v1/models') return reply({ data: [{ id: 'local-gguf' }] });
    if (url === 'http://127.0.0.1:11434/api/tags') return reply({ models: [{ name: 'llama3.2:3b' }] });
    throw new TypeError('Failed to fetch');
  });
  const cfg = AI.normalizeConfig({ engine: 'llamacpp', ollama: { url: '19999', model: 'x' }, llamacpp: { url: '9931', model: 'local-gguf' } });
  const res = await AI.detectLocal({ config: cfg });
  const lc = res.find((r) => r.id === 'llamacpp');
  assert.equal(lc.ok, true);
  assert.equal(lc.url, 'http://127.0.0.1:9931');
  assert.deepEqual(lc.models, ['local-gguf']);
  const ol = res.find((r) => r.id === 'ollama');
  assert.equal(ol.ok, true);
  assert.equal(ol.url, 'http://127.0.0.1:11434');
  assert.ok(seen.includes('http://127.0.0.1:19999/api/tags'));
  AI._resetMemory();
  let call = null;
  AI._setFetch(async (url, opts) => { call = { url: url, body: JSON.parse(opts.body) }; return reply(openai('Invoice')); });
  const out = await AI.translate('請求書', { lang: 'ja', config: cfg });
  assert.equal(out, 'Invoice');
  assert.equal(call.url, 'http://127.0.0.1:9931/v1/chat/completions');
  assert.equal(call.body.model, 'local-gguf');
});

test('Transformers.js language codes and model choice for m2m100, NLLB and auto', () => {
  assert.deepEqual(AI.modelCodes('ja', 'Xenova/m2m100_418M'), { src: 'ja', tgt: 'en' });
  assert.deepEqual(AI.modelCodes('zh', 'Xenova/nllb-200-distilled-600M'), { src: 'zho_Hans', tgt: 'eng_Latn' });
  assert.deepEqual(AI.modelCodes('ko', 'Xenova/nllb-200-distilled-600M'), { src: 'kor_Hang', tgt: 'eng_Latn' });
  assert.equal(AI.resolveModel('ja', 'auto'), 'Xenova/opus-mt-ja-en');
  assert.equal(AI.resolveModel('zh', ''), 'Xenova/opus-mt-zh-en');
  assert.equal(AI.resolveModel('el', 'auto'), 'Xenova/m2m100_418M');
  assert.equal(AI.resolveModel('ja', 'Xenova/m2m100_418M'), 'Xenova/m2m100_418M');
});

test('Transformers.js engine reports a clear error when the CDN module cannot load (Node)', async () => {
  setup({ engine: 'transformers', transformers: { model: 'Xenova/opus-mt-ja-en' } }, () => reply({}));
  await assert.rejects(() => AI.translate('請求書', { lang: 'ja' }), /Could not load Transformers\.js from cdn\.jsdelivr\.net/);
});

test('Names uses FileCraftAI when another engine is selected', async () => {
  AI._resetMemory();
  globalThis.FileCraftAI = AI;
  const calls = [];
  AI._setFetch(async (url, opts) => {
    calls.push({ url: url, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return reply(openai('Invoice 2024'));
  });
  AI.saveConfig({ engine: 'ollama', ollama: { model: 'qwen2.5:3b' } });
  const Names = require('../js/names.js');
  assert.equal(Names.canTranslate(), true);
  assert.equal(Names.engineLabel(), 'Ollama (qwen2.5:3b) at http://127.0.0.1:11434');
  const out = await Names.englishName('請求書 2024.pdf');
  assert.equal(out, 'Invoice 2024 (FCCor).pdf');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(calls[0].body.model, 'qwen2.5:3b');
  assert.match(calls[0].body.messages[1].content, /請求書 2024/);
  assert.equal(await Names.cleanName('ok.txt'), 'ok.txt');
  /* with a set-up engine but browser built-in missing, English words stay offered */
  globalThis.FileCraftAI = undefined;
  delete require.cache[require.resolve('../js/names.js')];
  const Names2 = require('../js/names.js');
  assert.equal(Names2.canTranslate(), false);
  assert.equal(Names2.engineLabel(), 'the browser built-in translator');
});
