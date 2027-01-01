# Real audio files (Build 96)

These files are made by a real encoder: ffmpeg 61.1.100 (`Lavf61.1.100`), not made-up bytes.
Formats: MP3 with ID3v2.3, FLAC, Ogg Vorbis, Ogg Opus, M4A AAC and WAV PCM.
They are small (0.3–0.4 s, 440 Hz sine) so the test stays fast. `test/real-files.test.js`
reads their tags, writes new tags and reads them again; when `ffprobe` is present it checks
the edited files with that separate reader.

Commands (from `apps/filecraft`):

```
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -c:a libmp3lame -b:a 32k -id3v2_version 3 \
  -metadata title="Real One" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata track="1/2" -metadata date="2020" -metadata genre="Test" test/fixtures/real/real-id3.mp3
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -c:a flac \
  -metadata title="Real FLAC" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata tracknumber="2" -metadata tracktotal="2" -metadata date="2020" test/fixtures/real/real.flac
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -c:a libvorbis \
  -metadata title="Real Ogg" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata TRACKNUMBER="1" -metadata TRACKTOTAL="2" -metadata DATE="2020" test/fixtures/real/real.ogg
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -c:a aac -b:a 32k \
  -metadata title="Real M4A" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata track="1/2" -metadata date="2020" test/fixtures/real/real.m4a
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.3" -ar 8000 -ac 1 -c:a pcm_s16le \
  -metadata title="Real WAV" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata track="1/2" -metadata date="2020" test/fixtures/real/real.wav
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -c:a libopus -b:a 24k \
  -metadata title="Real Opus" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata track="1/2" -metadata date="2020" test/fixtures/real/real.opus
ffmpeg -f lavfi -i "anoisesrc=d=30:c=pink:a=0.3" -c:a aac -b:a 160k \
  -metadata title="Real M4A Tail" -metadata artist="Test Artist" -metadata album="Real Album" \
  -metadata track="1/2" -metadata date="2020" test/fixtures/real/real-tail.m4a
```

`real-tail.m4a` is about 608 KB and ffmpeg writes its `moov` atom at the end (after `mdat`), so the
tags are past the first 512 KB. It tests the `readFileTags` full-file fallback (Build 97).

Note: ffmpeg writes the WAV tags as a RIFF `LIST INFO` chunk. FileCraft adds an `id3 ` chunk
on save; `js/albums.js` now lets the `id3 ` chunk win over the old `LIST INFO` chunk (Build 96).
