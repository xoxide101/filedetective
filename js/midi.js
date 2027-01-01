/* FileCraft — MIDI player (Build 99). Standard MIDI File (SMF format 0 and 1) and RIFF MIDI (RMI/RMID) parser,
   plus General MIDI names and a small waveform picker for the browser synth. Pure code: bytes in, note list out.
   The player in js/app.js schedules the notes with Web Audio (oscillators and gain envelopes, no sound font). */
(function (root) {
  'use strict';

  const MAX_NOTES = 20000;
  const GM = [
    'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavi',
    'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
    'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
    'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics',
    'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
    'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
    'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
    'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
    'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
    'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
    'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)', 'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
    'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)', 'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
    'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)', 'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
    'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bag pipe', 'Fiddle', 'Shanai',
    'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
    'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot'
  ];

  function instrumentName(program) {
    const p = Number(program);
    return (p >= 0 && p < GM.length && Number.isFinite(p)) ? GM[p] : ('Program ' + p);
  }

  /* Simple waveform choice per General MIDI family, for the small browser synth. */
  function waveForProgram(program) {
    const p = Number(program) || 0;
    if (p <= 7) return 'triangle';
    if (p <= 15) return 'sine';
    if (p <= 23) return 'triangle';
    if (p <= 31) return 'triangle';
    if (p <= 39) return 'sine';
    if (p <= 47) return 'sawtooth';
    if (p <= 55) return 'sawtooth';
    if (p <= 63) return 'square';
    if (p <= 71) return 'square';
    if (p <= 79) return 'sine';
    if (p <= 87) return 'sawtooth';
    if (p <= 95) return 'sine';
    if (p <= 103) return 'sine';
    return 'triangle';
  }

  function bytesOf(input) {
    if (!input) return null;
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    if (Array.isArray(input)) return Uint8Array.from(input);
    return null;
  }
  function ascii(b, pos, n) {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(b[pos + i]);
    return s;
  }
  function u16(b, p) { return (b[p] << 8) | b[p + 1]; }
  function u32(b, p) { return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; }
  function textOf(b, p, n) {
    let s = '';
    for (let i = 0; i < n && p + i < b.length; i++) s += String.fromCharCode(b[p + i]);
    return s.replace(/\0+$/, '').trim();
  }

  /* RIFF MIDI (RMI / RMID): the SMF data sits in the 'data' chunk of a RIFF file with form type 'RMID'. */
  function unwrapRiff(bytes) {
    if (bytes.length < 20 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'RMID') return bytes;
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const id = ascii(bytes, pos, 4);
      const size = bytes[pos + 4] | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24);
      const start = pos + 8;
      if (id === 'data' && size > 0) return bytes.subarray(start, Math.min(bytes.length, start + size));
      pos = start + Math.max(0, size) + (size & 1);
    }
    return bytes;
  }

  function readVar(b, pos, end) {
    let v = 0, n = 0, c;
    do {
      if (pos >= end) throw new Error('The MIDI file ends inside a number.');
      c = b[pos++];
      v = (v << 7) | (c & 0x7f);
      n++;
      if (n > 4) throw new Error('Bad MIDI variable-length number.');
    } while (c & 0x80);
    return [v, pos];
  }

  function parse(input) {
    try {
      let b = bytesOf(input);
      if (!b || !b.length) return { ok: false, error: 'The file is empty.' };
      b = unwrapRiff(b);
      if (b.length < 14 || ascii(b, 0, 4) !== 'MThd') return { ok: false, error: 'No MIDI header (MThd) in this file.' };
      const hlen = u32(b, 4);
      if (hlen < 6 || 8 + hlen > b.length) return { ok: false, error: 'The MIDI header is too short or cut off.' };
      const format = u16(b, 8), ntrks = u16(b, 10), rawDiv = u16(b, 12);
      if (format > 2) return { ok: false, error: 'Unknown MIDI format ' + format + '.' };
      if (ntrks === 0) return { ok: false, error: 'The MIDI file lists no tracks.' };
      let smpte = false, ticksPerSec = 0, division = rawDiv;
      if (rawDiv & 0x8000) {
        smpte = true;
        const hi = 256 - ((rawDiv >> 8) & 0xff);
        const fps = hi === 29 ? 29.97 : hi;
        const ticksFrame = rawDiv & 0xff;
        if (!fps || !ticksFrame) return { ok: false, error: 'Bad SMPTE time division.' };
        ticksPerSec = fps * ticksFrame;
        division = rawDiv;
      } else if (!rawDiv) return { ok: false, error: 'Bad MIDI time division.' };

      const tempos = [{ tick: 0, us: 500000 }];
      let timeSig = null;
      const rawNotes = [];
      const trackNames = [];
      let pos = 8 + hlen;
      let tracksRead = 0;

      for (let ti = 0; ti < ntrks && pos + 8 <= b.length; ti++) {
        const id = ascii(b, pos, 4), size = u32(b, pos + 4);
        pos += 8;
        if (id !== 'MTrk') { pos += size; continue; }
        const end = Math.min(b.length, pos + size);
        tracksRead++;
        let p = pos, tick = 0, status = 0, name = '';
        const programs = new Array(16).fill(0);
        const open = {};
        while (p < end) {
          const r = readVar(b, p, end); tick += r[0]; p = r[1];
          if (p >= end) break;
          let c = b[p];
          if (c & 0x80) { status = c; p++; }
          else if (!status) throw new Error('MIDI event with no status byte.');
          if (status === 0xff) {
            if (p >= end) throw new Error('The MIDI file ends inside a meta event.');
            const type = b[p++];
            const lr = readVar(b, p, end); p = lr[1];
            const len = lr[0];
            if (p + len > end) throw new Error('The MIDI file ends inside a meta event.');
            if (type === 0x51 && len >= 3) {
              const us = (b[p] << 16) | (b[p + 1] << 8) | b[p + 2];
              if (us > 0) tempos.push({ tick, us });
            } else if (type === 0x58 && len >= 2 && !timeSig) {
              const den = Math.pow(2, b[p + 1]);
              timeSig = { num: b[p], den: den || 1 };
            } else if (type === 0x03 && !name) {
              name = textOf(b, p, len);
            } else if (type === 0x2f) {
              p += len; break;
            }
            p += len;
            status = 0;
          } else if (status === 0xf0 || status === 0xf7) {
            const lr = readVar(b, p, end); p = lr[1];
            if (p + lr[0] > end) throw new Error('The MIDI file ends inside a system event.');
            p += lr[0];
            status = 0;
          } else {
            const hi = status & 0xf0, ch = status & 0x0f;
            if (hi === 0xc0 || hi === 0xd0) {
              if (p >= end) throw new Error('The MIDI file ends inside an event.');
              if (hi === 0xc0) programs[ch] = b[p] & 0x7f;
              p += 1;
            } else if (hi === 0x80 || hi === 0x90 || hi === 0xa0 || hi === 0xb0 || hi === 0xe0) {
              if (p + 1 >= end) throw new Error('The MIDI file ends inside an event.');
              const d1 = b[p] & 0x7f, d2 = b[p + 1] & 0x7f;
              p += 2;
              if (hi === 0x90 && d2 > 0) {
                const key = ch + ':' + d1;
                (open[key] || (open[key] = [])).push({ tick, vel: d2, program: programs[ch] });
              } else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
                const key = ch + ':' + d1, list = open[key];
                if (list && list.length) {
                  const o = list.pop();
                  if (tick > o.tick) rawNotes.push({ track: ti, channel: ch, midi: d1, velocity: o.vel, program: o.program, startTick: o.tick, endTick: tick });
                }
              }
            } else {
              throw new Error('Unsupported MIDI status byte 0x' + status.toString(16) + '.');
            }
          }
        }
        /* Notes still held at the end of the track stop at the last tick of the track. */
        if (tick > 0) {
          for (const key of Object.keys(open)) {
            const list = open[key];
            const parts = key.split(':');
            while (list && list.length) {
              const o = list.pop();
              if (tick > o.tick) rawNotes.push({ track: ti, channel: Number(parts[0]), midi: Number(parts[1]), velocity: o.vel, program: o.program, startTick: o.tick, endTick: tick });
            }
          }
        }
        trackNames.push(name);
        pos = end;
      }
      if (!tracksRead) return { ok: false, error: 'No MIDI track (MTrk) in this file.' };

      tempos.sort((a, b2) => a.tick - b2.tick);
      const segs = [];
      for (const t of tempos) {
        if (segs.length && segs[segs.length - 1].tick === t.tick) segs[segs.length - 1].us = t.us;
        else segs.push({ tick: t.tick, us: t.us });
      }
      const tickToSec = smpte
        ? (t) => t / ticksPerSec
        : (t) => {
          let sec = 0, lastTick = 0, us = 500000;
          for (const ev of segs) {
            if (ev.tick >= t) break;
            sec += (ev.tick - lastTick) * us / (division * 1e6);
            lastTick = ev.tick;
            us = ev.us;
          }
          return sec + (t - lastTick) * us / (division * 1e6);
        };

      rawNotes.sort((a, b2) => a.startTick - b2.startTick || a.channel - b2.channel || a.midi - b2.midi);
      const notes = [];
      let endMax = 0, truncated = false;
      const progSet = new Set();
      let drums = false;
      for (const n of rawNotes) {
        if (notes.length >= MAX_NOTES) { truncated = true; break; }
        const time = tickToSec(n.startTick), endSec = tickToSec(n.endTick);
        const dur = endSec - time;
        if (!(dur > 0)) continue;
        notes.push({ time: Math.round(time * 10000) / 10000, dur: Math.round(dur * 10000) / 10000, midi: n.midi, velocity: n.velocity, channel: n.channel, program: n.channel === 9 ? 0 : n.program, track: n.track });
        if (endSec > endMax) endMax = endSec;
        if (n.channel === 9) drums = true; else progSet.add(n.program);
      }
      const firstUs = segs.length ? segs[0].us : 500000;
      return {
        ok: true, format, division, smpte, trackCount: tracksRead,
        tracks: trackNames.map((nm, i) => nm || ('Track ' + (i + 1))),
        noteCount: rawNotes.length, notes, duration: Math.round(endMax * 100) / 100,
        tempos: segs.map((s) => ({ tick: s.tick, us: s.us, bpm: Math.round(60000000 / s.us * 100) / 100 })),
        bpm: Math.round(60000000 / firstUs * 100) / 100,
        timeSignature: timeSig, programs: Array.from(progSet).sort((a, b2) => a - b2), drums, truncated
      };
    } catch (e) {
      return { ok: false, error: (e && e.message) ? e.message : String(e) };
    }
  }

  const api = { parse, instrumentName, waveForProgram, unwrapRiff, MAX_NOTES, GM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftMidi = api;
})(typeof window !== 'undefined' ? window : globalThis);
