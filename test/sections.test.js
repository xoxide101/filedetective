'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../js/library/sections.js');
const Catalogue = require('../js/library/catalogue');

const sec = (o) => S.sectionOf(o).id;

test('Sections are alphabetical and have unique ids', () => {
  const names = S.SECTIONS.map((s) => s.name);
  assert.deepEqual(names, names.slice().sort((a, b) => a.localeCompare(b)));
  assert.equal(new Set(S.SECTIONS.map((s) => s.id)).size, S.SECTIONS.length);
});

test('Programming cookbooks are computing books; real cookbooks are cooking', () => {
  assert.equal(sec({ title: 'Java Cookbook' }), 'code');
  assert.equal(sec({ title: 'Scala Cookbook: Recipes for Object-Oriented and Functional Programming' }), 'code');
  assert.equal(sec({ title: 'PHP Cookbook' }), 'code');
  assert.equal(sec({ title: 'Machine Learning with Python Cookbook' }), 'ai');
  assert.equal(sec({ title: "Inkscape Illustrator's Cookbook" }), 'design');
  assert.equal(sec({ title: 'Some Recipes Handbook', publisher: "O'Reilly Media" }), 'code');
  assert.equal(sec({ title: '100th Anniversary New Cook Book' }), 'cooking');
  assert.equal(sec({ title: '175 Soups Recipes From Around The World' }), 'cooking');
});

test('Trust order: by hand, Library of Congress subject, Dewey, name, folder, guess', () => {
  const book = { title: 'Java Cookbook', dewey: '641.5', deweySource: 'isbn', bisac: ['COOKING / General'] };
  assert.equal(sec(Object.assign({}, book, { section: 'humour' })), 'humour');
  assert.equal(sec(book), 'cooking');   // the catalogue record outranks the title words
  assert.equal(sec({ title: 'Java Cookbook', dewey: '641.5', deweySource: 'isbn' }), 'cooking');
  assert.equal(sec({ title: 'Untitled', path: 'Books/20 Cookbooks - Recipes Books Collection/Untitled.pdf' }), 'cooking');
  assert.equal(sec({ title: 'Untitled', dewey: '745.61', deweySource: 'guessed' }), 'art');
  const none = S.sectionOf({ title: 'Untitled' });
  assert.equal(none.id, '');
  assert.match(none.why, /Text, ISBN & Dewey/);
  assert.equal(sec({ title: 'Anything', shelf: 'magazines' }), 'magazines');
});

test('Dewey: the longest prefix wins', () => {
  assert.equal(S.byDewey('005.133'), 'code');
  assert.equal(S.byDewey('005.8'), 'security');
  assert.equal(S.byDewey('006.31'), 'ai');
  assert.equal(S.byDewey('641.5'), 'cooking');
  assert.equal(S.byDewey('741.5973'), 'comics');
  assert.equal(S.byDewey('745.61'), 'art');
  assert.equal(S.byDewey('745.5'), 'crafts');
  assert.equal(S.byDewey('813.54'), 'fiction');
  assert.equal(S.byDewey('629.222'), 'vehicles');
  assert.equal(S.byDewey('x'), '');
});

test('A Library of Congress record gives Dewey, call number and subjects', () => {
  const xml = fs.readFileSync(path.join(__dirname, 'fixtures', 'loc-mods-effective-java.xml'), 'utf8');
  const r = Catalogue.modsRecord(xml);
  assert.equal(r.ddc, '005.133');
  assert.match(r.lcc, /^QA76\.73/);
  assert.ok(r.lcsh.some((s) => /Java/.test(s)));
  assert.ok(r.bisac.some((s) => /^COMPUTERS/.test(s)));
  assert.equal(r.author, 'Joshua Bloch');
  assert.equal(r.year, '2018');
  assert.equal(S.sectionOf({ title: 'Effective Java', bisac: r.bisac }).id, 'code');
});
