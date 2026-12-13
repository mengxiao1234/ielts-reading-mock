/**
 * Zero-dependency static server for the built app.
 *
 * Why this exists: the app keeps every answer, mark and note in `localStorage`.
 * Browsers disable that API for `file://` documents, so opening `dist/index.html`
 * straight from disk silently loses all progress on reload. Serving the same
 * files over `http://127.0.0.1:5173` gives the page a real origin and the data
 * survives refreshes and restarts.
 *
 *   node serve.mjs               # serve dist/ on http://127.0.0.1:5173
 *   node serve.mjs --open        # ...and open the default browser
 *   node serve.mjs --stop        # ask the running instance to shut down
 *   node serve.mjs --port 5180   # another port (progress is per-origin!)
 *
 * Only Node's standard library is used: no express, no npm dependency, nothing
 * to install. The server binds to the loopback address only, so it is not
 * reachable from the network and Windows never asks about the firewall.
 *
 * Design notes:
 *
 *  - The port has to stay stable. `localStorage` is keyed by origin, so moving
 *    from 5173 to another port would look like a brand new, empty library.
 *  - Duplicate launches are handled at the source: if the port is already held
 *    by *this* app, the new process reports that and exits instead of failing
 *    or starting a second server.
 *  - `--stop` talks to the running server over HTTP instead of guessing at a
 *    process id, so it can never kill an unrelated program.
 *  - `dist/` is built on demand when missing, using the project's own Vite.
 */

import { spawn, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  createReadStream,
  existsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const DIST = join(ROOT, 'dist')
const INDEX_FILE = join(DIST, 'index.html')
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')

const HOST = '127.0.0.1'
const DEFAULT_PORT = 5173
/** Identifies this server to the launcher and to `--stop`. Never a page string. */
const APP_ID = 'ielts-reading-mock'

const STARTED_AT = new Date()

/* ------------------------------------------------------------------ */
/* Logging                                                             */
/* ------------------------------------------------------------------ */

/**
 * The double-click launcher runs this process with a hidden window, so stdout
 * goes nowhere a human can read. `IELTS_SERVE_LOG` points at a file to mirror
 * everything into; the launcher sets it and tells the user where it is.
 */
const LOG_PATH = process.env.IELTS_SERVE_LOG || ''

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}`
  console.log(line)
  if (!LOG_PATH) return
  try {
    appendFileSync(LOG_PATH, `${line}\n`, 'utf8')
  } catch {
    // A read-only folder must not stop the app from serving.
  }
}

function resetLog() {
  if (!LOG_PATH) return
  try {
    writeFileSync(
      LOG_PATH,
      `${new Date().toISOString()} IELTS Reading launcher log\n`,
      'utf8',
    )
  } catch {
    // ignore: logging is best-effort
  }
}

/* ------------------------------------------------------------------ */
/* Arguments                                                           */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const options = { port: DEFAULT_PORT, stop: false, open: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--stop') options.stop = true
    else if (arg === '--open') options.open = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--port') {
      const value = Number(argv[i + 1])
      if (Number.isInteger(value) && value > 0 && value < 65536) {
        options.port = value
        i += 1
      }
    } else if (arg.startsWith('--port=')) {
      const value = Number(arg.slice('--port='.length))
      if (Number.isInteger(value) && value > 0 && value < 65536) options.port = value
    }
  }
  // PORT is honoured so a shell profile can move the whole app at once.
  const fromEnv = Number(process.env.PORT)
  if (!argv.some((arg) => arg === '--port' || arg.startsWith('--port=')) &&
      Number.isInteger(fromEnv) && fromEnv > 0 && fromEnv < 65536) {
    options.port = fromEnv
  }
  return options
}

const options = parseArgs(process.argv.slice(2))

const USAGE = `
IELTS Reading - local practice server

  node serve.mjs [options]

Options
  --port <n>   Port to listen on (default ${DEFAULT_PORT}). Keep it stable:
               progress is stored per origin, so a new port is a new library.
  --open       Open the default browser once the server is listening.
  --stop       Ask the instance listening on the port to shut down.
  --help       Show this message.

Environment
  IELTS_SERVE_LOG   Mirror the log into this file (used by the .vbs launchers).
  PORT              Default port, when --port is not given.
`.trim()

/* ------------------------------------------------------------------ */
/* Static files                                                        */
/* ------------------------------------------------------------------ */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
}

function contentType(filePath) {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Vite writes content-hashed names into `assets/`, so those can be cached for a
 * year. Everything else (above all `index.html`) must be revalidated, otherwise
 * a rebuilt app would keep serving the old shell.
 */
function cacheControlFor(filePath) {
  const relative = filePath.slice(DIST.length + 1).split(sep).join('/')
  if (relative.startsWith('assets/')) return 'public, max-age=31536000, immutable'
  if (filePath === INDEX_FILE) return 'no-cache, must-revalidate'
  return 'no-cache'
}

function etagFor(stats) {
  return `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`
}

function notFoundPage(pathname) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Not found</title>
<style>body{font:14px/1.6 "Segoe UI",sans-serif;margin:48px;color:#12202f}
code{background:#e8eef5;padding:1px 5px;border-radius:3px}</style></head>
<body><h1>404 - not found</h1>
<p><code>${pathname.replace(/[<&>]/g, '')}</code> is not part of the built app.</p>
<p><a href="/">Back to the practice test</a></p></body></html>`
}

