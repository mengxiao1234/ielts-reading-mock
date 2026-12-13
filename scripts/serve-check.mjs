/**
 * Self-check for the double-click launcher's server (`serve.mjs`).
 *
 *   node scripts/serve-check.mjs
 *
 * Everything here runs on a spare port (5199 by default) so it can be executed
 * while the real app is being used on 5173. The checks are the parts a user
 * would only notice when they break:
 *
 *   - the MIME type and cache header of every kind of file the app loads;
 *   - revalidation (`ETag` -> 304) and the SPA fallback;
 *   - the health endpoint that tells the launcher "this is our server";
 *   - refusing to start a second server on the same port;
 *   - `--stop` closing *our* server, and refusing to touch anything else;
 *   - the missing-`dist/` build-on-demand path is only asserted as "dist exists",
 *     because building inside a test would take seconds and is covered by hand.
 *
 * The server is started as a real child process and driven over real HTTP, so
 * this exercises exactly the bytes the launcher's VBS script talks to.
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SERVE = join(ROOT, 'serve.mjs')
const DIST = join(ROOT, 'dist')
const TMP = join(ROOT, '.serve-check-tmp')

const PORT = Number(process.env.SERVE_CHECK_PORT ?? 5199)
/** A port for the "someone else owns it" checks. */
const OTHER_PORT = PORT + 1

