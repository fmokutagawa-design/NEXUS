import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditorPages, editEditorPage, editorPageAt } from './editorPages.mjs';

test('original text can be reconstructed from all pages without splitting CRLF or supplementary characters', () => {
  const text = '第一段落\r\n😀第二段落\n' + '補助𠮷文字'.repeat(12);
  const pages = createEditorPages(text, 14);
  assert.equal(pages.map(({ start, end }) => text.slice(start, end)).join(''), text);
  for (const { start, end } of pages) {
    assert.ok(end > start);
    assert.doesNotMatch(text.slice(start, end), /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u);
    assert.notEqual(text.slice(end - 1, end + 1), '\r\n');
  }
});

test('editing one page preserves all other text and rebases later offsets', () => {
  const text = 'あいう\nえおか\nきくけ\n';
  const pages = createEditorPages(text, 4);
  const edited = editEditorPage({ text, pages }, 1, '📖原稿\n');
  assert.equal(edited.text, 'あいう\n📖原稿\nきくけ\n');
  assert.deepEqual(edited.pages, [{ start: 0, end: 4 }, { start: 4, end: 9 }, { start: 9, end: 13 }]);
  assert.equal(editorPageAt(edited.pages, 4), 1);
  assert.equal(editorPageAt(edited.pages, 13), 2);
});

test('an empty page retains valid offsets and full deletion is reversible', () => {
  const text = '第一章\n第二章\n';
  const pages = createEditorPages(text, 4);
  const edited = editEditorPage({ text, pages }, 0, '');
  assert.equal(edited.text, '第二章\n');
  assert.equal(editorPageAt(edited.pages, 0), 1);
  assert.equal(editEditorPage(edited, 0, text.slice(0, 4)).text, text);
});

test('the visible edit preserves raw CRLF and visually identical marks outside the selection', async () => {
  const { editDisplayedText, sourceOffsetForDisplay } = await import('./editorPages.mjs');
  const raw = '—―\r\n行📖';
  const displayed = '︱︱\n行📖';
  assert.equal(editDisplayedText(raw, displayed, '︱\n行📖', 0), '―\r\n行📖');
  assert.equal(editDisplayedText(raw, displayed, '︱\n行📖', 1), '—\r\n行📖');
  assert.equal(editDisplayedText(raw, displayed, '︱︱\n追行📖', 4), '—―\r\n追行📖');
  assert.equal(sourceOffsetForDisplay(raw, 3), 4);
});
