const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('dayflock', {
  hello: () => ipcRenderer.invoke('hello'),
  send: (channel, data) => ipcRenderer.send('ui', channel, data),
  /** Asks for something and waits for it. Trouble comes back as an error with words for the person. */
  ask: async (what, data) => {
    const { value, error } = await ipcRenderer.invoke('ask', what, data);
    if (error) throw new Error(error);
    return value;
  },
  pathOf: (file) => webUtils.getPathForFile(file),
  on: (handler) => ipcRenderer.on('app', (_event, channel, data) => handler(channel, data)),
});
