'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Names = require('../js/names.js');

test('romanize Latin letters, accents and special letters', () => {
  assert.equal(Names.cleanName('café résumé.docx'), 'cafe resume (FCCor).docx');
  assert.equal(Names.cleanName('Straße.txt'), 'Strasse (FCCor).txt');
  assert.equal(Names.cleanName('łódź.txt'), 'lodz (FCCor).txt');
  assert.equal(Names.cleanName('naïve façade.pdf'), 'naive facade (FCCor).pdf');
});

test('romanize Cyrillic, Greek, Hebrew, Arabic and Armenian', () => {
  assert.equal(Names.cleanName('Отчёт за 2024.pdf'), 'Otchyot za 2024 (FCCor).pdf');
  assert.equal(Names.cleanName('Звіт про роботу.doc'), 'Zvit pro robotu (FCCor).doc');
  assert.equal(Names.cleanName('Αναφορά.pdf'), 'Anafora (FCCor).pdf');
  assert.equal(Names.cleanName('דוח שנתי.xlsx'), 'dvkh shnty (FCCor).xlsx');
  assert.equal(Names.cleanName('تقرير سنوي.pdf'), 'tqryr snwy (FCCor).pdf');
  assert.equal(Names.cleanName('Հաշվետվություն.pdf'), 'Hashvetvoutyoun (FCCor).pdf');
});

test('romanize Japanese kana, Korean Hangul, Hindi and Thai', () => {
  assert.equal(Names.romanize('しゃしん'), 'shashin');
  assert.equal(Names.romanize('がっこう'), 'gakkou');
  assert.equal(Names.romanize('コーヒー'), 'koohii');
  assert.equal(Names.romanize('きょうと'), 'kyouto');
  assert.equal(Names.cleanName('写真のファイル.pdf'), 'sha shin no fairu (FCCor).pdf');
  assert.equal(Names.cleanName('한글 문서.docx'), 'hangeul munseo (FCCor).docx');
  assert.equal(Names.romanize('보고서'), 'bogoseo');
  assert.equal(Names.cleanName('रिपोर्ट 2024.pdf'), 'riporta 2024 (FCCor).pdf');
  assert.equal(Names.romanize('รายงาน'), 'rayngan');
});

test('Han characters use pinyin for Chinese and on readings for Japanese with kana', () => {
  assert.equal(Names.cleanName('下载报告.zip'), 'xia zai bao gao (FCCor).zip');
  assert.equal(Names.cleanName('文件.txt'), 'wen jian (FCCor).txt');
  assert.equal(Names.cleanName('猫の写真.png'), 'byou no sha shin (FCCor).png');
  assert.equal(Names.romanize('文'), ' wen ');
  assert.equal(Names.romanize('文', { japanese: true }), ' bun ');
});

test('remove unsafe characters, controls, bidi and zero-width marks', () => {
  assert.equal(Names.cleanName('data: 2024/25 *report*?.txt'), 'data 2024 25 report (FCCor).txt');
  assert.equal(Names.cleanName('a<b>c"d|e\\f.txt'), 'a b c d e f (FCCor).txt');
  assert.equal(Names.cleanName('Weird\u202Eexe.txt'), 'Weirdexe (FCCor).txt');
  assert.equal(Names.cleanName('a\u200Bb.txt'), 'ab (FCCor).txt');
  assert.equal(Names.cleanName('tab\there.txt'), 'tabhere (FCCor).txt');
  assert.equal(Names.cleanName('  spaced  .txt'), 'spaced (FCCor).txt');
  assert.equal(Names.cleanName('photo 😀.png'), 'photo (FCCor).png');
});

test('fullwidth names, reserved names, hidden files and limits', () => {
  assert.equal(Names.cleanName('ＡＢＣ　１２３.pdf'), 'ABC 123.pdf');
  assert.equal(Names.cleanName('report.ｐｄｆ'), 'report.pdf');
  assert.equal(Names.cleanName('CON.txt'), '_CON (FCCor).txt');
  assert.equal(Names.cleanName('nul'), '_nul (FCCor)');
  assert.equal(Names.cleanName('COM1.log'), '_COM1 (FCCor).log');
  assert.equal(Names.cleanName('.env'), '.env');
  assert.equal(Names.needsClean('.env'), false);
  assert.equal(Names.cleanName('...'), 'file (FCCor)');
  assert.equal(Names.cleanName(''), 'file (FCCor)');
  const long = Names.cleanName('Very long name '.repeat(30) + '.pdf', { short: true });
  assert.ok(long.length <= Names.MAX_LEN);
  assert.ok(long.endsWith(Names.MARK + '.pdf'));
  assert.ok(!/[ .]$/.test(long.slice(0, -4 - Names.MARK.length)));
});

