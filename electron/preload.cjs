// electron/preload.cjs
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  pickMarkdownFolder: () => ipcRenderer.invoke('pick-markdown-folder'),
  scheduleNotifications: (timestamps) => ipcRenderer.invoke('schedule-notifications', timestamps),
  cancelNotifications: () => ipcRenderer.invoke('cancel-notifications'),
  sendNotification: (payload) => ipcRenderer.invoke('send-notification', payload),
  getAutoLaunch: () => ipcRenderer.invoke('get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-auto-launch', enabled),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  saveJson: (defaultPath, data) => ipcRenderer.invoke('file:saveJson', { defaultPath, data }),

  onNotificationTrigger: (callback) => {
    const listener = (_event, payload) => {
      callback(payload);
    };
    ipcRenderer.on('notification-trigger', listener);
    return () => {
      ipcRenderer.removeListener('notification-trigger', listener);
    };
  },

  onNotificationClick: (callback) => {
    const listener = (_event, payload) => {
      callback(payload);
    };
    ipcRenderer.on('notification-click', listener);
    return () => {
      ipcRenderer.removeListener('notification-click', listener);
    };
  },

  onImmediateNotificationClick: (callback) => {
    const listener = (_event, id) => {
      callback(id);
    };
    ipcRenderer.on('immediate-notification-click', listener);
    return () => {
      ipcRenderer.removeListener('immediate-notification-click', listener);
    };
  },
});
