import { useCallback, useEffect, useRef, useState } from 'react';
import { loadProjectHandle, saveProjectHandle, clearProjectHandle, loadStandaloneDraft, saveStandaloneDraft } from '../utils/indexedDBUtils';

export function useStatePersistence({
  text,
  textRef,
  flushDraft,
  setText,
  debouncedText,
  setDebouncedText,
  activeFileHandle,
  activeFileHandleRef,
  isProjectMode,
  isWindowMode,
  settings,
  projectHandle,
  setProjectHandle,
  setLastSaved,
  showToast,
}) {
  const hasMountedSettingsPersistence = useRef(false);
  const projectRestorePromiseRef = useRef(null);

  const savedStandaloneText = useRef(null);
  const writeQueue = useRef(Promise.resolve());
  const lastQueuedText = useRef(null);
  const hadProject = useRef(false);
  const [draftReady, setDraftReady] = useState(false);

  useEffect(() => {
    if (isWindowMode && new URLSearchParams(window.location.search).has('file')) return;
    let disposed = false;
    const restore = async () => {
      const previousText = textRef.current;
      let previousDraft;
      try {
        previousDraft = await loadStandaloneDraft();
      } catch (error) {
        console.warn('Failed to restore standalone draft from IndexedDB:', error);
      }
      if (disposed) return;
      const saved = previousDraft ?? localStorage.getItem('novel-editor-text') ?? '';
      savedStandaloneText.current = saved;
      if (!activeFileHandleRef.current && saved && flushDraft() && textRef.current === previousText && previousText === '') {
        textRef.current = saved;
        setText(saved);
        setDebouncedText(saved);
        setLastSaved(new Date());
      }
      setDraftReady(true);
    };
    void restore();
    return () => { disposed = true; };
  }, [isWindowMode, activeFileHandleRef, setText, setDebouncedText, setLastSaved, textRef, flushDraft]);

  const commitStandaloneDraft = useCallback((nextText) => {
    if (isWindowMode) return Promise.resolve(false);
    if (hadProject.current && nextText === '') return Promise.resolve(true);
    if (lastQueuedText.current === nextText) return writeQueue.current;
    if (nextText === savedStandaloneText.current && lastQueuedText.current === null) return Promise.resolve(true);
    lastQueuedText.current = nextText;
    const write = writeQueue.current.then(async () => {
      try {
        await saveStandaloneDraft(nextText);
        savedStandaloneText.current = nextText;
        if (!activeFileHandleRef.current) setLastSaved(new Date());
        return true;
      } catch (error) {
        console.error('Failed to save standalone draft:', error);
        showToast('下書きを保存できませんでした。', 'error');
        return false;
      } finally {
        if (writeQueue.current === write) lastQueuedText.current = null;
      }
    });
    writeQueue.current = write;
    return write;
  }, [isWindowMode, activeFileHandleRef, setLastSaved, showToast]);

  useEffect(() => {
    if (isProjectMode || activeFileHandle) {
      hadProject.current = true;
      return;
    }
    if (!draftReady || isWindowMode || text !== debouncedText) return;
    if (hadProject.current && text === '') return;
    hadProject.current = false;
    void commitStandaloneDraft(text);
  }, [draftReady, isWindowMode, activeFileHandle, isProjectMode, text, debouncedText, commitStandaloneDraft]);

  // settings → localStorage
  useEffect(() => {
    // The persisted settings are restored by usePersistentData on mount.
    // Do not overwrite them with React's defaults before that effect can run.
    if (!hasMountedSettingsPersistence.current) {
      hasMountedSettingsPersistence.current = true;
      return;
    }
    const settingsKey = isWindowMode ? 'novel-editor-settings-window' : 'novel-editor-settings';
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  }, [settings, isWindowMode]);

  // theme → body dataset
  useEffect(() => {
    // Apply theme and style to body dataset for clean CSS
    document.body.dataset.colorTheme = settings.colorTheme || 'light';
    const paperStyle = settings.paperStyle || 'plain';
    document.body.dataset.paperStyle = paperStyle === 'grid' ? 'manuscript' : paperStyle;

    // Keep legacy class for dark mode compatibility if needed elsewhere
    if (settings.colorTheme === 'dark' || settings.colorTheme === 'blackboard') {
      document.body.classList.add('dark-mode');
    } else {
      document.body.classList.remove('dark-mode');
    }

    // Clean up old classes
    document.body.classList.remove('theme-blackboard', 'theme-notebook');
  }, [settings.colorTheme, settings.paperStyle]);

  // Load project handle from IndexedDB on mount
  useEffect(() => {
    // React Strict Mode runs effects twice in development. Reuse the first
    // restore promise so the saved project is not loaded twice.
    if (!projectRestorePromiseRef.current) {
      projectRestorePromiseRef.current = (async () => {
        try {
          const savedHandle = await loadProjectHandle();
          if (!savedHandle) return;

          // Electron/Tauri persist a filesystem path. Older NEXUS versions
          // sometimes wrapped it as { handle: path } or { path }. Normalize
          // those records instead of discarding a still-valid project.
          const savedPath = typeof savedHandle === 'string'
            ? savedHandle
            : typeof savedHandle?.handle === 'string'
              ? savedHandle.handle
              : typeof savedHandle?.path === 'string'
                ? savedHandle.path
                : null;
          if (savedPath) {
            setProjectHandle(savedPath);
            if (savedHandle !== savedPath) {
              await saveProjectHandle(savedPath);
            }
            return;
          }

          if (typeof savedHandle.queryPermission !== 'function') {
            console.warn('Discarding unsupported saved project handle.');
            await clearProjectHandle();
            return;
          }

          const permission = await savedHandle.queryPermission({ mode: 'readwrite' });
          if (permission === 'granted') {
            setProjectHandle(savedHandle);
            // The file tree and project mode will be set by the useMaterials hook and its effects
          } else {
            await clearProjectHandle();
          }
        } catch (error) {
          console.error('Failed to load saved project:', error);
          await clearProjectHandle();
        }
      })();
    }
  }, [setProjectHandle]);

  // Save project handle to IndexedDB when it changes
  useEffect(() => {
    if (projectHandle) {
      saveProjectHandle(projectHandle).catch(error => {
        console.error('Failed to save project handle:', error);
      });
    }
  }, [projectHandle]);
  return { commitStandaloneDraft, savedStandaloneText };
}
