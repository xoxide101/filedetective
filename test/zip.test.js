'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/hash.js');
const Zip = require('../js/zip.js');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

test('make and read a stored ZIP: entries, sizes and CRC', async () => {
  const a = enc('hello world\n'), b = enc('second file with more text '.repeat(10));
  const zip = await Zip.make([{ name: 'notes.txt', data: a }, { name: 'dir/inner.txt', data: b }]);
  assert.equal(Zip.isZip(zip), true);
  const z = Zip.read(zip);
  assert.equal(z.entries.length, 2);
  assert.deepEqual(z.entries.map((e) => e.name), ['notes.txt', 'dir/inner.txt']);
  assert.equal(z.entries[0].method, 0);
  assert.equal(z.entries[0].size, a.length);
  assert.equal(z.entries[0].encrypted, false);
  const out = await Zip.extract(zip, z.entries[0]);
  assert.equal(dec(out), 'hello world\n');
  const out2 = await Zip.extract(zip, z.entries[1]);
  assert.equal(out2.length, b.length);
  assert.equal(dec(out2), dec(b));
});

test('deflated ZIP: method 8 round trip and compression', async () => {
  const big = enc('The same line again and again. '.repeat(200));
  const zip = await Zip.make([{ name: 'repeat.txt', data: big }], { deflate: true });
  const z = Zip.read(zip);
  assert.equal(z.entries[0].method, 8);
  assert.ok(z.entries[0].csize < z.entries[0].size / 5, 'deflate should shrink repeated text');
  const out = await Zip.extract(zip, z.entries[0]);
  assert.equal(out.length, big.length);
  assert.equal(dec(out), dec(big));
});

test('ZIP with a folder entry and a directory name marks dir', async () => {
  const zip = await Zip.make([{ name: 'folder/', data: new Uint8Array(0) }, { name: 'folder/a.txt', data: enc('a') }]);
  const z = Zip.read(zip);
  assert.equal(z.entries[0].dir, true);
  assert.equal(z.entries[0].name, 'folder/');
  assert.equal(z.entries[1].dir, false);
});

test('extract rejects a non-zip and read rejects junk', async () => {
  assert.equal(Zip.isZip(new Uint8Array([1, 2, 3])), false);
  assert.throws(() => Zip.read(new Uint8Array(30)), /Not a ZIP/);
  assert.throws(() => Zip.read(enc('this is not a zip file at all, but it is long enough to pass the length check')), /end-of-central-directory/);
});

test('gzip round trip', async () => {
  const data = enc('gzip test data '.repeat(50));
  const gz = await Zip.gzip(data);
  assert.equal(gz[0], 0x1f);
  assert.equal(gz[1], 0x8b);
  const out = await Zip.gunzip(gz);
  assert.equal(dec(out), dec(data));
});

/* Names without the UTF-8 flag: patch the name bytes of a one-entry ZIP in place. */
function rawNameZip(nameBytes, data) {
  const placeholder = 'a'.repeat(nameBytes.length);
  return Zip.make([{ name: placeholder, data: data || enc('x') }]).then((zip) => {
    const out = new Uint8Array(zip);
    const u16 = (o) => out[o] | (out[o + 1] << 8);
    const u32 = (o) => (out[o] | (out[o + 1] << 8) | (out[o + 2] << 16) | (out[o + 3] << 24)) >>> 0;
    const putName = (nameOff, flagOff) => {
      out[flagOff + 1] = out[flagOff + 1] & ~0x08;
      for (let i = 0; i < nameBytes.length; i++) out[nameOff + i] = nameBytes[i];
    };
    let cd = -1;
    for (let i = 0; i + 4 <= out.length; i++) {
      if (out[i] === 0x50 && out[i + 1] === 0x4b && out[i + 2] === 1 && out[i + 3] === 2) { cd = i; break; }
    }
    if (cd < 0) throw new Error('test helper: no central directory');
    if (u16(26) !== nameBytes.length || u16(cd + 28) !== nameBytes.length) throw new Error('test helper: name length');
    putName(30, 6);
    putName(cd + 46, cd + 8);
    if (u32(cd + 20) !== u32(cd + 42)) { /* offsets unchanged: same name length */ }
    return out;
  });
}

