import { editorPageAt } from './editorPages.mjs';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// At a boundary, a bar offset names the next range. Keep the preceding
// range's local end distinct so scrolling cannot advance the range by itself.
function viewportSpan(pages, index) {
  const { start, end } = pages[index];
  return Math.max(0, end - start - (index < pages.length - 1 ? 1 : 0));
}

export function documentViewportAt(pages, offset) {
  const position = clamp(offset, 0, pages.at(-1).end);
  const index = editorPageAt(pages, position);
  const span = viewportSpan(pages, index);
  return { index, progress: span ? (position - pages[index].start) / span : 0 };
}

export function documentOffsetForViewport(pages, index, progress) {
  return pages[index].start + Math.round(viewportSpan(pages, index) * clamp(progress, 0, 1));
}

function scrollDistance(element, vertical) {
  return Math.max(0, vertical
    ? element.scrollWidth - element.clientWidth
    : element.scrollHeight - element.clientHeight);
}

export function readViewport(element, vertical) {
  const distance = scrollDistance(element, vertical);
  const offset = vertical ? -element.scrollLeft : element.scrollTop;
  return { progress: distance ? clamp(offset / distance, 0, 1) : 0, distance };
}

export function scrollViewport(element, vertical, progress) {
  const offset = scrollDistance(element, vertical) * clamp(progress, 0, 1);
  if (vertical) element.scrollLeft = offset ? -offset : 0;
  else element.scrollTop = offset;
}
