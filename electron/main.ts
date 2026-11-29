// Keypunch main process.
//
// Owns everything that needs Node: the BrowserWindow, the native application
// menu, all filesystem access (open/save dialogs + fs), and the IPC bridge to
// the FTP/JES client in jes.ts. The renderer is locked down
// (contextIsolation:true, nodeIntegration:false) and reaches main only through
// the `window.keypunch` API defined in preload.ts over IPC.

import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  shell,
} from 'electron';
import { readFile, writeFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  ConfirmOptions,
  FtpConfig,
  MenuChannel,
  OpenFileResult,
} from '../app/keypunch';
import { JES } from './jes';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;

const jes = new JES();

// --------------------------------------------------------------------------
// IPC handlers
// --------------------------------------------------------------------------
function registerIpc(): void {
  // Serial queue — ensures only one FTP operation runs at a time.
  // Concurrent IPC calls queue behind the current operation instead of
  // interleaving their commands on the shared PromiseFtp connection.
  // Each fn runs after the previous one completes (or fails — errors in one
  // operation do not block the queue from draining).
  let _ftpQueue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    // Absorb the ticket's own rejection on _ftpQueue so the chain stays live.
    const ticket = _ftpQueue.then(fn, fn);
    _ftpQueue = ticket.then(
      () => {},
      () => {}
    );
    return ticket;
  }

  // --- file dialogs + fs ---
  ipcMain.handle('file:open', async (): Promise<OpenFileResult | null> => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile', 'createDirectory', 'showHiddenFiles'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const filePath = result.filePaths[0]!; // length checked above
    const content = await readFile(filePath, 'utf8');
    return { path: filePath, content };
  });

  ipcMain.handle(
    'file:save',
    async (
      _evt: IpcMainInvokeEvent,
      content: string,
      currentPath: string | null,
      overwrite: boolean
    ): Promise<string | null> => {
      if (overwrite && currentPath) {
        await writeFile(currentPath, content);
        return currentPath;
      }
      const result = await dialog.showSaveDialog(mainWindow!, {});
      if (result.canceled || !result.filePath) return null;
      await writeFile(result.filePath, content);
      return result.filePath;
    }
  );

  ipcMain.handle('dialog:confirmSubmit', async (): Promise<boolean> => {
    const result = await dialog.showMessageBox(mainWindow!, {
      type: 'question',
      buttons: ['Cancel', 'Submit'],
      defaultId: 0,
      title: 'Confirm Job Submission',
      message: 'Are you sure that you want to submit your batch job?',
      noLink: true,
    });
    return result.response === 1;
  });

  ipcMain.handle(
    'dialog:confirm',
    async (
      _evt: IpcMainInvokeEvent,
      opts: ConfirmOptions
    ): Promise<boolean> => {
      const result = await dialog.showMessageBox(mainWindow!, {
        type: 'question',
        buttons: opts.buttons || ['Cancel', 'OK'],
        defaultId: 0,
        title: opts.title || 'Confirm',
        message: opts.message || '',
        noLink: true,
      });
      return result.response === 1;
    }
  );

  // --- JES / FTP — all wrapped through the serial queue ---

  // setCredentials is synchronous on the main side and does not touch the FTP
  // connection, so it runs outside the queue.  This also avoids a deadlock if
  // the renderer calls setCredentials while another operation is queued.
  ipcMain.handle(
    'jes:setCredentials',
    (_evt: IpcMainInvokeEvent, username: string, password: string) =>
      jes.setCredentials(username, password)
  );

  ipcMain.handle('jes:connect', (_evt: IpcMainInvokeEvent, config: FtpConfig) =>
    enqueue(() => jes.connect(config))
  );

  ipcMain.handle('jes:disconnect', () => enqueue(() => jes.disconnect()));

  ipcMain.handle(
    'jes:pollJobs',
    (_evt: IpcMainInvokeEvent, config: FtpConfig) =>
      enqueue(() => jes.pollJobs(config))
  );

  ipcMain.handle(
    'jes:submitJob',
    (_evt: IpcMainInvokeEvent, config: FtpConfig, content: string) =>
      enqueue(() => jes.submitJob(config, content))
  );

  ipcMain.handle(
    'jes:retrieveJob',
    (_evt: IpcMainInvokeEvent, config: FtpConfig, jobID: string) =>
      enqueue(() => jes.retrieveJob(config, jobID))
  );

  ipcMain.handle(
    'jes:deleteJob',
    (_evt: IpcMainInvokeEvent, config: FtpConfig, jobID: string) =>
      enqueue(() => jes.deleteJob(config, jobID))
  );

  ipcMain.handle(
    'jes:listDatasets',
    (_evt: IpcMainInvokeEvent, config: FtpConfig) =>
      enqueue(() => jes.listDatasets(config))
  );

  ipcMain.handle(
    'jes:listMembers',
    (_evt: IpcMainInvokeEvent, config: FtpConfig, dsname: string) =>
      enqueue(() => jes.listMembers(config, dsname))
  );

  ipcMain.handle(
    'jes:retrieveMember',
    (
      _evt: IpcMainInvokeEvent,
      config: FtpConfig,
      dsname: string,
      member: string
    ) => enqueue(() => jes.retrieveMember(config, dsname, member))
  );

  ipcMain.handle(
    'jes:listDatasetsWithMembers',
    (_evt: IpcMainInvokeEvent, config: FtpConfig) =>
      enqueue(() => jes.listDatasetsWithMembers(config))
  );
}

