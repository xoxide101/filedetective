/* FileCraft — BPM (tempo) estimate from decoded audio samples.
   Pure function: mono samples + sample rate in, beats per minute out. No network, no model file.
   Method: sliding amplitude envelope (20 ms window, 200 frames a second), onset strength (positive change of the
   log envelope), autocorrelation of the onset curve for lags up to 4 seconds, then a comb score over the beat
   period and its first four multiples for each tempo 60 to 200 BPM in 0.25 BPM steps, with a mild preference
   for 90-160 BPM. */
(function (root) {
  'use strict';

  const MIN_BPM = 60, MAX_BPM = 200, FPS = 200, WIN_FRAMES = 4;
  const HARMONICS = [1, 0.6, 0.4, 0.3];

  function analyze(samples, sampleRate, opts) {
    const o = opts || {};
    const sr = Number(sampleRate) || 0;
    const arr = samples && samples.length ? samples : null;
    if (!sr || !arr) return { ok: false, error: 'No audio samples to analyze.' };
    const maxSec = Number(o.maxSeconds) > 0 ? Number(o.maxSeconds) : 120;
    const n = Math.min(arr.length, Math.floor(sr * maxSec));
    if (n < sr * 3) return { ok: false, error: 'The audio is too short to measure the BPM (3 seconds minimum).' };
    const hop = Math.max(1, Math.round(sr / FPS));
    const fps = sr / hop;
    const win = Math.max(2, hop * WIN_FRAMES);
    if (n < win + hop * 10) return { ok: false, error: 'The audio is too short to measure the BPM (3 seconds minimum).' };
    /* |x| prefix sums for a sliding window envelope. */
    const pref = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) { const v = arr[i] || 0; pref[i + 1] = pref[i] + (v < 0 ? -v : v); }
    const frames = Math.floor((n - win) / hop) + 1;
    const env = new Float64Array(frames);
    let peak = 0;
    for (let i = 0; i < frames; i++) {
      const base = i * hop;
      env[i] = (pref[base + win] - pref[base]) / win;
      if (env[i] > peak) peak = env[i];
    }
    if (!(peak > 1e-5)) return { ok: false, error: 'The audio is silent.' };
    /* Log envelope: a quiet passage and a loud passage give similar size onsets. */
    const onset = new Float64Array(frames);
    let prev = 0, sum = 0;
    for (let i = 0; i < frames; i++) {
      const lv = Math.log(1 + 50 * env[i] / peak);
      const d = i ? lv - prev : 0;
      prev = lv;
      onset[i] = d > 0 ? d : 0;
      sum += onset[i];
    }
    const mean = sum / frames;
    let sq = 0;
    for (let i = 0; i < frames; i++) { onset[i] -= mean; sq += onset[i] * onset[i]; }
    const norm = sq / frames;
    if (!(norm > 1e-9)) return { ok: false, error: 'The audio has no beat to measure.' };
    /* Autocorrelation at quarter-frame lags: a beat period can fall between two frames (160 BPM = 37.5 frames). */
    const STEP = 4;
    const lagMax = Math.min(frames - 2, Math.max(Math.ceil(fps * 60 / MIN_BPM * 4) + 2, Math.ceil(fps * 4)));
    const lagMaxQ = lagMax * STEP;
    const rho = new Float64Array(lagMaxQ + 1);
    for (let lag = 1; lag <= lagMax; lag++) {
      for (let s = 0; s < STEP; s++) {
        const f = lag + s / STEP;
        const i0 = Math.floor(f), fr = f - i0;
        let acc = 0;
        const cnt = frames - i0 - 1;
        for (let i = 0; i < cnt; i++) acc += onset[i] * (onset[i + i0] * (1 - fr) + onset[i + i0 + 1] * fr);
        rho[lag * STEP + s] = cnt > 0 ? acc / cnt / norm : 0;
      }
    }
    const at = (x) => {
      if (x < 1 || x >= lagMax) return 0;
      const q = Math.round(x * STEP);
      return q >= 0 && q <= lagMaxQ ? rho[q] : 0;
    };
    const score = (bpm) => {
      const per = 60 * fps / bpm;
      let s = 0, w = 0;
      for (let k = 0; k < HARMONICS.length; k++) {
        const lag = per * (k + 1);
        if (lag >= lagMax - 1) break;
        s += HARMONICS[k] * at(lag); w += HARMONICS[k];
      }
      if (!(w > 0)) return 0;
      const oct = Math.log(bpm / 125) / Math.LN2;
      const prior = Math.exp(-0.5 * (oct / 1.1) * (oct / 1.1));
      return (s / w) * (0.35 + 0.65 * prior);
    };
    let best = 0, bestScore = -Infinity;
    for (let bpm = MIN_BPM; bpm <= MAX_BPM + 0.001; bpm += 0.25) {
      const sc = score(bpm);
      if (sc > bestScore) { bestScore = sc; best = bpm; }
    }
    /* Fine search around the best value for a stable whole number. */
    let fine = best, fineScore = bestScore;
    for (let bpm = Math.max(MIN_BPM, best - 1); bpm <= Math.min(MAX_BPM, best + 1); bpm += 0.02) {
      const sc = score(bpm);
      if (sc > fineScore) { fineScore = sc; fine = bpm; }
    }
    const conf = Math.max(0, Math.min(1, score(fine) / 0.75));
    return { ok: true, bpm: Math.round(fine), raw: Math.round(fine * 10) / 10, confidence: Math.round(conf * 100) / 100 };
  }

  const api = { analyze: analyze, MIN_BPM: MIN_BPM, MAX_BPM: MAX_BPM };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftBpm = api;
})(typeof window !== 'undefined' ? window : globalThis);
