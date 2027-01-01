'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Midi = require('../js/midi.js');

/* Small Standard MIDI File writer for made test files. */
function vlq(n) {
  const out = [n & 0x7f];
  n >>= 7;
  while (n) { out.unshift((n & 0x7f) | 0x80); n >>= 7; }
  return out;
}
function u16(n) { return [(n >> 8) & 0xff, n & 0xff]; }
function u32(n) { return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]; }
function trackBytes(events) {
  const ev = [];
  for (const e of events) { ev.push(...vlq(e.d || 0), ...e.b); }
  return [...Buffer.from('MTrk', 'ascii'), ...u32(ev.length), ...ev];
}
function smf(format, tracks, division) {
  const trks = tracks.map((t) => (t && t[0] && typeof t[0] === 'object' && t[0].b ? trackBytes(t) : t));
  const body = [...u16(format), ...u16(trks.length), ...u16(division || 480)];
  return new Uint8Array([...Buffer.from('MThd', 'ascii'), ...u32(6), ...body, ...trks.flat()]);
}
const metaTempo = (us) => ({ b: [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff] });
const metaName = (s) => ({ b: [0xff, 0x03, s.length, ...Buffer.from(s, 'ascii')] });
const metaEnd = () => ({ b: [0xff, 0x2f, 0x00] });
const prog = (ch, p) => ({ b: [0xc0 | ch, p] });
const on = (ch, n, v, d) => ({ d: d || 0, b: [0x90 | ch, n, v] });
const off = (ch, n, d) => ({ d: d || 0, b: [0x80 | ch, n, 0] });

test('MIDI parser reads a format 0 file with tempo, note times and program (Build 99)', () => {
  const bytes = smf(0, [[
    { b: [0xff, 0x51, 0x03, 0x07, 0xa1, 0x20] }, /* 500000 us = 120 BPM */
    { ...metaName('Piano'), d: 0 },
    { ...prog(0, 0), d: 0 },
    on(0, 60, 100), off(0, 60, 480),
    on(0, 64, 90, 0), off(0, 64, 480),
    metaEnd()
  ]]);
  const r = Midi.parse(bytes);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, 0);
  assert.equal(r.division, 480);
  assert.equal(r.bpm, 120);
  assert.deepEqual(r.tracks, ['Piano']);
  assert.equal(r.noteCount, 2);
  assert.equal(r.notes[0].midi, 60);
  assert.equal(r.notes[0].velocity, 100);
  assert.equal(r.notes[0].time, 0);
  assert.equal(r.notes[0].dur, 0.5);
  assert.equal(r.notes[1].midi, 64);
  assert.equal(r.notes[1].time, 0.5);
  assert.equal(r.notes[1].dur, 0.5);
  assert.equal(r.duration, 1);
  assert.deepEqual(r.programs, [0]);
  assert.equal(r.drums, false);
  assert.equal(Midi.instrumentName(0), 'Acoustic Grand Piano');
  assert.equal(Midi.waveForProgram(0), 'triangle');
});

test('MIDI parser follows tempo changes and running status', () => {
  const bytes = smf(0, [[
    metaTempo(500000),
    on(0, 60, 80), off(0, 60, 480), /* 0.5 s */
    metaTempo(250000), /* 240 BPM */
    on(0, 62, 80, 0), off(0, 62, 480), /* 0.25 s */
    /* running status: note on E4 then note off (0x80 running) */
    { d: 480, b: [0x90, 64, 70] },
    { d: 480, b: [64, 0] },
    metaEnd()
  ]]);
  const r = Midi.parse(bytes);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.notes.length, 3);
  assert.equal(r.notes[0].dur, 0.5);
  assert.equal(r.notes[1].time, 0.5);
  assert.equal(r.notes[1].dur, 0.25);
  assert.equal(r.notes[2].time, 1);
  assert.equal(r.notes[2].dur, 0.25);
  assert.equal(r.duration, 1.25);
  assert.equal(r.tempos.length, 2);
  assert.equal(r.tempos[1].bpm, 240);
});

