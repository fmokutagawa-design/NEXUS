import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import Editor from './Editor';
import UiIcon from './UiIcon';
import { useUndoHistory } from '../hooks/useUndoHistory';
import { createEditorPages, editorPageAt, editEditorPage, EDITOR_PAGE_SIZE, PAGED_EDITOR_THRESHOLD } from '../utils/editorPages.mjs';
import { documentOffsetForViewport, documentViewportAt } from '../utils/editorViewport.mjs';
import './ManuscriptEditor.css';

const singlePage = text => [{ start: 0, end: text.length }];

// The visible Editor owns native input and IME. The outer document always
// owns the complete text, including when a search or correction jumps pages.
const ManuscriptEditor = forwardRef(function ManuscriptEditor({
  value, fileId, onChange, onCursorStats, corrections, ghostText, ...editorProps
}, ref) {
  const child = useRef(null);
  const [eligible, setEligible] = useState(value.length >= PAGED_EDITOR_THRESHOLD);
  const [view, setView] = useState(() => ({ index: 0, id: 0, paged: eligible, value: eligible
    ? value.slice(0, createEditorPages(value)[0].end)
    : value }));
  const activeId = useRef(0);
  const cursor = useRef(0);
  const pendingSelection = useRef(null);
  const pendingViewport = useRef(null);
  const scrollBar = useRef(null);
  const dragPointer = useRef(null);
  const seekFrame = useRef(0);
  const seekOffset = useRef(0);
  const readingPosition = useRef(0);
  const publications = useRef([]);
  const currentDocument = useRef(null);
  if (!currentDocument.current) {
    currentDocument.current = { text: value, pages: eligible ? createEditorPages(value) : singlePage(value) };
  }
  const visible = useRef(view);
  const [, refreshNavigation] = useState({});
  const { undo, redo, pushHistory, initHistory, pendingCursor } = useUndoHistory((text) => {
    const position = Math.min(pendingCursor.current ?? cursor.current, text.length);
    pendingCursor.current = null;
    changeDocument(text, position, visible.current.paged);
    publish();
  });

  useEffect(() => { initHistory(value); }, []); // The App keys this component by file.

  function showPage(index, paged, start, end = start, viewport = null) {
    const document = currentDocument.current;
    const range = paged ? document.pages[index] : singlePage(document.text)[0];
    const next = {
      index, paged, id: ++activeId.current,
      value: document.text.slice(range.start, range.end),
    };
    pendingSelection.current = start == null || viewport !== null
      ? null : { start: start - range.start, end: end - range.start };
    pendingViewport.current = viewport && { id: next.id, ...viewport };
    readingPosition.current = start ?? range.start;
    visible.current = next;
    setView(next);
  }

  function changeDocument(text, offset, paged) {
    cursor.current = Math.max(0, offset);
    const pages = createEditorPages(text);
    currentDocument.current = { text, pages };
    showPage(paged ? editorPageAt(pages, cursor.current) : 0, paged, cursor.current);
  }

  function publish() {
    const text = currentDocument.current.text;
    publications.current = [...publications.current.slice(-7), text];
    onChange(text);
  }

  // The App returns its debounced editor projection after our change.
  // Older echoes cannot replace a newer draft in the currently visible page.
  useLayoutEffect(() => {
    const acknowledged = publications.current.indexOf(value);
    if (acknowledged !== -1) publications.current.splice(0, acknowledged + 1);
    if (!eligible && value.length >= PAGED_EDITOR_THRESHOLD) {
      setEligible(true);
      changeDocument(currentDocument.current.text === value || acknowledged !== -1
        ? currentDocument.current.text : value, cursor.current, true);
    } else if (acknowledged === -1 && value !== currentDocument.current.text) {
      if (eligible) {
        changeDocument(value, Math.min(cursor.current, value.length), visible.current.paged);
      } else {
        currentDocument.current = { text: value, pages: singlePage(value) };
      }
    }
  }, [value, eligible]);

  useLayoutEffect(() => {
    if (view.paged && dragPointer.current === null) updateScrollBar(readingPosition.current, view.index);
  }, [view.id, view.paged, currentDocument.current.text.length]);

  useEffect(() => {
    const id = view.id;
    const frame = requestAnimationFrame(() => {
      if (id !== activeId.current) return;
      const viewport = pendingViewport.current;
      const selection = pendingSelection.current;
      pendingViewport.current = null;
      pendingSelection.current = null;
      if (viewport?.id === id) child.current?.scrollDocumentRange(viewport);
      else if (selection) child.current?.jumpToPosition(selection.start, selection.end);
    });
    return () => cancelAnimationFrame(frame);
  }, [view.id]);

  useEffect(() => () => cancelAnimationFrame(seekFrame.current), []);

  function acceptDraft(content, localCursor) {
    if (view.id !== activeId.current) return;
    const document = currentDocument.current;
    const start = view.paged ? document.pages[view.index].start : 0;
    if (localCursor != null) cursor.current = start + localCursor;
    const next = view.paged ? editEditorPage(document, view.index, content) : {
      text: content, pages: singlePage(content),
    };
    if (next.text === document.text) return;
    pushHistory(document.text, next.text, cursor.current);
    currentDocument.current = next;
  }

  function publishPage(content) {
    if (view.id !== activeId.current) return;
    acceptDraft(content);
    publish();
    if (view.paged) {
      const page = currentDocument.current.pages[view.index];
      if (page.end - page.start > EDITOR_PAGE_SIZE * 2) {
        changeDocument(currentDocument.current.text, cursor.current, true);
      } else {
        refreshNavigation({});
      }
    }
  }

  function flush() {
    return child.current?.flushPendingDraft() !== false;
  }

  function changePage(index) {
    if (!flush()) return;
    const target = currentDocument.current.pages[index];
    if (target) showPage(index, true, target.start);
  }

  function updateScrollBar(offset, index) {
    readingPosition.current = offset;
    const bar = scrollBar.current;
    if (!bar) return;
    bar.value = String(offset);
    bar.setAttribute('aria-valuetext', `第${index + 1}範囲／全${currentDocument.current.pages.length}範囲`);
  }

  function seekDocument(offset) {
    if (!visible.current.paged || !flush()) {
      updateScrollBar(readingPosition.current, visible.current.index);
      return false;
    }
    const document = currentDocument.current;
    const position = Math.min(document.text.length, Math.max(0, offset));
    const { index, progress } = documentViewportAt(document.pages, position);
    const viewport = { progress, offset: position - document.pages[index].start };
    cursor.current = position;
    const current = visible.current;
    if (index !== current.index) {
      showPage(index, true, position, position, viewport);
    } else if (pendingViewport.current?.id === current.id) {
      pendingViewport.current = { id: current.id, ...viewport };
    } else {
      child.current?.scrollDocumentRange(viewport);
    }
    updateScrollBar(position, index);
    return true;
  }

  function queueSeek(offset) {
    seekOffset.current = offset;
    if (seekFrame.current) return;
    seekFrame.current = requestAnimationFrame(() => {
      seekFrame.current = 0;
      seekDocument(seekOffset.current);
    });
  }

  function reportViewport({ progress, distance }) {
    if (view.id !== activeId.current || pendingViewport.current || !distance) return;
    if (dragPointer.current !== null || seekFrame.current) return;
    const { pages } = currentDocument.current;
    updateScrollBar(documentOffsetForViewport(pages, view.index, progress), view.index);
  }

  function continueAtBoundary(direction) {
    if (view.id !== activeId.current || pendingViewport.current || !flush()) return false;
    const document = currentDocument.current;
    const index = visible.current.index + direction;
    if (!document.pages[index]) return false;
    const progress = direction > 0 ? 0 : 1;
    const position = documentOffsetForViewport(document.pages, index, progress);
    cursor.current = position;
    showPage(index, true, position, position, { progress });
    return true;
  }

  function moveScrollPointer(event) {
    if (dragPointer.current !== event.pointerId) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const factor = Math.min(1, Math.max(0, (event.clientX - left) / width));
    const progress = editorProps.settings.isVertical ? 1 - factor : factor;
    queueSeek(Math.round(progress * currentDocument.current.text.length));
  }

  function startScrollPointer(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    dragPointer.current = event.pointerId;
    moveScrollPointer(event);
  }

  function stopScrollPointer(event) {
    if (dragPointer.current !== event.pointerId) return;
    moveScrollPointer(event);
    dragPointer.current = null;
  }

  function scrollBarKeyDown(event) {
    const { key } = event;
    const step = Math.round(EDITOR_PAGE_SIZE / 20);
    const right = editorProps.settings.isVertical ? -step : step;
    const delta = { ArrowRight: right, ArrowLeft: -right, ArrowDown: step, ArrowUp: -step,
      PageDown: EDITOR_PAGE_SIZE, PageUp: -EDITOR_PAGE_SIZE }[key];
    if (delta == null && key !== 'Home' && key !== 'End') return;
    event.preventDefault();
    const position = key === 'Home' ? 0 : key === 'End'
      ? currentDocument.current.text.length : Number(event.currentTarget.value) + delta;
    queueSeek(position);
  }

  function togglePaging() {
    if (!flush()) return;
    const { text } = currentDocument.current;
    changeDocument(text, visible.current.paged ? readingPosition.current : cursor.current, !visible.current.paged);
  }

  function jump(start, end = start) {
    if (!eligible) return child.current?.jumpToPosition(start, end);
    if (!flush()) return;
    const document = currentDocument.current;
    const oldView = visible.current;
    if (!oldView.paged) return child.current?.jumpToPosition(start, end);
    const index = editorPageAt(document.pages, start);
    const range = document.pages[index];
    if (end > range.end) {
      // A native selection spanning several pages is still a full-document selection.
      showPage(0, false, start, end);
    } else if (index === oldView.index) {
      child.current?.jumpToPosition(start - range.start, end - range.start);
    } else {
      showPage(index, true, start, end);
    }
  }

  useImperativeHandle(ref, () => ({
    focus: () => child.current?.focus(),
    flushPendingDraft: flush,
    get clipboardHistory() { return child.current?.clipboardHistory; },
    getCursorPosition: () => cursor.current,
    setCursorPosition: jump,
    jumpToIndex: jump,
    jumpToPosition: jump,
    insertText: text => child.current?.insertText(text),
    insertRuby: () => child.current?.insertRuby(),
    insertLink: () => child.current?.insertLink(),
    pasteFromHistory: text => child.current?.pasteFromHistory(text),
  }));

  function handleDocumentShortcut(event) {
    if (!eligible || !((event.metaKey || event.ctrlKey) && !event.altKey)) return false;
    const key = event.key.toLowerCase();
    const isStartShortcut = key === 'home' || (event.metaKey && key === 'arrowup');
    const isEndShortcut = key === 'end' || (event.metaKey && key === 'arrowdown');
    if (visible.current.paged && (isStartShortcut || isEndShortcut)) {
      event.preventDefault();
      const destination = isStartShortcut ? 0 : currentDocument.current.text.length;
      if (event.shiftKey) {
        jump(Math.min(cursor.current, destination), Math.max(cursor.current, destination));
      } else {
        jump(destination);
      }
      return true;
    }
    if (key === 'a' && visible.current.paged) {
      event.preventDefault();
      if (flush()) showPage(0, false, 0, currentDocument.current.text.length);
      return true;
    }
    if (key === 'z') {
      event.preventDefault();
      if (flush()) {
        if (event.shiftKey) redo();
        else undo();
      }
      return true;
    }
    return false;
  }

  const document = currentDocument.current;
  const range = view.paged ? document.pages[view.index] : singlePage(document.text)[0];
  const pageCorrections = view.paged && corrections?.length ? corrections.flatMap(correction => {
    const { original } = correction;
    if (!original || typeof original !== 'string') return [];
    const start = Number.isInteger(correction.start) ? correction.start : document.text.indexOf(original);
    const end = start + original.length;
    if (start < range.start || end > range.end || document.text.slice(start, end) !== original) return [];
    return [{ ...correction, start: start - range.start, end: end - range.start }];
  }) : corrections;
  return (
    <div className={`manuscript-editor${view.paged ? ' is-paged' : ''}`}>
      {eligible && (
        <div className="manuscript-editor-toolbar" aria-label="長文の編集範囲">
          {view.paged && (
            <>
              <button type="button" onClick={() => changePage(view.index - 1)} disabled={view.index === 0}>
                <UiIcon name="arrow-left" /> 前の範囲
              </button>
              <select aria-label="編集範囲" value={view.index} onChange={event => changePage(Number(event.target.value))}>
                {document.pages.map((page, index) => (
                  <option key={index} value={index}>
                    {index + 1}/{document.pages.length}（{(page.start + 1).toLocaleString()}〜{page.end.toLocaleString()}文字）
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => changePage(view.index + 1)} disabled={view.index === document.pages.length - 1}>
                次の範囲 <UiIcon name="arrow-right" />
              </button>
            </>
          )}
          <button type="button" onClick={togglePaging}>{view.paged ? '全文を表示' : '範囲を分けて編集'}</button>
        </div>
      )}
      <Editor
        {...editorProps}
        ref={child}
        fileId={`${fileId}:${view.id}`}
        value={eligible ? view.value : value}
        paged={view.paged}
        onChange={publishPage}
        onDraftChange={acceptDraft}
        onViewportScroll={view.paged ? reportViewport : undefined}
        onViewportBoundary={view.paged ? continueAtBoundary : undefined}
        onDocumentShortcut={handleDocumentShortcut}
        onCursorStats={({ start, end }) => {
          if (view.id !== activeId.current) return;
          cursor.current = range.start + start;
          onCursorStats?.({ start: range.start + start, end: range.start + end, total: currentDocument.current.text.length });
        }}
        corrections={pageCorrections}
        ghostText={view.paged && view.index < document.pages.length - 1 ? '' : ghostText}
      />
      {view.paged && (
        <div className="manuscript-editor-scroll" dir={editorProps.settings.isVertical ? 'rtl' : 'ltr'}>
          <button type="button" onClick={() => queueSeek(0)}>文頭</button>
          <input
            ref={scrollBar}
            type="range"
            aria-label="原稿全体をスクロール"
            min="0"
            max={Math.max(1, document.text.length)}
            defaultValue="0"
            onChange={event => queueSeek(Number(event.currentTarget.value))}
            onPointerDown={startScrollPointer}
            onPointerMove={moveScrollPointer}
            onPointerUp={stopScrollPointer}
            onLostPointerCapture={() => { dragPointer.current = null; }}
            onKeyDown={scrollBarKeyDown}
          />
          <button type="button" onClick={() => queueSeek(currentDocument.current.text.length)}>文末</button>
        </div>
      )}
    </div>
  );
});

export default ManuscriptEditor;