test('long names stop at a word boundary when one is near the limit', () => {
  const words = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega';
  const full = words + ' ' + words + ' ' + words + '.pdf';
  const out = Names.cleanName(full, { short: true });
  assert.ok(out.length <= Names.MAX_LEN);
  assert.ok(out.endsWith(Names.MARK + '.pdf'));
  const stem = out.slice(0, -4 - Names.MARK.length);
  const all = full.slice(0, -4).split(' ');
  assert.equal(stem.split(' ').every((w) => all.indexOf(w) >= 0), true);
  assert.ok(stem.length > 50);
  /* A hyphen also marks a word break. */
  const hy = Names.cleanName('report-' + 'part-'.repeat(40) + 'end.txt', { short: true });
  assert.ok(hy.length <= Names.MAX_LEN);
  assert.ok(hy.endsWith(Names.MARK + '.txt'));
  assert.equal(/-$/.test(hy.slice(0, -4 - Names.MARK.length)), false);
  /* One long word with no breaks still stops at the limit. */
  const one = Names.cleanName('x'.repeat(200) + '.txt', { short: true });
  assert.equal(one.length, Names.MAX_LEN);
  assert.ok(one.endsWith(Names.MARK + '.txt'));
});

test('already clean names do not change; names that need work are found', () => {
  assert.equal(Names.needsClean('report-2024_final.pdf'), false);
  assert.equal(Names.needsClean('café.pdf'), true);
  assert.equal(Names.needsClean('写真.jpg'), true);
  assert.equal(Names.needsClean('bad?name.txt'), true);
  assert.equal(Names.isClean('notes (2).txt'), true);
});

test('planPaths cleans archive paths and makes duplicate names unique', () => {
  const plan = Names.planPaths(['文件.txt', '文件.txt', 'dir/写真/', 'dir/写真/a?.txt', 'ok.txt']);
  assert.deepEqual(plan.map((r) => r.newName), ['wen jian (FCCor).txt', 'wen jian (2) (FCCor).txt', 'dir/xie zhen (FCCor)/', 'dir/xie zhen (FCCor)/a (FCCor).txt', 'ok.txt']);
  assert.deepEqual(plan.map((r) => r.changed), [true, true, true, true, false]);
  assert.equal(Names.countChanges(['a.txt', 'b?.txt']), 1);
  assert.equal(Names.cleanPath('C:\\docs\\file?.txt'), 'C docs file (FCCor).txt');
});

test('scriptOf picks the language for translation', () => {
  assert.equal(Names.scriptOf('写真のファイル'), 'ja');
  assert.equal(Names.scriptOf('下载报告'), 'zh');
  assert.equal(Names.scriptOf('한글'), 'ko');
  assert.equal(Names.scriptOf('Отчёт'), 'ru');
  assert.equal(Names.scriptOf('Звіт'), 'uk');
  assert.equal(Names.scriptOf('Αναφορά'), 'el');
  assert.equal(Names.scriptOf('דוח'), 'he');
  assert.equal(Names.scriptOf('تقرير'), 'ar');
  assert.equal(Names.scriptOf('रिपोर्ट'), 'hi');
  assert.equal(Names.scriptOf('รายงาน'), 'th');
  assert.equal(Names.scriptOf('café'), '');
  assert.equal(Names.scriptOf('report'), '');
});

test('englishName uses the browser translator when it is there, and reports when it is not', async () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'Translator');
  const old = globalThis.Translator;
  try {
    delete globalThis.Translator;
    assert.equal(Names.canTranslate(), false);
    await assert.rejects(() => Names.englishName('写真.pdf'), /no built-in translator/);
    assert.equal(await Names.englishName('café.pdf'), 'cafe (FCCor).pdf');

    const calls = [];
    globalThis.Translator = {
      availability: async () => 'available',
      create: async () => ({ translate: async (t) => { calls.push(t); return t === '写真' ? 'Photo' : 'Report 2024'; }, destroy() {} }),
    };
    assert.equal(Names.canTranslate(), true);
    assert.equal(await Names.englishName('写真 - コピー.pdf'), 'Report 2024 (FCCor).pdf');
    assert.equal(await Names.englishName('報告書 2024.docx'), 'Report 2024 (FCCor).docx');
    assert.equal(await Names.englishName('写真.PNG'), 'Photo (FCCor).PNG');
    assert.equal(calls.length >= 2, true);
  } finally {
    if (had) globalThis.Translator = old; else delete globalThis.Translator;
  }
});

