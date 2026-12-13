'use strict'

/**
 * Main process for the packaged desktop build.
 *
 * Responsibilities, deliberately kept small:
 *
 *  1. Open one native window and serve the built renderer (`dist/`) from a real
 *     `app://` origin, so ES modules and the rest of the bundle load exactly as
 *     they do from `http://127.0.0.1` — no `file://` module restrictions.
 *  2. Own the persistence layer: every `localStorage` call the renderer makes is
 *     forwarded here and written to `storage.json` in the user data folder.
 *  3. Proxy chat-completions requests, because a renderer fetch to
 *     `https://api.deepseek.com` would be subject to CORS and the endpoint does
 *     not send `Access-Control-Allow-Origin` for `app://` documents.
 *
 * The renderer never gets Node access: `contextIsolation` is on, `nodeIntegration`
 * is off and the preload only exposes the two narrow bridges used above.
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { flushStorage, registerStorageIpc, storageFilePath } = require('./store.cjs')
const { registerChatIpc } = require('./chat.cjs')

const SCHEME = 'app'
const HOST = 'bundle'
const START_URL = `${SCHEME}://${HOST}/index.html`

/** Where `vite build` puts the renderer. */
const RENDERER_DIR = path.join(__dirname, '..', 'dist')

const WINDOW_TITLE = 'IELTS Reading — Computer-delivered Mock Test'

/**
 * Optional DevTools endpoint. Only used by `npm run electron:check` and by
 * support sessions: the single-file portable exe does not reliably forward
 * command-line switches to the app it starts, so the port can also come from the
 * environment.
 */
const debuggingPort = process.env.IELTS_REMOTE_DEBUGGING_PORT
if (debuggingPort) app.commandLine.appendSwitch('remote-debugging-port', debuggingPort)

/**
 * Keep development (`electron .`) and the packaged build on the same data
 * folder, and give it a name a human can find in Explorer:
 * `%APPDATA%\IELTS Reading Mock`.
 *
 * `IELTS_USER_DATA_DIR` overrides it, which the packaged-app smoke test uses to
 * run against a throwaway profile instead of the real progress file.
 *
 * The folder is created before Chromium needs it, on purpose. Chromium takes its
 * singleton lock in the profile directory very early — before `whenReady()` and
 * before any of this app's code — and if that directory does not exist yet the
 * whole process exits with "Lock file can not be created! Error code: 3" and no
 * window at all. A fresh machine never has that folder, so this is the normal
 * first-run path, not an edge case.
 */
const dataDirOverride = process.env.IELTS_USER_DATA_DIR

function writableDirectory(candidate) {
  try {
    fs.mkdirSync(candidate, { recursive: true })
    const probe = path.join(candidate, '.write-probe')
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return null
  } catch (error) {
    return error.message
  }
}

/**
 * `%APPDATA%` can be missing or read-only (locked-down account, roaming profile
 * problems). In that case fall back to `%LOCALAPPDATA%` so the app still starts
 * and still remembers progress.
 */
function chooseDataDir() {
  if (dataDirOverride) {
    const dir = path.resolve(dataDirOverride)
    return { dir, error: writableDirectory(dir), fallback: false }
  }

  const roaming = path.join(app.getPath('appData'), 'IELTS Reading Mock')
  const roamingError = writableDirectory(roaming)
  if (!roamingError) return { dir: roaming, error: null, fallback: false }

  const localBase = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  const local = path.join(localBase, 'IELTS Reading Mock')
  const localError = writableDirectory(local)
  if (!localError) return { dir: local, error: roamingError, fallback: true }

  return { dir: roaming, error: `${roamingError}; local fallback: ${localError}`, fallback: false }
}

const chosenDataDir = chooseDataDir()
const dataDir = chosenDataDir.dir

app.setPath('userData', dataDir)
app.setAppUserModelId('com.ieltsreading.mock')

/**
 * Startup breadcrumbs. If the window never appears on someone's machine, this
 * file is the difference between "it does nothing" and a bug report with a
 * cause: both the profile folder and the system temp folder get a line, because
 * when the profile is the problem the profile copy may never be written.
 */
const startupLogTargets = [
  path.join(dataDir, 'startup.log'),
  path.join(os.tmpdir(), 'ielts-reading-mock-startup.log'),
]

