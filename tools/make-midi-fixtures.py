#!/usr/bin/env python3
"""Build the MIDI fixtures in test/fixtures (sample.mid and real-music.mid).
Run from apps/filecraft: python3 tools/make-midi-fixtures.py
real-music.mid is a short multi-track arrangement of "Ode to Joy" (Beethoven, public domain):
melody (piano), bass, strings pad and drums, with a tempo change."""
import os, struct

def vlq(n):
    out = [n & 0x7f]
    n >>= 7
    while n:
        out.insert(0, (n & 0x7f) | 0x80)
        n >>= 7
    return bytes(out)

def track(events):
    """events: list of (delta_ticks, bytes)"""
    body = b''.join(vlq(d) + b for d, b in events)
    return b'MTrk' + struct.pack('>I', len(body)) + body

def smf(tracks, division=480):
    return b'MThd' + struct.pack('>IHHH', 6, 1, len(tracks), division) + b''.join(tracks)

def tempo(us):
    return b'\xff\x51\x03' + bytes([(us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff])

def tname(s):
    b = s.encode('ascii')
    return b'\xff\x03' + vlq(len(b)) + b

END = b'\xff\x2f\x00'

def build_simple():
    ev = [(0, tempo(500000)), (0, tname('FileCraft sample')), (0, b'\xc0\x00')]
    for n in (60, 64, 67, 72):
        ev.append((0, bytes([0x90, n, 96])))
        ev.append((480, bytes([0x80, n, 0])))
    ev.append((0, END))
    return smf([track(ev)])

def build_real():
    DIV = 480

    def at_beat(b):
        return int(round(b * DIV))

    # Ode to Joy in C major (public domain). (midi note, length in beats)
    C4, D4, E4, F4, G4 = 60, 62, 64, 65, 67
    phrase_a = [(E4,1),(E4,1),(F4,1),(G4,1), (G4,1),(F4,1),(E4,1),(D4,1), (C4,1),(C4,1),(D4,1),(E4,1), (E4,1.5),(D4,0.5),(D4,2)]
    phrase_b = [(E4,1),(E4,1),(F4,1),(G4,1), (G4,1),(F4,1),(E4,1),(D4,1), (C4,1),(C4,1),(D4,1),(E4,1), (D4,1.5),(C4,0.5),(C4,2)]
    melody = []
    for phrase in (phrase_a, phrase_b, phrase_a, phrase_b):
        melody.extend(phrase)

    total_beats = sum(d for _, d in melody)  # 64 beats
    half_beats = total_beats / 2              # 32 beats, tempo changes here

    # Conductor track: 120 BPM for the first half, 100 BPM for the second half
    conductor = [(0, tempo(500000)), (0, tname('Conductor')), (at_beat(half_beats), tempo(600000)), (0, END)]

    def channel_track(name, program, notes):
        ev = [(0, tname(name)), (0, bytes([0xC0, program]))]
        pending = []
        for start, dur, note, vel in notes:
            pending.append((at_beat(start), 1, bytes([0x90, note, vel])))
            pending.append((at_beat(start + dur), 0, bytes([0x80, note, 0])))
        pending.sort(key=lambda x: (x[0], x[1]))
        last = 0
        for tick, _, data in pending:
            ev.append((max(0, tick - last), data))
            last = tick
        ev.append((0, END))
        return track(ev)

    # Melody: piano, 0
    mel_notes = []
    t = 0.0
    for note, d in melody:
        mel_notes.append((t, d * 0.95, note, 96))
        t += d
    mel_notes.append((0, 3.0, 72, 70))            # C5 held over the first bars (octave sparkle)
    mel_notes.append((t - 2, 2.0, 60, 80))        # final C4 under the last note

    # Bass: one root note per bar (4 beats), C or G from the chord plan
    chords = ['C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C', 'C']
    bass_roots = {'C': 36, 'G': 31}  # C2, G1
    bass = []
    for i, ch in enumerate(chords):
        st = i * 4.0
        r = bass_roots[ch]
        bass.append((st, 1.8, r, 92))
        bass.append((st + 2, 1.8, r + 7 if ch == 'C' else r + 7, 82))  # fifth
        if i % 2 == 1:
            bass.append((st + 3, 0.9, r + 12 if ch == 'C' else r, 78))

    # Strings pad: whole-bar triads, soft
    triads = {'C': (48, 52, 55), 'G': (43, 47, 50)}  # C3 E3 G3 / G2 B2 D3
    pad = []
    for i, ch in enumerate(chords):
        for n in triads[ch]:
            pad.append((i * 4.0, 3.9, n, 46))

    # Drums on channel 9: kick 36 on 1 and 3, snare 38 on 2 and 4, hi-hat 42 on eighth notes
    drums = []
    for b in range(int(total_beats)):
        if b % 4 in (0, 2):
            drums.append((b, 0.5, 36, 100))
        if b % 4 in (1, 3):
            drums.append((b, 0.5, 38, 88))
        drums.append((b, 0.25, 42, 56))
        drums.append((b + 0.5, 0.25, 42, 44))

    tracks = [
        track(conductor),
        channel_track('Melody (Piano)', 0, mel_notes),
        channel_track('Bass', 32, bass),
        channel_track('Strings', 48, pad),
    ]
    # Drum track uses channel 9 status bytes
    ev = [(0, tname('Drums'))]
    pending = []
    for start, dur, note, vel in drums:
        pending.append((at_beat(start), 1, bytes([0x99, note, vel])))
        pending.append((at_beat(start + dur), 0, bytes([0x89, note, 0])))
    pending.sort(key=lambda x: (x[0], x[1]))
    last = 0
    for tick, _, data in pending:
        ev.append((max(0, tick - last), data))
        last = tick
    ev.append((0, END))
    tracks.append(track(ev))
    return smf(tracks)

root = os.path.join(os.path.dirname(__file__), '..', 'test', 'fixtures')
open(os.path.join(root, 'sample.mid'), 'wb').write(build_simple())
open(os.path.join(root, 'real-music.mid'), 'wb').write(build_real())
print('sample.mid', os.path.getsize(os.path.join(root, 'sample.mid')), 'real-music.mid', os.path.getsize(os.path.join(root, 'real-music.mid')))
