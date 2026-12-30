"""Build js/zip-legacy.js from Tesseract langdata unigram frequency lists.

The lists hold the most common Han characters (simplified and traditional) and
Hangul syllables. zip.js uses them to pick the most likely encoding of old ZIP
entry names that have no UTF-8 flag (Shift-JIS, GBK, Big5, EUC-KR).

Source: https://github.com/tesseract-ocr/langdata (Apache License 2.0)
  chi_sim/chi_sim.training_text.unigram_freqs
  chi_tra/chi_tra.training_text.unigram_freqs
  kor/kor.training_text.unigram_freqs

Usage: python3 tools/build-zip-legacy.py chi_sim.txt chi_tra.txt kor.txt > js/zip-legacy.js
"""
import json
import sys

N = 1000

def top(path, lo, hi, n=N):
    rows = []
    for line in open(path, encoding='utf-8'):
        p = line.strip().rsplit(' ', 1)
        if len(p) != 2 or len(p[0]) != 1:
            continue
        cp = ord(p[0])
        if not (lo <= cp <= hi):
            continue
        try:
            num = int(p[1])
        except ValueError:
            continue
        rows.append((num, p[0]))
    rows.sort(key=lambda r: -r[0])
    seen = set()
    out = []
    for _, ch in rows:
        if ch in seen:
            continue
        seen.add(ch)
        out.append(ch)
        if len(out) >= n:
            break
    return ''.join(out)

def main():
    if len(sys.argv) != 4:
        sys.stderr.write(__doc__)
        return 2
    s = top(sys.argv[1], 0x4e00, 0x9fff)
    t = top(sys.argv[2], 0x4e00, 0x9fff)
    k = top(sys.argv[3], 0xac00, 0xd7a3)
    out = []
    out.append('/* FileCraft Zip legacy name tables - most common characters for charset detection.')
    out.append('   Source: Tesseract langdata unigram frequency lists')
    out.append('     https://github.com/tesseract-ocr/langdata (Apache License 2.0)')
    out.append('   S = 1000 common Simplified Han characters, T = 1000 common Traditional Han')
    out.append('   characters, K = 1000 common Hangul syllables. Used by zip.js to pick the most')
    out.append('   likely encoding of old ZIP entry names (Shift-JIS, GBK, Big5, EUC-KR).')
    out.append('   Do not edit by hand. Generator: tools/build-zip-legacy.py */')
    out.append('(function (root) {')
    out.append("  'use strict';")
    out.append('  const S = %s;' % json.dumps(s))
    out.append('  const T = %s;' % json.dumps(t))
    out.append('  const K = %s;' % json.dumps(k))
    out.append('  const api = { S: S, T: T, K: K, size: %d };' % N)
    out.append("  if (typeof module !== 'undefined' && module.exports) module.exports = api;")
    out.append('  root.FileCraftZipLegacy = api;')
    out.append("})(typeof window !== 'undefined' ? window : globalThis);")
    sys.stdout.write('\n'.join(out) + '\n')
    return 0

if __name__ == '__main__':
    sys.exit(main())