function logStartup(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`
  for (const target of startupLogTargets) {
    try {
      fs.appendFileSync(target, line)
    } catch {
      // Logging must never be the reason the app fails.
    }
  }
}

logStartup(
  `start app=${app.getVersion()} electron=${process.versions.electron} platform=${process.platform} ` +
    `userData=${dataDir} fallback=${chosenDataDir.fallback} exe=${process.execPath}` +
    (chosenDataDir.error ? ` profileNote=${chosenDataDir.error}` : ''),
)

process.on('uncaughtException', (error) => {
  logStartup(`uncaughtException ${error && error.stack ? error.stack : String(error)}`)
})
process.on('unhandledRejection', (reason) => {
  logStartup(`unhandledRejection ${reason && reason.stack ? reason.stack : String(reason)}`)
})


// A custom scheme has to be declared before `app.ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

const MIME_TYPES = new Map(
  Object.entries({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8',
  }),
)

/** Resolve a URL path inside `dist/`, or null when it escapes the folder. */
function resolveInRenderer(pathname) {
  const relative = pathname === '/' || pathname === '' ? '/index.html' : pathname
  const target = path.join(RENDERER_DIR, path.normalize(relative).replace(/^[/\\]+/, ''))
  const walk = path.relative(RENDERER_DIR, target)
  if (!walk || walk.startsWith('..') || path.isAbsolute(walk)) return null
  return target
}

protocol.registerSchemesAsPrivileged // (already registered above; keeps linters honest)

app.whenReady().then(() => {
  protocol.handle(SCHEME, (request) => {
    let pathname = '/'
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      // Fall through to the 404 below.
    }
    const target = resolveInRenderer(pathname)
    if (!target) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
    try {
      const body = new Uint8Array(fs.readFileSync(target))
      const type = MIME_TYPES.get(path.extname(target).toLowerCase()) ?? 'application/octet-stream'
      return new Response(body, {
        headers: {
          'content-type': type,
          // index.html must never be cached: a stale shell would point at
          // asset hashes that no longer exist after an update.
          'cache-control': pathname === '/index.html' ? 'no-store' : 'public, max-age=0',
        },
      })
    } catch {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
  })

  registerStorageIpc()
  registerChatIpc()
  installMenu()
  createWindow()
})

let mainWindow = null

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  // Generous but never bigger than the screen: the exam interface is a
  // two-column layout and collapses below ~1024px.
  const windowWidth = Math.max(1024, Math.min(1440, Math.round(width * 0.92)))
  const windowHeight = Math.max(680, Math.min(960, Math.round(height * 0.92)))

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    // Same navy as the main menu, so the first paint is not a white flash.
    backgroundColor: '#0b2545',
    title: WINDOW_TITLE,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      // The exam countdown is timestamp based, but keeping the page unthrottled
      // also keeps the interface responsive while the window is in the
      // background during a timed attempt.
      backgroundThrottling: false,
    },
  })

  // Never show a half-drawn window.
  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    mainWindow.focus()
  })

  // Keep the window on our own pages: links inside passages must not replace
  // the app, and nothing may open a second browser window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== START_URL) event.preventDefault()
  })

  mainWindow.on('close', () => flushStorage())

  mainWindow.loadURL(START_URL).catch((error) => {
    dialog.showErrorBox(
      'Could not start the interface',
      `The bundled interface could not be loaded from ${START_URL}.\n\n${error && error.message ? error.message : error}`,
    )
    app.quit()
  })

  // F12 / Ctrl+Shift+I open DevTools, Ctrl+R reloads: useful when helping
  // someone over a support message, and invisible during normal use.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const key = (input.key || '').toLowerCase()
    const devtoolsChord = (input.control && input.shift && key === 'i') || key === 'f12'
    const reloadChord = input.control && key === 'r'
    if (devtoolsChord) {
      mainWindow.webContents.toggleDevTools()
      event.preventDefault()
    } else if (reloadChord) {
      mainWindow.webContents.reload()
      event.preventDefault()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  return mainWindow
}

/**
 * A tiny hidden-by-default menu. Alt shows it, so reload / DevTools / the data
 * folder stay reachable without a permanent menu bar in the exam view.
 */
function installMenu() {
  const template = [
    {
      label: 'View',
      submenu: [
        { role: 'reload', label: 'Reload interface' },
        { role: 'toggleDevTools', label: 'Toggle developer tools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Open data folder',
          click: () => shell.showItemInFolder(storageFilePath()),
        },
        {
          label: 'About',
          click: () => {
            dialog.showMessageBox({
              type: 'info',
              title: 'IELTS Reading Mock',
              message: 'IELTS Reading — Computer-delivered Mock Test',
              detail:
                `Version ${app.getVersion()}\n` +
                `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}\n\n` +
                `Progress, article library and history are stored in:\n${storageFilePath()}\n\n` +
                'No data leaves this computer unless you run Generate questions.',
              buttons: ['OK'],
            })
          },
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// One window only: a second double-click focuses the running app instead of
// starting a competing copy that would race on the same data file.
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.exit(0)
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.on('window-all-closed', () => {
    flushStorage()
    app.quit()
  })

  app.on('before-quit', () => {
    flushStorage()
  })

  app.on('render-process-gone', (event, contents, details) => {
    console.error('[main] renderer gone:', details && details.reason)
  })

  ipcMain.on('ielts:app:version', (event) => {
    event.returnValue = { app: app.getVersion(), electron: process.versions.electron }
  })
}
