import assert from 'node:assert/strict';
import test from 'node:test';
import { extractFirstUrl, validateVideo } from '../web/src/components/remake/adapt-input.ts';
import { zh } from '../web/src/i18n/zh.ts';
import { en } from '../web/src/i18n/en.ts';

test('extract a video link from share text and ignore surrounding punctuation', () => {
  assert.equal(extractFirstUrl('分享【https://example.org/v?id=7】。'), 'https://example.org/v?id=7');
  assert.equal(extractFirstUrl('missing scheme'), null);
  assert.equal(extractFirstUrl('https://'), null);
  assert.equal(extractFirstUrl('https://example.org/' + 'a'.repeat(8000)), null);
});

test('validate the uploaded file before hashing or submission', () => {
  const limit = 500 * 1024 * 1024;
  for (const ext of ['MP4', 'mov', 'm4v', 'webm', 'mkv']) {
    assert.equal(validateVideo({ name: 'clip.' + ext, size: limit }), null);
  }
  assert.equal(validateVideo({ name: 'clip.mp4', size: limit + 1 }), 'tooLarge');
  assert.equal(validateVideo({ name: 'clip.mov', size: 0 }), 'emptyFile');
  assert.equal(validateVideo({ name: 'clip.mp4.pdf', size: 1 }), 'invalidFile');
});

test('both studio locales offer the same fields and interpolation parameters', () => {
  const placeholders = (copy: object) => JSON.stringify(copy).match(/\{\w+\}/g)?.sort();
  const source = zh.remake.studio;
  const translation = en.remake.studio;
  assert.deepEqual(Object.keys(translation).sort(), Object.keys(source).sort());
  assert.deepEqual(Object.keys(translation.kind).sort(), Object.keys(source.kind).sort());
  for (const key of Object.keys(source) as Array<keyof typeof source>) {
    assert.deepEqual(placeholders({ text: translation[key] }), placeholders({ text: source[key] }), key);
  }
});
