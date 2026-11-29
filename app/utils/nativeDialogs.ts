// File-system / dialog helpers. All actual fs + dialog work now happens in the
// MAIN process behind `window.keypunch.openFile` / `window.keypunch.saveFile`;
// this module just calls those and dispatches the results into redux.

import { setEditorContent, setEditorPath } from '../actions/editor';
import { store } from '../index';
import jes from './jesFtp';

// New File and Open replace the buffer immediately. Ask first when it
// already holds something, using the same confirm dialog as job actions.
async function confirmReplaceBuffer(): Promise<boolean> {
  const content = store.getState().editor.editorContent;
  if (!content) return true;
  return window.keypunch.confirm({
    buttons: ['Cancel', 'Replace'],
    title: 'Replace editor contents',
    message:
      'The editor is not empty. Replacing it will discard the current buffer.',
  });
}

export async function openFilePicker(): Promise<void> {
  if (!(await confirmReplaceBuffer())) return;
  const result = await window.keypunch.openFile();
  if (result) {
    store.dispatch(setEditorContent(result.content));
    store.dispatch(setEditorPath(result.path));
  }
}

export async function newFile(): Promise<void> {
  if (!(await confirmReplaceBuffer())) return;
  store.dispatch(setEditorContent(''));
  store.dispatch(setEditorPath(''));
}

export async function saveFile(overwrite = false): Promise<void> {
  const currentPath = store.getState().editor.editorPath;
  const editorContent = store.getState().editor.editorContent;
  const savedPath = await window.keypunch.saveFile(
    editorContent,
    currentPath,
    overwrite
  );
  if (savedPath) {
    store.dispatch(setEditorPath(savedPath));
  }
}

export async function testConnectivity(): Promise<void> {
  await jes.connect();
  if (!store.getState().results.isConnected) return;
  await new Promise<void>((r) => window.setTimeout(r, 1500));
  await jes.disconnect();
}
