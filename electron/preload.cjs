'use strict'

/**
 * Preload bridge.
 *
 * The renderer is a normal web page: no Node, no `require`, no filesystem. This
 * file is the whole privileged surface, and it is deliberately tiny:
 *
 *   - `storage.*`  — synchronous key/value access, the same shape as
 *                    `localStorage`, forwarded to `storage.json` in the main
 *                    process (see `store.cjs`);
 *   - `chat.*`     — the chat-completions proxy that avoids CORS (see
 *                    `chat.cjs`).
 *
 * Synchronous IPC is the right call for storage: `localStorage` is synchronous
 * and the renderer reads it during a React render, so an async bridge would show
 * every persisted value as missing on the first paint.
 */

const { contextBridge, ipcRenderer } = require('electron')

const storage = {
  get: (key) => ipcRenderer.sendSync('ielts:storage:get', String(key)),
  set: (key, value) => ipcRenderer.sendSync('ielts:storage:set', String(key), String(value)),
  remove: (key) => ipcRenderer.sendSync('ielts:storage:remove', String(key)),
  clear: () => ipcRenderer.sendSync('ielts:storage:clear'),
  keys: () => ipcRenderer.sendSync('ielts:storage:keys'),
  flush: () => ipcRenderer.sendSync('ielts:storage:flush'),
  info: () => ipcRenderer.sendSync('ielts:storage:info'),
  reveal: () => ipcRenderer.sendSync('ielts:storage:reveal'),
  importLegacy: (entries) => ipcRenderer.sendSync('ielts:storage:import', entries),
}

contextBridge.exposeInMainWorld('ieltsDesktop', {
  isDesktop: true,
  storage,
  versions: () => ipcRenderer.sendSync('ielts:app:version'),
  chat: {
    request: (payload) => ipcRenderer.invoke('ielts:chat:request', payload),
    cancel: (requestId) => ipcRenderer.sendSync('ielts:chat:cancel', String(requestId)),
  },
})
