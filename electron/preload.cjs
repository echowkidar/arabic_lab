const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getDesktopSources: (opts) => ipcRenderer.invoke('DESKTOP_CAPTURER_GET_SOURCES', opts),
  getAutoStart: () => ipcRenderer.invoke('GET_AUTO_START'),
  setAutoStart: (enable) => ipcRenderer.invoke('SET_AUTO_START', enable),
  getAppVersion: () => ipcRenderer.invoke('GET_APP_VERSION'),
  // Call popup support (v1.7+)
  getWindowState: () => ipcRenderer.invoke('GET_MAIN_WINDOW_STATE'),
  onWindowState: (cb) => {
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('MAIN_WINDOW_STATE', listener);
    return () => ipcRenderer.removeListener('MAIN_WINDOW_STATE', listener);
  },
  showMainWindow: () => ipcRenderer.invoke('SHOW_MAIN_WINDOW'),
  resizeCallPopup: (size) => ipcRenderer.invoke('RESIZE_CALL_POPUP', size),
  // Separate always-on-top incoming-call popup ('arabiclab-incoming') is handled.
  incomingPopup: true,
  // Save a call recording in Downloads (v1.7.5+)
  saveRecording: (name, data) => ipcRenderer.invoke('SAVE_RECORDING', name, data),
  // Tell the app shell a call/monitoring/broadcast is running so updates wait.
  setBusy: (busy) => ipcRenderer.send('SET_BUSY', Boolean(busy)),
  // This app plays the start screen itself, also without a network (v1.7.6+): the website leaves its own out.
  startFilm: process.argv.includes('--start-film'),
  startFilmOver: () => ipcRenderer.send('START_FILM_OVER'),
  setLanguage: (lang) => ipcRenderer.send('SET_LANGUAGE', String(lang)),
  isElectron: true,
});