function send(res, status, headers, body) {
  res.writeHead(status, headers)
  if (body === undefined) res.end()
  else res.end(body)
}

/** Stream a file, honouring ETag / Last-Modified so refreshes are cheap. */
function serveFile(req, res, filePath) {
  let stats
  try {
    stats = statSync(filePath)
  } catch {
    send(res, 404, { 'Content-Type': 'text/html; charset=utf-8' }, notFoundPage(req.url))
    return
  }
  if (stats.isDirectory()) {
    serveFile(req, res, join(filePath, 'index.html'))
    return
  }

  const etag = etagFor(stats)
  const lastModified = stats.mtime.toUTCString()
  const headers = {
    'Content-Type': contentType(filePath),
    'Content-Length': stats.size,
    'Cache-Control': cacheControlFor(filePath),
    ETag: etag,
    'Last-Modified': lastModified,
    'X-Content-Type-Options': 'nosniff',
  }

  const ifNoneMatch = req.headers['if-none-match']
  const ifModifiedSince = req.headers['if-modified-since']
  const notModified = ifNoneMatch
    ? ifNoneMatch.split(',').map((tag) => tag.trim()).includes(etag)
    : Boolean(ifModifiedSince) && new Date(ifModifiedSince).getTime() >= Math.floor(stats.mtimeMs / 1000) * 1000

  if (notModified) {
    res.writeHead(304, {
      ETag: etag,
      'Last-Modified': lastModified,
      'Cache-Control': headers['Cache-Control'],
    })
    res.end()
    return
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, headers)
    res.end()
    return
  }

  res.writeHead(200, headers)
  const stream = createReadStream(filePath)
  stream.on('error', () => {
    // The file vanished between stat and read (a rebuild, usually).
    res.destroy()
  })
  stream.pipe(res)
}

/* ------------------------------------------------------------------ */
/* Request handler                                                     */
/* ------------------------------------------------------------------ */

const server = createServer((req, res) => {
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', `http://${HOST}`).pathname)
  } catch {
    send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad request')
    return
  }

  // Liveness probe: answers only with this app's JSON, so the launcher can tell
  // "our server" from "some other program on 5173".
  if (pathname === '/__health') {
    send(
      res,
      200,
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      JSON.stringify({
        app: APP_ID,
        ok: true,
        pid: process.pid,
        port: options.port,
        startedAt: STARTED_AT.toISOString(),
        dist: existsSync(INDEX_FILE) ? 'ready' : 'missing',
      }),
    )
    return
  }

  if (pathname === '/__shutdown') {
    // A page cannot reach this without the extra header: the request has to be
    // deliberate, not a stray <img src> from some other tab.
    if (req.method !== 'POST' || req.headers['x-ielts-stop'] !== '1') {
      send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Use --stop')
      return
    }
    send(
      res,
      200,
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      JSON.stringify({ app: APP_ID, stopping: true, pid: process.pid }),
    )
    // Let the response flush before the socket is closed.
    setTimeout(() => shutdown('shutdown requested over HTTP'), 60)
    return
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method not allowed')
    return
  }

  // Resolve inside dist/ and refuse anything that escapes it.
  const filePath = resolve(DIST, `.${pathname}`)
  if (filePath !== DIST && !filePath.startsWith(DIST + sep)) {
    send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden')
    return
  }

  if (existsSync(filePath) && statSync(filePath).isFile()) {
    serveFile(req, res, filePath)
    return
  }

  // A directory URL (`/` most of the time) serves the shell.
  if (!pathname.includes('.')) {
    serveFile(req, res, INDEX_FILE)
    return
  }

  send(res, 404, { 'Content-Type': 'text/html; charset=utf-8' }, notFoundPage(pathname))
})

/* ------------------------------------------------------------------ */
/* Probe / stop                                                        */
/* ------------------------------------------------------------------ */

/**
 * What is listening on the port?
 *
 *  - `'ours'`  this app answered `/__health`
 *  - `'other'` something answered, but it is not this app
 *  - `'down'`  nothing accepted the connection
 */