test('englishName can translate a name that looks English with auto-detect when forced', async () => {
  const hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const oldWin = globalThis.window;
  const oldFetch = globalThis.fetch;
  const urls = [];
  try {
    globalThis.window = globalThis;
    globalThis.fetch = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.indexOf('translate.googleapis.com') >= 0 && u.indexOf('sl=auto') >= 0) return { ok: true, json: async () => [[['Untouchables 2011', 'Intouchables 2011']]] };
      return { ok: false, status: 500, json: async () => ({}) };
    };
    assert.equal(Names.canTranslate(), true);
    /* A name that looks English is not sent to a translator without force. */
    assert.equal(await Names.englishName('Intouchables 2011.mkv'), 'Intouchables 2011.mkv');
    assert.equal(urls.length, 0);
    /* With force it asks the free web translator with auto-detect and keeps the extension. */
    assert.equal(await Names.englishName('Intouchables 2011.mkv', null, { force: true }), 'Untouchables 2011 (FCCor).mkv');
    assert.match(urls[0], /sl=auto/);
    assert.equal(Names.lastEngine(), 'the free web translator (Google Translate)');
    /* When Google does not answer, MyMemory gets the auto-detect pair. */
    globalThis.fetch = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.indexOf('api.mymemory.translated.net') >= 0) return { ok: true, json: async () => ({ responseStatus: 200, responseData: { translatedText: 'The Intouchables 2011' } }) };
      throw new Error('blocked');
    };
    assert.equal(await Names.englishName('Intouchables 2011 copy.mkv', null, { force: true }), 'The Intouchables 2011 (FCCor).mkv');
    assert.ok(urls.some((u) => u.indexOf('langpair=Autodetect%7Cen') >= 0));
    assert.equal(Names.lastEngine(), 'the free web translator (MyMemory)');
  } finally {
    if (hadWin) globalThis.window = oldWin; else delete globalThis.window;
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
  }
});

test('fresh skips the translation cache and asks the translator again', async () => {
  const hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const oldWin = globalThis.window;
  const oldFetch = globalThis.fetch;
  try {
    globalThis.window = globalThis;
    let n = 0;
    globalThis.fetch = async () => {
      n++;
      const text = n === 1 ? 'First English 2024' : 'Second English 2024';
      return { ok: true, json: async () => [[[text, 'Erste 2024']]] };
    };
    assert.equal(await Names.englishName('Erste 2024.mkv', null, { force: true }), 'First English 2024 (FCCor).mkv');
    /* The next call uses the cached answer. */
    assert.equal(await Names.englishName('Erste 2024.mkv', null, { force: true }), 'First English 2024 (FCCor).mkv');
    assert.equal(n, 1);
    /* fresh asks again and replaces the cached answer. */
    assert.equal(await Names.englishName('Erste 2024.mkv', null, { force: true, fresh: true }), 'Second English 2024 (FCCor).mkv');
    assert.equal(n, 2);
    assert.equal(await Names.englishName('Erste 2024.mkv', null, { force: true }), 'Second English 2024 (FCCor).mkv');
    assert.equal(n, 2);
  } finally {
    if (hadWin) globalThis.window = oldWin; else delete globalThis.window;
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
  }
});

test('long names stay full by default and shorten only at the 255 save limit', () => {
  const long = 'alpha beta '.repeat(20) + 'end.txt';
  const info = Names.cleanNameInfo(long);
  assert.equal(info.shortened, false);
  assert.equal(info.limit, 0);
  assert.equal(info.name, long);
  /* A long name that needs a change stays full and carries the mark before its extension. */
  const dirty = 'alpha beta? '.repeat(20) + 'end.txt';
  const info2 = Names.cleanNameInfo(dirty);
  assert.equal(info2.shortened, false);
  assert.ok(info2.name.length > Names.MAX_LEN && info2.name.length <= Names.SAVE_MAX_LEN);
  assert.ok(info2.name.endsWith(Names.MARK + '.txt'));
  assert.deepEqual(Names.cleanNameInfo('report.pdf'), { name: 'report.pdf', shortened: false, limit: 0 });
  const plan = Names.planPaths(['short.txt', long]);
  assert.equal(plan[0].shortened, false);
  assert.equal(plan[1].shortened, false);
  const p = Names.cleanPathInfo('dir/' + long);
  assert.equal(p.shortened, false);
  assert.equal(p.path.startsWith('dir/'), true);
  assert.equal(Names.cleanPathInfo('dir/short.txt').shortened, false);
  /* A name that cannot fit the save limit is cut there, with room for the mark and extension. */
  const huge = 'word '.repeat(80) + 'end.pdf';
  const cut = Names.cleanNameInfo(huge);
  assert.equal(cut.shortened, true);
  assert.equal(cut.limit, Names.SAVE_MAX_LEN);
  assert.ok(cut.name.length <= Names.SAVE_MAX_LEN);
  assert.ok(cut.name.endsWith(Names.MARK + '.pdf'));
});