// --------------------------------------------------------------------------
// Native application menu. Menu clicks that drive editor actions send IPC to
// the renderer ('menu' channel); the Kill FTP item calls main directly.
// --------------------------------------------------------------------------
function sendMenu(channel: MenuChannel): void {
  if (mainWindow) mainWindow.webContents.send('menu', channel);
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New File',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenu('file:new'),
        },
        { type: 'separator' },
        {
          label: 'Open File',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenu('file:open'),
        },
        { type: 'separator' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenu('file:save'),
        },
        {
          label: 'Save As',
          accelerator: 'Shift+CmdOrCtrl+S',
          click: () => sendMenu('file:saveAs'),
        },
        { type: 'separator' },
        { role: 'minimize' },
        {
          label: 'Close Window',
          role: 'close',
          accelerator: 'Shift+CmdOrCtrl+W',
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'View on GitHub',
          click: () =>
            shell.openExternal('https://github.com/bushidocodes/keypunch'),
        },
        {
          // The renderer's 'kill-ftp' handler calls window.keypunch.jes.disconnect()
          // (-> jes.disconnect() here) and clears the status indicators, so we just
          // forward the event rather than disconnecting twice.
          label: 'Kill FTP',
          click: () => sendMenu('kill-ftp'),
        },
      ],
    },
  ];

  if (process.platform === 'darwin') {
    template.unshift({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services', submenu: [] },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
    // Add the macOS Speech submenu to the Edit menu. Find it by label rather
    // than index: the unshift above shifted every position, and the previous
    // hardcoded index (template[1]) pointed Speech at the File menu by mistake.
    const editMenu = template.find((item) => item.label === 'Edit');
    if (editMenu) {
      (editMenu.submenu as MenuItemConstructorOptions[]).push(
        { type: 'separator' },
        {
          label: 'Speech',
          submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }],
        }
      );
    }
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --------------------------------------------------------------------------
// Window / app lifecycle
// --------------------------------------------------------------------------
function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: 'Keypunch',
    show: false,
    width: 1024,
    height: 728,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // electron-vite injects ELECTRON_RENDERER_URL in dev; in production load the
  // built renderer HTML.
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow!.show();
    mainWindow!.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.whenReady().then(() => {
  registerIpc();
  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
