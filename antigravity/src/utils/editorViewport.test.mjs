import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentOffsetForViewport, documentViewportAt, readViewport, scrollViewport } from './editorViewport.mjs';

const pages = [{ start: 0, end: 4 }, { start: 4, end: 14 }, { start: 14, end: 17 }];

test('the entire-document bar reaches exact endpoints and chooses unequal pages by text offsets', () => {
  assert.deepEqual(documentViewportAt(pages, -1), { index: 0, progress: 0 });
  assert.deepEqual(documentViewportAt(pages, 4), { index: 1, progress: 0 });
  assert.deepEqual(documentViewportAt(pages, 17), { index: 2, progress: 1 });
  assert.deepEqual(documentViewportAt(pages, 99), { index: 2, progress: 1 });

  for (let offset = 0; offset <= 17; offset++) {
    const viewport = documentViewportAt(pages, offset);
    assert.equal(documentOffsetForViewport(pages, viewport.index, viewport.progress), offset);
  }
  assert.equal(documentOffsetForViewport(pages, 1, 1), 13, 'a local end does not skip the following page');
});

test('vertical writing scrolls from the right using negative offsets and horizontal writing scrolls down', () => {
  const container = {
    scrollLeft: 0, scrollTop: 0, scrollWidth: 3000, clientWidth: 1000, scrollHeight: 1800, clientHeight: 600,
  };
  scrollViewport(container, true, 1);
  assert.equal(container.scrollLeft, -2000);
  assert.deepEqual(readViewport(container, true), { progress: 1, distance: 2000 });
  scrollViewport(container, true, 0);
  assert.equal(container.scrollLeft, 0);
  scrollViewport(container, false, 0.5);
  assert.equal(container.scrollTop, 600);
  assert.deepEqual(readViewport(container, false), { progress: 0.5, distance: 1200 });
  assert.deepEqual(readViewport({ ...container, scrollWidth: 1000 }, true), { progress: 0, distance: 0 });
});