test('shorter names option stops long names at 120 characters', () => {
  const long = 'alpha beta '.repeat(20) + 'end.txt';
  const info = Names.cleanNameInfo(long, { short: true });
  assert.ok(info.name.length <= Names.MAX_LEN);
  assert.equal(info.shortened, true);
  assert.equal(info.limit, Names.MAX_LEN);
  assert.ok(info.name.endsWith(Names.MARK + '.txt'));
  const plan = Names.planPaths(['short.txt', long], { short: true });
  assert.equal(plan[0].shortened, false);
  assert.equal(plan[1].shortened, true);
  assert.equal(plan[1].limit, Names.MAX_LEN);
  const p = Names.cleanPathInfo('dir/' + long, { short: true });
  assert.equal(p.shortened, true);
  assert.equal(p.limit, Names.MAX_LEN);
  assert.equal(p.path.startsWith('dir/'), true);
  /* A clean long name is kept as it is unless the shorter option is on. */
  const cleanLong = 'alpha beta '.repeat(20) + 'end.txt';
  assert.equal(Names.cleanName(cleanLong) === cleanLong, true);
  assert.ok(Names.cleanName(cleanLong, { short: true }).length <= Names.MAX_LEN);
});

test('changed names end with (FCCor) before one or more extension parts', () => {
  assert.equal(Names.cleanName('report-2024_final.pdf'), 'report-2024_final.pdf');
  assert.equal(Names.cleanName('archive.tar.gz'), 'archive.tar.gz');
  assert.equal(Names.cleanName('bad?name.tar.gz'), 'bad name (FCCor).tar.gz');
  assert.equal(Names.cleanName('Отчёт.tar.xz'), 'Otchyot (FCCor).tar.xz');
  assert.equal(Names.cleanName('bad?name.TAR.BZ2'), 'bad name (FCCor).TAR.BZ2');
  assert.equal(Names.MARK, ' (FCCor)');
  const sp = Names.splitExtOf('a (FCCor).tar.gz');
  assert.deepEqual(sp, { stem: 'a (FCCor)', ext: '.tar.gz' });
  /* The mark is never added twice, and a marked clean name stays the same. */
  assert.equal(Names.cleanName('Report 2024 (FCCor).pdf'), 'Report 2024 (FCCor).pdf');
  assert.equal(Names.cleanName('報告書 (FCCor).pdf'), 'bao gao shu (FCCor).pdf');
  assert.equal(Names.cleanName('bad?name (FCCor).txt'), 'bad name (FCCor).txt');
  assert.equal(Names.cleanName('report-2024_final (FCCor).pdf'), 'report-2024_final (FCCor).pdf');
  /* Duplicate numbers go before the mark and the extension. */
  assert.equal(Names.withNumber('wen jian (FCCor).txt', 2), 'wen jian (2) (FCCor).txt');
  assert.equal(Names.withNumber('wen jian (FCCor).tar.gz', 3), 'wen jian (3) (FCCor).tar.gz');
  assert.equal(Names.withNumber('notes.txt', 2), 'notes (2).txt');
  const plan = Names.planPaths(['bad?a.tar.gz', 'bad?a.tar.gz']);
  assert.deepEqual(plan.map((r) => r.newName), ['bad a (FCCor).tar.gz', 'bad a (2) (FCCor).tar.gz']);
  /* The mark does not push a changed name over the shorter limit. */
  const cut = Names.cleanName('файл ' + 'word '.repeat(40) + 'end.pdf', { short: true });
  assert.ok(cut.length <= Names.MAX_LEN);
  assert.ok(cut.endsWith(' (FCCor).pdf'));
});