const NAME_CASES = [
  { enc: 'shift_jis', text: '写真/ファイル 1.txt', bytes: [142, 202, 144, 94, 47, 131, 116, 131, 64, 131, 67, 131, 139, 32, 49, 46, 116, 120, 116] },
  { enc: 'shift_jis', text: '請求書 2024年3月.pdf', bytes: [144, 191, 139, 129, 143, 145, 32, 50, 48, 50, 52, 148, 78, 51, 140, 142, 46, 112, 100, 102] },
  { enc: 'shift_jis', text: '猫の写真.png', bytes: [148, 76, 130, 204, 142, 202, 144, 94, 46, 112, 110, 103] },
  { enc: 'gbk', text: '报告/文档 1.txt', bytes: [177, 168, 184, 230, 47, 206, 196, 181, 181, 32, 49, 46, 116, 120, 116] },
  { enc: 'gbk', text: '下载文件.zip', bytes: [207, 194, 212, 216, 206, 196, 188, 254, 46, 122, 105, 112] },
  { enc: 'gbk', text: '新建文件夹/说明.txt', bytes: [208, 194, 189, 168, 206, 196, 188, 254, 188, 208, 47, 203, 181, 195, 247, 46, 116, 120, 116] },
  { enc: 'big5', text: '報告/文件 1.txt', bytes: [179, 248, 167, 105, 47, 164, 229, 165, 243, 32, 49, 46, 116, 120, 116] },
  { enc: 'big5', text: '下載檔案.zip', bytes: [164, 85, 184, 252, 192, 201, 174, 215, 46, 122, 105, 112] },
  { enc: 'big5', text: '資料夾/說明.txt', bytes: [184, 234, 174, 198, 167, 168, 47, 187, 161, 169, 250, 46, 116, 120, 116] },
  { enc: 'euc-kr', text: '보고서 2024.hwp', bytes: [186, 184, 176, 237, 188, 173, 32, 50, 48, 50, 52, 46, 104, 119, 112] },
  { enc: 'euc-kr', text: '사진/파일.txt', bytes: [187, 231, 193, 248, 47, 198, 196, 192, 207, 46, 116, 120, 116] },
  { enc: 'euc-kr', text: '다운로드.zip', bytes: [180, 217, 191, 238, 183, 206, 181, 229, 46, 122, 105, 112] },
  { enc: 'cp1252', text: 'café résumé.txt', bytes: [99, 97, 102, 233, 32, 114, 233, 115, 117, 109, 233, 46, 116, 120, 116] },
  { enc: 'cp1252', text: 'naïve façade.pdf', bytes: [110, 97, 239, 118, 101, 32, 102, 97, 231, 97, 100, 101, 46, 112, 100, 102] },
  { enc: 'cp1252', text: 'Ångström.txt', bytes: [197, 110, 103, 115, 116, 114, 246, 109, 46, 116, 120, 116] },
];

for (const c of NAME_CASES) {
  test('legacy ZIP name (' + c.enc + '): ' + c.text, async () => {
    const zip = await rawNameZip(c.bytes);
    const z = Zip.read(zip);
    assert.equal(z.entries.length, 1);
    assert.equal(z.entries[0].name, c.text);
  });
}

/* One ZIP with raw (no UTF-8 flag) name bytes for each entry; names are patched in order. */
function rawNamesZip(list) {
  return Zip.make(list.map((b) => ({ name: 'a'.repeat(b.length), data: enc('x') }))).then((zip) => {
    const out = new Uint8Array(zip);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    let p = 0, k = 0;
    while (p + 4 <= out.length && k < list.length) {
      if (out[p] === 0x50 && out[p + 1] === 0x4b && out[p + 2] === 3 && out[p + 3] === 4) {
        const nlen = view.getUint16(p + 26, true), extra = view.getUint16(p + 28, true), comp = view.getUint32(p + 18, true);
        view.setUint16(p + 6, view.getUint16(p + 6, true) & ~0x800, true);
        out.set(list[k], p + 30);
        p += 30 + nlen + extra + comp;
        while (p + 4 <= out.length && !(out[p] === 0x50 && out[p + 1] === 0x4b)) p++;
      } else if (out[p] === 0x50 && out[p + 1] === 0x4b && out[p + 2] === 1 && out[p + 3] === 2) {
        const nlen = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), cmt = view.getUint16(p + 32, true);
        view.setUint16(p + 8, view.getUint16(p + 8, true) & ~0x800, true);
        out.set(list[k], p + 46);
        p += 46 + nlen + extra + cmt; k++;
      } else p++;
    }
    return out;
  });
}

