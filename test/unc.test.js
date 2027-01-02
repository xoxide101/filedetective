'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fromUnc, toUnc } = require('../server/server.js');
test('Windows network paths map to the NAS server paths and back', () => {
  const env = { FILECRAFT_UNC_BASE: '/share', FILECRAFT_UNC_HOST: 'NAS' };
  assert.strictEqual(fromUnc('\\\\NAS\\web\\craft\\data_files\\eBooks', env), '/share/web/craft/data_files/eBooks');
  assert.strictEqual(fromUnc('//NAS/Public/Books', env), '/share/Public/Books');
  assert.strictEqual(fromUnc('/files/eBooks', env), '/files/eBooks');
  assert.strictEqual(fromUnc('\\\\host\\share', {}), '\\\\host\\share');
  assert.strictEqual(toUnc('/share/Web/craft', env), '\\\\NAS\\Web\\craft');
  assert.strictEqual(toUnc('/files/x', env), '');
});