test('englishNameInfo notes when a long translation is shortened at a word boundary', async () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'Translator');
  const old = globalThis.Translator;
  try {
    const longEn = 'Report of the meeting about the annual budget and the plan for next year with many details and more words to pass the limit of the name length rule ' + 'extra words here '.repeat(6) + 'final';
    globalThis.Translator = {
      availability: async () => 'available',
      create: async () => ({ translate: async () => longEn, destroy() {} }),
    };
    const info = await Names.englishNameInfo('Der Bericht 2024.pdf', null, { short: true });
    assert.equal(info.shortened, true);
    assert.equal(info.limit, Names.MAX_LEN);
    assert.ok(info.name.length <= Names.MAX_LEN);
    assert.ok(info.name.endsWith(Names.MARK + '.pdf'));
    const stem = info.name.slice(0, -4 - Names.MARK.length);
    const words = longEn.split(' ');
    assert.equal(stem.split(' ').every((w) => words.indexOf(w) >= 0), true);
    assert.ok(stem.length > 50);
    const pathInfo = await Names.englishPathInfo('Der Ordner/Der Bericht 2024.pdf', null, { short: true });
    assert.equal(pathInfo.shortened, true);
    assert.equal(typeof pathInfo.path, 'string');
    /* By default the same translation stays full to the 255 save limit and keeps the mark before its extension. */
    const fullInfo = await Names.englishNameInfo('Der Bericht 2024.pdf');
    assert.equal(fullInfo.shortened, true);
    assert.equal(fullInfo.limit, Names.SAVE_MAX_LEN);
    assert.ok(fullInfo.name.length <= Names.SAVE_MAX_LEN && fullInfo.name.length > Names.MAX_LEN);
    assert.ok(fullInfo.name.endsWith(Names.MARK + '.pdf'));
  } finally {
    if (had) globalThis.Translator = old; else delete globalThis.Translator;
  }
});

test('planTree renames folders before their children and keeps each folder unique', () => {
  const plan = Names.planTree([
    { rel: '三月のパンタシア - Albums', dir: true },
    { rel: '三月のパンタシア - Albums/Диск 2', dir: true },
    { rel: '三月のパンタシア - Albums/Диск 2/песня.txt' },
    { rel: '三月のパンタシア - Albums/アルバム.txt' },
    { rel: 'Фото', dir: true },
  ]);
  assert.equal(plan[0].newRel, 'san getsu no pantashia - Albums (FCCor)');
  assert.equal(plan[0].dir, true);
  assert.equal(plan[1].newRel, 'san getsu no pantashia - Albums (FCCor)/Disk 2 (FCCor)');
  assert.equal(plan[2].newRel, 'san getsu no pantashia - Albums (FCCor)/Disk 2 (FCCor)/pesnya (FCCor).txt');
  assert.equal(plan[3].newRel, 'san getsu no pantashia - Albums (FCCor)/arubamu (FCCor).txt');
  assert.equal(plan[4].newRel, 'Foto (FCCor)');
  /* Folders are planned before their children, whatever the input order. */
  const rev = Names.planTree([{ rel: 'a?b/x?.txt' }, { rel: 'a?b', dir: true }]);
  assert.equal(rev[0].newRel, 'a b (FCCor)/x (FCCor).txt');
  assert.equal(rev[1].newRel, 'a b (FCCor)');
  assert.equal(rev[0].oldRel, 'a?b/x?.txt');
  /* Duplicates inside one folder get a number; clean names stay the same. */
  const dup = Names.planTree([{ rel: 'docs/Отчёт.txt' }, { rel: 'docs/Отчёт.txt' }]);
  assert.equal(dup[0].newRel, 'docs/Otchyot (FCCor).txt');
  assert.equal(dup[1].newRel, 'docs/Otchyot (2) (FCCor).txt');
  assert.equal(dup[0].changed, true);
  const dirs = Names.planTree([{ rel: 'a?b', dir: true }, { rel: 'a:b', dir: true }]);
  assert.deepEqual(dirs.map((r) => r.newRel), ['a b (FCCor)', 'a b (2) (FCCor)']);
  const same = Names.planTree([{ rel: 'clean', dir: true }, { rel: 'clean/ok.txt' }]);
  assert.deepEqual(same.map((r) => r.changed), [false, false]);
  assert.deepEqual(same.map((r) => r.newRel), ['clean', 'clean/ok.txt']);
  /* A name given in the item is used as is (from a translation). */
  const explicit = Names.planTree([{ rel: 'dir/x.txt', name: 'Custom name (FCCor).txt', shortened: true, limit: 120 }]);
  assert.equal(explicit[0].newRel, 'dir/Custom name (FCCor).txt');
  assert.equal(explicit[0].shortened, true);
  assert.equal(explicit[0].limit, 120);
});