test('MIDI parser reads format 1 tracks, drums and program changes', () => {
  const t0 = trackBytes([{ ...metaTempo(500000), d: 0 }, metaEnd()]);
  const t1 = trackBytes([{ ...metaName('Lead'), d: 0 }, prog(0, 80), on(0, 72, 90, 0), { ...prog(0, 40), d: 480 }, on(0, 76, 90, 0), off(0, 72, 480), off(0, 76, 0), metaEnd()]);
  const t2 = trackBytes([{ ...metaName('Drums'), d: 0 }, on(9, 36, 100, 0), on(9, 38, 80, 0), off(9, 36, 240), off(9, 38, 0), metaEnd()]);
  const r = Midi.parse(smf(1, [t0, t1, t2], 480));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, 1);
  assert.equal(r.trackCount, 3);
  assert.deepEqual(r.tracks, ['Track 1', 'Lead', 'Drums']);
  assert.equal(r.drums, true);
  assert.equal(r.notes.length, 4);
  const lead = r.notes.filter((n) => n.channel === 0);
  assert.equal(lead.length, 2);
  assert.equal(lead[0].program, 80);
  assert.equal(lead[0].dur, 1);
  assert.equal(lead[1].program, 40);
  assert.equal(lead[1].time, 0.5);
  assert.equal(lead[1].dur, 0.5);
  assert.equal(Midi.instrumentName(lead[0].program), 'Lead 1 (square)');
  assert.equal(Midi.instrumentName(lead[1].program), 'Violin');
  assert.deepEqual(r.programs, [40, 80]);
});

test('MIDI parser reads RIFF MIDI (RMI/RMID) and the sample fixture', () => {
  const inner = smf(0, [[nearTempo(), on(0, 60, 100), off(0, 60, 480), metaEnd()]]);
  const chunk = [...Buffer.from('data', 'ascii'), ...u32(inner.length), ...inner];
  const riff = new Uint8Array([...Buffer.from('RIFF', 'ascii'), ...u32(4 + chunk.length), ...Buffer.from('RMID', 'ascii'), ...chunk]);
  const r = Midi.parse(riff);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].midi, 60);
  assert.equal(Midi.unwrapRiff(riff).length, inner.length);
  const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.mid')));
  const s = Midi.parse(fixture);
  assert.equal(s.ok, true, s.error);
  assert.ok(s.notes.length >= 4, 'sample.mid has notes');
  assert.ok(s.duration > 1 && s.duration < 10, 'sample.mid is a few seconds long');
  assert.deepEqual(s.tracks, ['FileCraft sample']);
});
function nearTempo() { return metaTempo(500000); }

test('MIDI parser rejects bad files with a clear error and caps long note lists', () => {
  const bad = Midi.parse(new Uint8Array([1, 2, 3, 4]));
  assert.equal(bad.ok, false);
  assert.match(bad.error, /MIDI header/);
  assert.equal(Midi.parse(new Uint8Array(0)).ok, false);
  const cut = smf(0, [[on(0, 60, 100), { b: [0x90, 64] }]]);
  assert.equal(Midi.parse(cut).ok, false);
  /* 20005 note pairs stop at MAX_NOTES. */
  const ev = [];
  for (let i = 0; i < 20005; i++) { ev.push(on(0, 60 + (i % 12), 80, 0)); ev.push(off(0, 60 + (i % 12), 10)); }
  ev.push(metaEnd());
  const big = Midi.parse(smf(0, [ev]));
  assert.equal(big.ok, true, big.error);
  assert.equal(big.notes.length, Midi.MAX_NOTES);
  assert.equal(big.truncated, true);
});

test('MIDI parser reads the real multi-track music arrangement (Ode to Joy, Build 100)', () => {
  const b = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'real-music.mid')));
  const r = Midi.parse(b);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, 1);
  assert.deepEqual(r.tracks, ['Conductor', 'Melody (Piano)', 'Bass', 'Strings', 'Drums']);
  assert.equal(r.notes.length, 342);
  assert.equal(r.duration, 35.2);
  assert.equal(r.bpm, 120);
  assert.deepEqual(r.tempos.map((t) => t.bpm), [120, 100]);
  assert.deepEqual(r.programs, [0, 32, 48]);
  assert.equal(r.drums, true);
  const e4 = r.notes.filter((n) => n.midi === 64);
  assert.ok(e4.length >= 10, 'melody E4 notes are present');
  assert.ok(r.notes[0].time === 0 && r.notes.every((n) => n.time >= 0 && n.dur > 0 && n.time + n.dur <= r.duration + 0.01));
  assert.equal(Midi.instrumentName(32), 'Acoustic Bass');
  assert.equal(Midi.instrumentName(48), 'String Ensemble 1');
  assert.equal(Midi.waveForProgram(48), 'sawtooth');
  /* a note after the tempo change is slower than the same length before it */
  const before = r.notes.find((n) => n.track === 1 && n.midi === 64 && n.dur === 0.475);
  assert.ok(before, 'first melody note is 0.95 beat at 120 BPM');
});
