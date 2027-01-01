'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Flags = require('../js/flags.js');
const Names = require('../js/names.js');

test('kind groups give one boolean per file kind', () => {
  assert.equal(Flags.groupOfKind('audio'), 'music');
  assert.equal(Flags.groupOfKind('image'), 'image');
  assert.equal(Flags.groupOfKind('document'), 'docs');
  assert.equal(Flags.groupOfKind('sheet'), 'docs');
  assert.equal(Flags.groupOfKind('code'), 'text');
  assert.equal(Flags.groupOfKind('archive'), 'archive');
  assert.equal(Flags.groupOfKind('font'), 'other');
  assert.equal(Flags.groupOfKind('weird'), 'other');
  assert.equal(Flags.groupOfKind(''), 'other');
});

test('contentFlags counts each group and merges merged folders', () => {
  const a = Flags.contentFlags(['audio', { kind: 'audio' }, 'image']);
  assert.deepEqual(a, { music: 2, image: 1 });
  const b = Flags.contentFlags(['document', 'sheet', 'code']);
  assert.deepEqual(b, { docs: 2, text: 1 });
  const both = Flags.mergeInto(Object.assign({}, a), b);
  assert.deepEqual(both, { music: 2, image: 1, docs: 2, text: 1 });
  assert.deepEqual(Flags.mergeFlags(a, b), both);
  const list = Flags.flagList({ image: 1, music: 2, other: 3 });
  assert.deepEqual(list.map((x) => x.id), ['music', 'image', 'other']);
  assert.equal(list[0].label, 'Music');
  assert.equal(list[0].count, 2);
  assert.deepEqual(Flags.flagList({}), []);
});

test('matchesKind needs every ticked kind inside the folder', () => {
  const musicOnly = Flags.contentFlags(['audio', 'audio']);
  const musicAndImage = Flags.contentFlags(['audio', 'image']);
  assert.equal(Flags.matchesKind(musicOnly, []), true);
  assert.equal(Flags.matchesKind(musicOnly, ['music']), true);
  assert.equal(Flags.matchesKind(musicOnly, ['image']), false);
  assert.equal(Flags.matchesKind(musicOnly, ['music', 'image']), false);
  assert.equal(Flags.matchesKind(musicAndImage, ['music', 'image']), true);
  assert.equal(Flags.matchesKind({}, ['music']), false);
  assert.equal(Flags.matchesKind(null, ['music']), false);
  assert.equal(Flags.matchesKind(null, []), true);
});

test('folder views map to Inside and Name ticks', () => {
  assert.equal(Flags.viewById('music').kinds.join(','), 'music');
  assert.equal(Flags.viewById('en').langs.join(','), 'en');
  assert.equal(Flags.viewById('music-en').kinds.join(','), 'music');
  assert.equal(Flags.viewById('music-en').langs.join(','), 'en');
  assert.deepEqual(Flags.viewById('other-lang').langs, ['ja', 'zh', 'ko', 'other']);
  assert.equal(Flags.viewById('nope'), null);
  assert.equal(Flags.viewFor([], []), 'all');
  assert.equal(Flags.viewFor(['music'], []), 'music');
  assert.equal(Flags.viewFor(['music'], ['en']), 'music-en');
  assert.equal(Flags.viewFor(['image'], ['ja']), '');
  assert.equal(Flags.VIEWS[0].id, 'all');
  for (const v of Flags.VIEWS) {
    for (const k of v.kinds) assert.ok(Flags.GROUPS.some((g) => g.id === k), v.id + ' kind ' + k);
    for (const l of v.langs) assert.ok(Flags.LANGS.some((x) => x.id === l), v.id + ' lang ' + l);
  }
});

test('name language flag and matchesLang buckets', () => {
  assert.equal(Names.langFlag('Live Copy'), 'en');
  assert.equal(Names.langFlag('01 - Live One'), 'en');
  assert.equal(Names.langFlag('123'), 'en');
  assert.equal(Names.langFlag('しゃしん'), 'ja');
  assert.equal(Names.langFlag('B78 好弼'), 'zh');
  assert.equal(Names.langFlag('Отчёт'), 'ru');
  assert.equal(Names.langFlag('...'), '');
  assert.equal(Names.langFlag(''), '');
  assert.equal(Names.langName('en'), 'English');
  assert.equal(Names.langName('ja'), 'Japanese');
  assert.equal(Flags.langBucket(''), 'en');
  assert.equal(Flags.langBucket('en'), 'en');
  assert.equal(Flags.langBucket('ja'), 'ja');
  assert.equal(Flags.langBucket('zh'), 'zh');
  assert.equal(Flags.langBucket('ko'), 'ko');
  assert.equal(Flags.langBucket('ru'), 'other');
  assert.equal(Flags.matchesLang('en', []), true);
  assert.equal(Flags.matchesLang('', ['en']), true);
  assert.equal(Flags.matchesLang('en', ['ja']), false);
  assert.equal(Flags.matchesLang('ja', ['en', 'ja']), true);
  assert.equal(Flags.matchesLang('ru', ['other']), true);
  assert.equal(Flags.matchesLang('ru', ['en', 'other']), true);
  assert.equal(Flags.matchesLang('zh', ['other']), false);
});
