const { contextBridge, ipcRenderer } = require('electron');

// Only the setup screen uses these. The crew UI itself is a normal web page.
contextBridge.exposeInMainWorld('spritecrew', {
  connect: (url) => ipcRenderer.invoke('crew:connect', url),
  runLocal: () => ipcRenderer.invoke('crew:local'),
  desktop: true,
});
