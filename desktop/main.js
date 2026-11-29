// Spritecrew desktop: the agents live on Fly Sprites; this window is just how you talk to them.
// First launch asks where your crew lives: paste the link `npm run deploy` printed (home Sprite),
// or run a local crew from this checkout.
const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = () => path.join(app.getPath('userData'), 'config.json');
const readConfig = () => {
  try {
    return JSON.parse(fs.readFileSync(CONFIG(), 'utf8'));
  } catch {
    return {};
  }
};
const writeConfig = (c) => fs.writeFileSync(CONFIG(), JSON.stringify(c, null, 2), { mode: 0o600 });

let win;
let localServer;

function isCrewLink(u) {
  try {
    const x = new URL(u);
    return ['https:', 'http:'].includes(x.protocol) && x.searchParams.get('token');
  } catch {
    return false;
  }
}

async function startLocal() {
  const root = path.join(__dirname, '..');
  const token = randomBytes(18).toString('base64url');
  const port = 8787;
  localServer = spawn(process.execPath, [path.join(root, 'server', 'src', 'index.js')], {
    cwd: root,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      CREW_MODE: process.env.CREW_MODE || 'local',
      PORT: String(port),
      CREW_AUTH_TOKEN: token,
      HOST: '127.0.0.1',
    },
    stdio: 'inherit',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/config?token=${token}`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return `http://127.0.0.1:${port}/?token=${token}`;
}

async function open() {
  const cfg = readConfig();
  const url = process.env.CREW_URL || (cfg.mode === 'remote' ? cfg.url : cfg.mode === 'local' ? await startLocal() : null);
  if (url) return win.loadURL(url);
  win.loadFile(path.join(__dirname, 'setup.html'));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    backgroundColor: '#14110f',
    title: 'Spritecrew',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Links (e.g. "View on github.com") open in the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const here = win.webContents.getURL();
    if (here.startsWith('file:') || new URL(url).origin === new URL(here).origin) return;
    e.preventDefault();
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
  open();
}

ipcMain.handle('crew:connect', async (_e, url) => {
  if (!isCrewLink(url)) return { error: "That doesn't look like a Spritecrew link. It should end with ?token=..." };
  writeConfig({ mode: 'remote', url });
  await win.loadURL(url);
  return { ok: true };
});
ipcMain.handle('crew:local', async () => {
  writeConfig({ mode: 'local' });
  await win.loadURL(await startLocal());
  return { ok: true };
});

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'Crew',
      submenu: [
        {
          label: 'Change Where My Crew Lives…',
          click: async () => {
            const { response } = await dialog.showMessageBox(win, {
              type: 'question',
              buttons: ['Change', 'Cancel'],
              message: 'Forget the current crew link and choose again?',
            });
            if (response === 0) {
              writeConfig({});
              localServer?.kill();
              localServer = null;
              open();
            }
          },
        },
        { type: 'separator' },
        { role: 'reload' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.setName('Spritecrew');
app.whenReady().then(() => {
  buildMenu();
  createWindow();
});
app.on('activate', () => {
  if (!BrowserWindow.getAllWindows().length) createWindow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => localServer?.kill());
