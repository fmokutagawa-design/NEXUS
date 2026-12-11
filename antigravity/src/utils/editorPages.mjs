// Pages are display-only ranges in the original UTF-16 document.
export const EDITOR_PAGE_SIZE = 12_000;
export const PAGED_EDITOR_THRESHOLD = 64_000;

export function createEditorPages(text, pageSize = EDITOR_PAGE_SIZE) {
  const pages = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + pageSize, text.length);
    if (end < text.length) {
      const newline = text.lastIndexOf('\n', end - 1);
      if (newline >= start + pageSize / 2) {
        end = newline + 1;
      } else if (
        (text[end - 1] === '\r' && text[end] === '\n') ||
        (text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff
          && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff)
      ) {
        end++;
      }
    }
    pages.push({ start, end });
    start = end;
  }
  return pages.length ? pages : [{ start: 0, end: 0 }];
}

export function editorPageAt(pages, offset) {
  const next = pages.findIndex(page => offset < page.end);
  return next === -1 ? pages.length - 1 : next;
}

export function editEditorPage(document, index, content) {
  const { text, pages } = document;
  const { start, end } = pages[index];
  if (text.slice(start, end) === content) return document;
  const delta = content.length - (end - start);
  return {
    text: text.slice(0, start) + content + text.slice(end),
    pages: pages.map((page, i) => {
      if (i < index) return page;
      return { start: i === index ? start : page.start + delta, end: page.end + delta };
    }),
  };
}

export function sourceOffsetForDisplay(text, offset) {
  if (!text.includes('\r')) return offset;
  let source = 0;
  for (let displayed = 0; displayed < offset && source < text.length; displayed++, source++) {
    if (text[source] === '\r' && text[source + 1] === '\n') source++;
  }
  return source;
}

export function editDisplayedText(source, before, after, cursor) {
  if (before === after) return source;
  // Use the browser's caret to disambiguate deletion between identical glyphs.
  let suffix = 0;
  const maxSuffix = Math.min(before.length, after.length - cursor);
  while (suffix < maxSuffix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++;
  let prefix = 0;
  const maxPrefix = Math.min(before.length, after.length) - suffix;
  while (prefix < maxPrefix && before[prefix] === after[prefix]) prefix++;

  const start = sourceOffsetForDisplay(source, prefix);
  const end = sourceOffsetForDisplay(source, before.length - suffix);
  let inserted = after.slice(prefix, after.length - suffix);
  if (source.includes('\r\n')) inserted = inserted.replaceAll('\n', '\r\n');
  return source.slice(0, start) + inserted + source.slice(end);
}