const results = []
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`)
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

function request(port, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolveRequest, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method, headers, timeout: 4000 },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () =>
          resolveRequest({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        )
      },
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    req.end()
  })
}

async function waitForHealth(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await request(port, '/__health')
      if (res.status === 200) return true
    } catch {
      /* not up yet */
    }
    await sleep(150)
  }
  return false
}

async function portIsFree(port) {
  try {
    await request(port, '/__health', {})
    return false
  } catch {
    return true
  }
}

/* ------------------------------------------------------------------ */
/* Process helpers                                                     */
/* ------------------------------------------------------------------ */

/** Runs `serve.mjs` to completion and reports its exit code. */
function runServe(args, timeoutMs = 20000) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [SERVE, ...args], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, IELTS_SERVE_LOG: join(TMP, 'serve.log') },
    })
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    const timer = setTimeout(() => {
      child.kill()
      resolveRun({ code: 'timeout', output })
    }, timeoutMs)
    child.on('exit', (code) => {
      clearTimeout(timer)
      resolveRun({ code, output })
    })
  })
}

/** Starts a long-running server and keeps a handle so it can be killed. */
function startServe(args) {
  const child = spawn(process.execPath, [SERVE, ...args], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, IELTS_SERVE_LOG: join(TMP, 'serve.log') },
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk
  })
  child.stderr.on('data', (chunk) => {
    output += chunk
  })
  return { child, read: () => output }
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  rmSync(TMP, { recursive: true, force: true })
  mkdirSync(TMP, { recursive: true })

  if (!existsSync(SERVE)) throw new Error('serve.mjs is missing')
  check('serve.mjs exists next to the project', true)
  check('dist/index.html is built', existsSync(join(DIST, 'index.html')),
    existsSync(join(DIST, 'index.html')) ? '' : 'run pnpm build first')
  if (!existsSync(join(DIST, 'index.html'))) return

  /* --- one server, driven over HTTP --- */

  const server = startServe(['--port', String(PORT)])
  const up = await waitForHealth(PORT)
  check('the server answers its health check', up, `port ${PORT}`)
  if (!up) return

  const health = await request(PORT, '/__health')
  let healthJson = {}
  try {
    healthJson = JSON.parse(health.body.toString())
  } catch {
    healthJson = {}
  }
  check('health identifies this app, not just any server',
    healthJson.app === 'ielts-reading-mock' && healthJson.ok === true,
    healthJson.app ?? health.body.toString().slice(0, 60))
  check('health is never cached', health.headers['cache-control'] === 'no-store',
    health.headers['cache-control'])

  const index = await request(PORT, '/')
  const indexText = index.body.toString()
  check('the app shell is served at /',
    index.status === 200 && indexText.includes('<div id="root">'), `status ${index.status}`)
  check('index.html is text/html; charset=utf-8',
    String(index.headers['content-type']).startsWith('text/html; charset=utf-8'),
    index.headers['content-type'])
  check('index.html must be revalidated by the browser',
    index.headers['cache-control'] === 'no-cache, must-revalidate',
    index.headers['cache-control'])
  check('index.html carries an ETag', Boolean(index.headers.etag), index.headers.etag)

  const revalidated = await request(PORT, '/', { headers: { 'if-none-match': index.headers.etag } })
  check('a matching ETag answers 304 with no body',
    revalidated.status === 304 && revalidated.body.length === 0, `status ${revalidated.status}`)

  const jsPath = indexText.match(/assets\/[A-Za-z0-9_-]+\.js/)?.[0]
  const cssPath = indexText.match(/assets\/[A-Za-z0-9_-]+\.css/)?.[0]
  check('the shell references a hashed script and stylesheet',
    Boolean(jsPath) && Boolean(cssPath), `${jsPath ?? '-'} ${cssPath ?? '-'}`)

  if (jsPath) {
    const js = await request(PORT, `/${jsPath}`)
    check('the bundle is served as JavaScript',
      js.status === 200 && String(js.headers['content-type']).startsWith('text/javascript'),
      js.headers['content-type'])
    check('the bundle is served with its real length',
      Number(js.headers['content-length']) === js.body.length,
      `${js.headers['content-length']} vs ${js.body.length}`)
    check('hashed assets are cached immutably',
      js.headers['cache-control'] === 'public, max-age=31536000, immutable',
      js.headers['cache-control'])

    const map = await request(PORT, `/${jsPath}.map`)
    check('source maps are served as JSON',
      map.status === 200 && String(map.headers['content-type']).startsWith('application/json'),
      map.headers['content-type'])
  }

  if (cssPath) {
    const css = await request(PORT, `/${cssPath}`)
    check('the stylesheet is served as CSS',
      css.status === 200 && String(css.headers['content-type']).startsWith('text/css'),
      css.headers['content-type'])
  }

  const head = await request(PORT, '/', { method: 'HEAD' })
  check('HEAD returns headers and no body', head.status === 200 && head.body.length === 0,
    `status ${head.status}`)

  const missing = await request(PORT, '/definitely-not-here.png')
  check('a missing file is a 404', missing.status === 404, `status ${missing.status}`)

  const deep = await request(PORT, '/some/deep/link')
  check('an extensionless path falls back to the app shell',
    deep.status === 200 && deep.body.toString().includes('<div id="root">'), `status ${deep.status}`)

  const traversal = await request(PORT, '/%2e%2e%2fpackage.json')
  check('path traversal is refused',
    traversal.status === 403 || traversal.status === 404, `status ${traversal.status}`)

  const wrongMethod = await request(PORT, '/', { method: 'DELETE' })
  check('methods other than GET/HEAD are refused', wrongMethod.status === 405,
    `status ${wrongMethod.status}`)

  const guard = await request(PORT, '/__shutdown')
  check('shutdown is refused without the stop header', guard.status === 403,
    `status ${guard.status}`)

  /* --- a second copy must reuse, not duplicate --- */

  const second = await runServe(['--port', String(PORT)])
  check('a second start reuses the running server instead of failing',
    second.code === 0 && /already running/.test(second.output),
    `exit ${second.code}`)
  check('the first server is still the only one answering',
    (await request(PORT, '/__health')).status === 200)

  /* --- someone else owns the port --- */

  const squatter = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<html><body>not the app</body></html>')
  })
  await new Promise((done) => squatter.listen(OTHER_PORT, '127.0.0.1', done))

  const blocked = await runServe(['--port', String(OTHER_PORT)])
  check('a port held by another program is reported, not stolen',
    blocked.code === 3 && /another program/.test(blocked.output), `exit ${blocked.code}`)
  const stopBlocked = await runServe(['--port', String(OTHER_PORT), '--stop'])
  check('--stop never touches a server that is not this app',
    stopBlocked.code === 3, `exit ${stopBlocked.code}`)
  check('the squatter is still running', squatter.listening === true)

  await new Promise((done) => squatter.close(done))

  /* --- stop, then stop again --- */

  const stopped = await runServe(['--port', String(PORT), '--stop'])
  check('--stop shuts the server down', stopped.code === 0, `exit ${stopped.code}`)
  check('the port is free after stopping', await portIsFree(PORT))
  const stoppedAgain = await runServe(['--port', String(PORT), '--stop'])
  check('--stop on a stopped server says so', stoppedAgain.code === 2, `exit ${stoppedAgain.code}`)

  check('the server wrote its log', existsSync(join(TMP, 'serve.log')))
  if (server.child.exitCode === null) server.child.kill()
}

try {
  await main()
} catch (error) {
  check('the check script itself did not crash', false,
    error instanceof Error ? error.message : String(error))
} finally {
  rmSync(TMP, { recursive: true, force: true })
  const failed = results.filter((item) => !item.ok).length
  console.log(`\nSERVE_RESULT=${failed === 0 && results.length > 0 ? 'PASS' : 'FAIL'} (${results.length - failed}/${results.length})`)
  if (failed > 0) process.exitCode = 1
}
