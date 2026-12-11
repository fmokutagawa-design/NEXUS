import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnlinkedMentions } from './linkUtils.js';

const files = (...terms) => terms.map(name => ({ name: name + '.txt' }));
const positions = (text, terms) => findUnlinkedMentions(text, files(...terms))
    .map(({ term, index }) => [term, index]);

test('ignores linked terms and uses UTF-16 offsets for unlinked terms', () => {
    const text = '𠮷😀第一章 [[第一章|序章]] 第一章';
    assert.deepEqual(positions(text, ['第一章', '序章']), [['第一章', 4], ['第一章', 19]]);
});

test('keeps mentions outside a complete bracket pair, including malformed links', () => {
    const text = '[[目印 [[目印]] 目印 [[目印';
    assert.deepEqual(positions(text, ['目印']), [['目印', 2], ['目印', 12], ['目印', 17]]);
});

test('keeps literal filenames, prefers the longest match at the same position, and removes overlaps', () => {
    const text = '朝日と朝日新聞とA+B。A+B';
    assert.deepEqual(positions(text, ['朝日', '朝日新聞', 'A+B', '日新', '朝日', 'と']), [
        ['朝日', 0], ['朝日新聞', 3], ['A+B', 8], ['A+B', 12],
    ]);
});
