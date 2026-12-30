#!/usr/bin/env python3
"""Build js/names-han.js from the Unicode Han Database (Unihan).

The table holds the common Han characters (kUnihanCore2020, BMP only) with:
  - their first Mandarin reading without tone marks (kMandarin)
  - their first Japanese on reading, lower-case (kJapaneseOn)
Data: https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip
License: Unicode License v3.0 (https://www.unicode.org/license.txt)

Usage: python3 tools/build-names-han.py Unihan.zip > js/names-han.js
"""
import sys
import unicodedata
import zipfile


def clean_pinyin(v):
    v = v.split()[0]
    v = v.replace('ü', 'v').replace('Ü', 'V')
    v = unicodedata.normalize('NFD', v)
    v = ''.join(c for c in v if unicodedata.category(c) != 'Mn')
    v = ''.join(c for c in v.lower() if 'a' <= c <= 'z')
    return v or '-'


def clean_on(v):
    v = v.split()[0]
    v = ''.join(c for c in v.lower() if 'a' <= c <= 'z')
    return v or '-'


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    z = zipfile.ZipFile(sys.argv[1])
    core = set()
    for line in z.read('Unihan_DictionaryLikeData.txt').decode('utf-8').splitlines():
        if '\tkUnihanCore2020\t' in line:
            cp = int(line.split('\t')[0][2:], 16)
            if cp <= 0xFFFF:
                core.add(cp)
    mand, jon = {}, {}
    for line in z.read('Unihan_Readings.txt').decode('utf-8').splitlines():
        p = line.split('\t')
        if len(p) < 3 or not p[0].startswith('U+'):
            continue
        cp = int(p[0][2:], 16)
        if p[1] == 'kMandarin':
            mand[cp] = p[2].strip()
        elif p[1] == 'kJapaneseOn':
            jon[cp] = p[2].strip()
    chars, pys, jas = [], [], []
    for cp in sorted(core):
        chars.append(chr(cp))
        pys.append(clean_pinyin(mand[cp]) if cp in mand else '-')
        jas.append(clean_on(jon[cp]) if cp in jon else '-')
    han = ''.join(chars)
    assert '\\' not in han and "'" not in han and '"' not in han
    out = []
    out.append('/* FileCraft Han readings - generated from the Unicode Han Database (Unihan).')
    out.append('   Source: https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip')
    out.append('   License: Unicode License v3.0 (https://www.unicode.org/license.txt)')
    out.append('   Do not edit by hand. Generator: tools/build-names-han.py')
    out.append('   ' + str(len(chars)) + ' common Han characters (UnihanCore2020, basic plane), in code point order.')
    out.append('   PY = Mandarin pinyin without tones (first reading). JA = Japanese on reading (first reading).')
    out.append('   Both lists use the same order as HAN; "-" means no reading. */')
    out.append('(function (root) {')
    out.append("  'use strict';")
    out.append('  const HAN = ' + repr(han).replace("'", '"') + ';')
    out.append('  const PY = ' + repr(' '.join(pys)) + ';')
    out.append('  const JA = ' + repr(' '.join(jas)) + ';')
    out.append('  const api = { HAN: HAN, PY: PY, JA: JA, size: ' + str(len(chars)) + ' };')
    out.append("  if (typeof module !== 'undefined' && module.exports) module.exports = api;")
    out.append('  root.FileCraftNamesHan = api;')
    out.append("})(typeof window !== 'undefined' ? window : globalThis);")
    print('\n'.join(out))


if __name__ == '__main__':
    main()