function probe(port, timeoutMs = 1500) {
  return new Promise((resolveProbe) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      resolveProbe(value)
    }

    const req = httpRequest(
      { host: HOST, port, path: '/__health', method: 'GET', timeout: timeoutMs },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
          if (body.length > 65536) {
            req.destroy()
            done('other')
          }
        })
        res.on('end', () => {
          try {
            const data = JSON.parse(body)
            done(data && data.app === APP_ID ? 'ours' : 'other')
          } catch {
            done('other')
          }
        })
      },
    )

    req.on('timeout', () => {
      req.destroy()
      done('down')
    })
    req.on('error', () => done('down'))
    req.end()
  })
}

function postShutdown(port, timeoutMs = 3000) {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = httpRequest(
      {
        host: HOST,
        port,
        path: '/__shutdown',
        method: 'POST',
        timeout: timeoutMs,
        headers: { 'x-ielts-stop': '1', 'content-length': 0 },
      },
      (res) => {
        res.resume()
        res.on('end', () => resolveRequest(res.statusCode ?? 0))
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('timed out'))
    })
    req.on('error', rejectRequest)
    req.end()
  })
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Ask the running instance to exit; returns the process exit code to use. */
async function stopServer(port) {
  const state = await probe(port)
  if (state === 'down') {
    log(`nothing is listening on ${HOST}:${port} - the server is not running`)
    return 2
  }
  if (state === 'other') {
    log(`${HOST}:${port} is used by another program, not by this app - not touching it`)
    return 3
  }

  log(`asking the server on ${HOST}:${port} to stop...`)
  try {
    const status = await postShutdown(port)
    if (status !== 200) log(`shutdown request answered with HTTP ${status}`)
  } catch (error) {
    log(`shutdown request failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if ((await probe(port, 400)) === 'down') {
      log('server stopped')
      return 0
    }
    await sleep(100)
  }
  log('the server did not stop within 6 seconds')
  return 1
}

/* ------------------------------------------------------------------ */
/* Build on demand                                                     */
/* ------------------------------------------------------------------ */

/**
 * The launcher is meant to be double-clicked, so a missing `dist/` must not
 * turn into a "nothing happens" failure. The project's own Vite builds it once;
 * after that the existing output is reused.
 */
function ensureBuild() {
  if (existsSync(INDEX_FILE)) return true
  if (!existsSync(VITE_BIN)) {
    log('dist/ is missing and node_modules/ is not installed.')
    log('Run "pnpm install" and then "pnpm build" once, then try again.')
    return false
  }

  log('dist/ is missing - building it once with the project Vite...')
  const result = spawnSync(process.execPath, [VITE_BIN, 'build', '--logLevel', 'warn'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
  if (output) log(output)
  if (result.status !== 0) {
    log('build failed; nothing to serve')
    return false
  }
  if (!existsSync(INDEX_FILE)) {
    log('build finished but dist/index.html is still missing')
    return false
  }
  log('build finished')
  return true
}

/* ------------------------------------------------------------------ */
/* Browser                                                             */
/* ------------------------------------------------------------------ */

function openBrowser(url) {
  // rundll32 is a GUI-subsystem binary, so no console window can flash.
  const candidates =
    process.platform === 'win32'
      ? [['rundll32', ['url.dll,FileProtocolHandler', url]]]
      : process.platform === 'darwin'
        ? [['open', [url]]]
        : [['xdg-open', [url]]]

  for (const [command, args] of candidates) {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
      child.on('error', () => {})
      child.unref()
      return true
    } catch {
      // try the next strategy
    }
  }
  return false
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

let shuttingDown = false

function shutdown(reason) {
  if (shuttingDown) return
  shuttingDown = true
  log(`stopping (${reason})`)
  server.close(() => process.exit(0))
  // A keep-alive connection can hold close() open; do not hang on it.
  const timer = setTimeout(() => process.exit(0), 1500)
  timer.unref()
}

async function main() {
  if (options.help) {
    console.log(USAGE)
    return
  }

  if (options.stop) {
    process.exitCode = await stopServer(options.port)
    return
  }

  resetLog()
  if (!ensureBuild()) {
    process.exitCode = 1
    return
  }

  server.on('error', async (error) => {
    if (error.code === 'EADDRINUSE') {
      // Either the launcher raced another instance, or something else owns the
      // port. Never start a second server; report what is actually there.
      const state = await probe(options.port)
      if (state === 'ours') {
        log(`already running on ${HOST}:${options.port} - reusing it`)
        if (options.open) openBrowser(`http://${HOST}:${options.port}/`)
        process.exit(0)
      }
      log(`${HOST}:${options.port} is held by another program (not this app).`)
      log('Close it (for example "pnpm dev") and start again.')
      process.exit(3)
    }
    log(`server error: ${error.message}`)
    process.exit(1)
  })

  server.listen(options.port, HOST, () => {
    const url = `http://${HOST}:${options.port}/`
    log(`serving ${DIST} at ${url}`)
    log(`progress is saved in the browser for this origin (${url})`)
    if (options.open) openBrowser(url)
  })

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((error) => {
  log(`fatal: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
