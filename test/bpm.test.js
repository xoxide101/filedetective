'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Bpm = require('../js/bpm.js');

/* Made audio: a sinusoidal kick drum plus a short noise burst on every beat (same accent on every beat). */
function makeTrack(bpm, seconds, sr) {
  const rate = sr || 44100;
  const n = Math.floor(rate * seconds);
  const out = new Float32Array(n);
  const beat = 60 / bpm;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let b = 0; b * beat < seconds; b++) {
    const s0 = Math.floor(b * beat * rate);
    const kickLen = Math.floor(0.16 * rate);
    for (let i = 0; i < kickLen && s0 + i < n; i++) {
      const t = i / rate;
      const f = 55 + 90 * Math.exp(-t * 30);
      out[s0 + i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 22) * 0.9;
    }
    const snareLen = Math.floor(0.06 * rate);
    for (let i = 0; i < snareLen && s0 + i < n; i++) {
      const t = i / rate;
      out[s0 + i] += rnd() * Math.exp(-t * 60) * 0.3;
    }
  }
  return out;
}

test('BPM: finds the tempo of made tracks from 60 to 175 BPM', () => {
  for (const bpm of [60, 72, 80, 92, 100, 110, 120, 128, 140, 155, 165, 175]) {
    const samples = makeTrack(bpm, 12, 44100);
    const res = Bpm.analyze(samples, 44100);
    assert.equal(res.ok, true, bpm + ' BPM is found');
    assert.ok(Math.abs(res.bpm - bpm) <= 1, bpm + ' BPM: got ' + res.bpm);
  }
});

test('BPM: works at 48000 Hz and with a shorter 6 second clip', () => {
  const samples = makeTrack(124, 6, 48000);
  const res = Bpm.analyze(samples, 48000);
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.bpm - 124) <= 1, 'got ' + res.bpm);
});

test('BPM: a silent or very short file gives a clear error, not a number', () => {
  const silent = new Float32Array(44100 * 5);
  const r1 = Bpm.analyze(silent, 44100);
  assert.equal(r1.ok, false);
  assert.match(r1.error, /silent/i);
  const short = new Float32Array(44100 * 2);
  const r2 = Bpm.analyze(short, 44100);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /short/i);
  const none = Bpm.analyze(null, 44100);
  assert.equal(none.ok, false);
});

test('BPM: the range is 60 to 200 BPM and the result is a whole number', () => {
  assert.equal(Bpm.MIN_BPM, 60);
  assert.equal(Bpm.MAX_BPM, 200);
  for (const bpm of [65, 132, 170]) {
    const r = Bpm.analyze(makeTrack(bpm, 12, 44100), 44100);
    assert.equal(r.ok, true, bpm + ' BPM');
    assert.ok(Math.abs(r.bpm - bpm) <= 1, bpm + ' gave ' + r.bpm);
    assert.equal(r.bpm, Math.round(r.bpm));
    assert.ok(r.confidence >= 0 && r.confidence <= 1);
  }
});
