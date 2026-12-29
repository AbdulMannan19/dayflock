const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dayflock', {
  hello: () => ipcRenderer.invoke('hello'),
  send: (channel, data) => ipcRenderer.send('ui', channel, data),
  on: (handler) => ipcRenderer.on('app', (_event, channel, data) => handler(channel, data)),
});
