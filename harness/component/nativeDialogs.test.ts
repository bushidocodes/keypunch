// New File and Open replace the editor buffer. These tests check that a
// non-empty buffer asks for confirmation first, and an empty one does not.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setEditorContent, setEditorPath } from '../../app/actions/editor';

vi.mock('../../app/index', async () => {
  const { combineReducers, configureStore } = await import('@reduxjs/toolkit');
  const { default: editor } = await import('../../app/reducers/editor');
  const { default: explorer } = await import('../../app/reducers/explorer');
  const { default: config } = await import('../../app/reducers/config');
  const { default: results } = await import('../../app/reducers/results');
  const { default: uiStyle } = await import('../../app/reducers/uiStyle');
  const { default: jobs } = await import('../../app/reducers/jobs');
  const { default: datasets } = await import('../../app/reducers/datasets');
  const rootReducer = combineReducers({
    editor,
    explorer,
    config,
    results,
    uiStyle,
    jobs,
    datasets,
  });
  return {
    store: configureStore({
      reducer: rootReducer,
      middleware: (gDM) =>
        gDM({ immutableCheck: false, serializableCheck: false }),
    }),
  };
});

import { store } from '../../app/index';
import { newFile, openFilePicker } from '../../app/utils/nativeDialogs';

describe('native dialogs', () => {
  beforeEach(() => {
    store.dispatch(setEditorContent(''));
    store.dispatch(setEditorPath(''));
    vi.mocked(window.keypunch.confirm).mockResolvedValue(false);
    vi.mocked(window.keypunch.openFile).mockResolvedValue(null);
  });

  it('opens a file without asking when the editor is empty', async () => {
    vi.mocked(window.keypunch.openFile).mockResolvedValue({
      path: '/tmp/hello.cbl',
      content: 'IDENTIFICATION DIVISION.',
    });
    await openFilePicker();
    expect(window.keypunch.confirm).not.toHaveBeenCalled();
    expect(store.getState().editor.editorContent).toBe(
      'IDENTIFICATION DIVISION.'
    );
    expect(store.getState().editor.editorPath).toBe('/tmp/hello.cbl');
  });

  it('keeps a non-empty buffer when the user cancels Open', async () => {
    store.dispatch(setEditorContent('KEEP ME'));
    store.dispatch(setEditorPath('/tmp/old.cbl'));
    await openFilePicker();
    expect(window.keypunch.confirm).toHaveBeenCalled();
    expect(window.keypunch.openFile).not.toHaveBeenCalled();
    expect(store.getState().editor.editorContent).toBe('KEEP ME');
    expect(store.getState().editor.editorPath).toBe('/tmp/old.cbl');
  });

  it('replaces a non-empty buffer after the user confirms Open', async () => {
    store.dispatch(setEditorContent('OLD'));
    vi.mocked(window.keypunch.confirm).mockResolvedValue(true);
    vi.mocked(window.keypunch.openFile).mockResolvedValue({
      path: '/tmp/new.cbl',
      content: 'NEW',
    });
    await openFilePicker();
    expect(store.getState().editor.editorContent).toBe('NEW');
    expect(store.getState().editor.editorPath).toBe('/tmp/new.cbl');
  });

  it('asks before New File clears a non-empty buffer', async () => {
    store.dispatch(setEditorContent('OLD'));
    store.dispatch(setEditorPath('/tmp/old.cbl'));
    await newFile();
    expect(window.keypunch.confirm).toHaveBeenCalled();
    expect(store.getState().editor.editorContent).toBe('OLD');
    expect(store.getState().editor.editorPath).toBe('/tmp/old.cbl');

    vi.mocked(window.keypunch.confirm).mockResolvedValue(true);
    await newFile();
    expect(store.getState().editor.editorContent).toBe('');
    expect(store.getState().editor.editorPath).toBe('');
  });
});