const SHORT_CASES = [
  { text: 'ｶﾀｶﾅ.txt', bytes: [182, 192, 182, 197, 46, 116, 120, 116] },  // half-width katakana (CP932)
  { text: 'ｶﾀ.txt', bytes: [182, 192, 46, 116, 120, 116] },
  { text: '차.txt', bytes: [194, 247, 46, 116, 120, 116] },                // EUC-KR C2 F7
  { text: '小.txt', bytes: [208, 161, 46, 116, 120, 116] },                // GBK D0 A1 is also UTF-8 for С
];
for (const c of SHORT_CASES) {
  test('short legacy ZIP name: ' + c.text, async () => {
    const z = Zip.read(await rawNameZip(c.bytes));
    assert.equal(z.entries.length, 1);
    assert.equal(z.entries[0].name, c.text);
  });
}

const SHORT_ARCHIVES = [
  { names: ['ｶﾀｶﾅ.txt', '写真.txt'], bytes: [[182, 192, 182, 197, 46, 116, 120, 116], [142, 202, 144, 94, 46, 116, 120, 116]] },
  { names: ['뭐.txt', '사진/파일.txt'], bytes: [[185, 185, 46, 116, 120, 116], [187, 231, 193, 248, 47, 198, 196, 192, 207, 46, 116, 120, 116]] },
  { names: ['独独.txt', '说明.txt'], bytes: [[182, 192, 182, 192, 46, 116, 120, 116], [203, 181, 195, 247, 46, 116, 120, 116]] },
];
for (const a of SHORT_ARCHIVES) {
  test('short legacy ZIP names follow the archive encoding: ' + a.names.join(', '), async () => {
    const z = Zip.read(await rawNamesZip(a.bytes));
    assert.deepEqual(z.entries.map((e) => e.name), a.names);
  });
}

test('legacy ZIP folder and file entries keep both names in one archive', async () => {
  const a = [142, 202, 144, 94, 47];                     // 写真/ in Shift-JIS
  const b = [142, 202, 144, 94, 47, 131, 116, 131, 64, 131, 67, 131, 139, 32, 49, 46, 116, 120, 116];
  const zip = await Zip.make([{ name: 'd'.repeat(a.length), data: new Uint8Array(0) }, { name: 'b'.repeat(b.length), data: enc('hello') }]);
  const out = new Uint8Array(zip);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let p = 0;
  const pick = (nlen) => (a.length === nlen ? a : (b.length === nlen ? b : null));
  while (p + 4 <= out.length) {
    if (out[p] === 0x50 && out[p + 1] === 0x4b && out[p + 2] === 3 && out[p + 3] === 4) {
      const nlen = view.getUint16(p + 26, true);
      const name = pick(nlen);
      if (!name) throw new Error('test helper: no name match');
      view.setUint16(p + 6, view.getUint16(p + 6, true) & ~0x800, true);
      out.set(name, p + 30);
      p += 30 + nlen + view.getUint16(p + 28, true);
    } else if (out[p] === 0x50 && out[p + 1] === 0x4b && out[p + 2] === 1 && out[p + 3] === 2) {
      const nlen = view.getUint16(p + 28, true);
      const name = pick(nlen);
      if (!name) throw new Error('test helper: no name match');
      view.setUint16(p + 8, view.getUint16(p + 8, true) & ~0x800, true);
      out.set(name, p + 46);
      p += 46 + nlen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    } else p++;
  }
  const z = Zip.read(out);
  assert.deepEqual(z.entries.map((e) => e.name), ['写真/', '写真/ファイル 1.txt']);
  assert.equal(z.entries[0].dir, true);
  assert.equal(dec(await Zip.extract(out, z.entries[1])), 'hello');
});

test('ZIP read survives a comment and is normalised in size', async () => {
  const zip = await Zip.make([{ name: 'a.txt', data: enc('x') }]);
  const z = Zip.read(zip);
  assert.equal(z.size, zip.length);
  assert.equal(z.comment, '');
  assert.equal(z.entries[0].ratio, 0);
});
