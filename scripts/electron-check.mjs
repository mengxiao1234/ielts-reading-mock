/**
 * Packaged-desktop-app check.
 *
 * Drives the *packaged* app (not the dev server) through the DevTools protocol
 * using only Node built-ins â€?no Playwright, no extra dependency. It proves the
 * things a packaged build can silently get wrong:
 *
 *  1. the window really loads the bundled UI (app:// scheme, no file:// module
 *     errors, no console window);
 *  2. persistence is the file-backed store in the user data folder, and an
 *     answer survives closing and reopening the app;
 *  3. AI generation works through the main-process proxy: the check runs a local
 *     endpoint that deliberately sends **no** CORS headers, which a renderer
 *     fetch could never read.
 *
 * Usage:
 *   node scripts/electron-check.mjs                 # release/win-unpacked
 *   node scripts/electron-check.mjs --from-exe      # the shipped portable exe
 *   node scripts/electron-check.mjs --exe <path>    # any build
 *   ... --no-sandbox                                # only if Chromium's sandbox
 *                                                   # cannot start on this box
 *
 * The AI step uses the project's own example question set as the fake model
 * answer, so no API key and no internet connection are needed.
 */

import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { EXAMPLE_QUESTIONS_JSON } from '../src/data/exampleQuestions.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = join(ROOT, 'release')
const SHOT_DIR = join(ROOT, 'screenshots')
const TEMP_PROFILE = join(ROOT, '.electron-check-profile')

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}

const PORT_BASE = 9333
let nextPort = PORT_BASE

/* ------------------------------------------------------------------ */
/* Tiny assertion harness                                              */
/* ------------------------------------------------------------------ */

const results = []
let failures = 0

function check(label, passed, detail) {
  results.push({ label, passed: Boolean(passed), detail })
  if (!passed) failures += 1
  const mark = passed ? 'PASS' : 'FAIL'
  const suffix = detail === undefined ? '' : ` â€?${detail}`
  console.log(`${mark}  ${label}${suffix}`)
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/* ------------------------------------------------------------------ */
/* DevTools protocol client                                            */
/* ------------------------------------------------------------------ */

class Cdp {
  constructor(socket) {
    this.socket = socket
    this.nextId = 1
    this.pending = new Map()
    socket.addEventListener('message', (event) => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (!message.id) return
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      if (message.error) entry.reject(new Error(`${message.error.message} (${message.error.code})`))
      else entry.resolve(message.result)
    })
  }

  static async connect(port, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs
    let lastError = null
    while (Date.now() < deadline) {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
        const page =
          targets.find((target) => target.type === 'page' && /^app:\/\//.test(target.url)) ??
          targets.find((target) => target.type === 'page')
        if (page && page.webSocketDebuggerUrl) {
          const socket = new WebSocket(page.webSocketDebuggerUrl)
          await new Promise((resolveSocket, rejectSocket) => {
            socket.addEventListener('open', resolveSocket, { once: true })
            socket.addEventListener('error', () => rejectSocket(new Error('websocket failed')), {
              once: true,
            })
          })
          const cdp = new Cdp(socket)
          await cdp.send('Runtime.enable')
          await cdp.send('Page.enable')
          return cdp
        }
      } catch (error) {
        lastError = error
      }
      await sleep(200)
    }
    throw new Error(`Could not attach to the app on port ${port}: ${lastError?.message ?? 'no target'}`)
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolveCall, rejectCall) => {
      this.pending.set(id, { resolve: resolveCall, reject: rejectCall })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const outcome = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (outcome.exceptionDetails) {
      const detail =
        outcome.exceptionDetails.exception?.description ??
        outcome.exceptionDetails.text ??
        'evaluation failed'
      throw new Error(detail)
    }
    return outcome.result?.value
  }

  async screenshot(fileName) {
    const shot = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    mkdirSync(SHOT_DIR, { recursive: true })
    const target = join(SHOT_DIR, fileName)
    writeFileSync(target, Buffer.from(shot.data, 'base64'))
    return target
  }

  close() {
    try {
      this.socket.close()
    } catch {
      // Already gone.
    }
  }
}

/* ------------------------------------------------------------------ */
/* In-page helpers                                                     */
/* ------------------------------------------------------------------ */

const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`

async function evaluate(cdp, expression) {
  return cdp.evaluate(expression)
}

async function exists(cdp, selector) {
  return evaluate(cdp, `!!${q(selector)}`)
}

async function textOf(cdp, selector) {
  return evaluate(cdp, `((${q(selector)}?.textContent) ?? '').trim()`)
}

async function click(cdp, selector) {
  await evaluate(cdp, `${q(selector)}.click()`)
}

async function clickByText(cdp, containerSelector, needle) {
  await evaluate(
    cdp,
    `(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(containerSelector)})]
      const hit = nodes.find((node) => (node.textContent || '').includes(${JSON.stringify(needle)}))
      if (!hit) throw new Error('no element matching ' + ${JSON.stringify(needle)})
      hit.click()
    })()`,
  )
}

async function setValue(cdp, selector, next) {
  await evaluate(
    cdp,
    `(() => {
      const el = ${q(selector)}
      if (!el) throw new Error('missing ' + ${JSON.stringify(selector)})
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
      setter.call(el, ${JSON.stringify(next)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })()`,
  )
}

/** Set the input inside the `.field` whose label starts with `label`. */
async function setField(cdp, label, next) {
  await evaluate(
    cdp,
    `(() => {
      const field = [...document.querySelectorAll('.field')].find((node) =>
        (node.textContent || '').trim().startsWith(${JSON.stringify(label)}))
      if (!field) throw new Error('no field labelled ' + ${JSON.stringify(label)})
      const el = field.querySelector('input, textarea')
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(next)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })()`,
  )
}

async function waitFor(cdp, selector, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await exists(cdp, selector)) return true
    await sleep(150)
  }
  return false
}

async function waitForText(cdp, selector, needle, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await exists(cdp, selector)) {
      const text = await textOf(cdp, selector)
      if (text.includes(needle)) return true
    }
    await sleep(150)
  }
  return false
}

/**
 * Answer one question with whatever control it uses, and report which kind it
 * was. The built-in passage mixes headings-style, radio and completion items,
 * so a test that only knows one of them would be testing the fixture, not the app.
 */
async function answerQuestion(cdp, number) {
  return evaluate(
    cdp,
    `(() => {
      const root = document.querySelector('#question-${number}')
      if (!root) return 'missing'
      const radio = root.querySelector('.options .option input')
      if (radio) { radio.click(); return 'radio' }
      const blank = root.querySelector('.blank-input')
      if (blank) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        setter.call(blank, 'Wind')
        blank.dispatchEvent(new Event('input', { bubbles: true }))
        return 'text'
      }
      const trigger = root.querySelector('.answer-select')
      if (trigger) { trigger.click(); return 'select' }
      return 'unknown'
    })()`,
  )
}

/**
 * Commit the first real item of an open answer list (headings style). The first
 * row is the empty "no answer" placeholder, so it is skipped on purpose.
 */
async function pickFirstListOption(cdp) {
  return evaluate(
    cdp,
    `(() => {
      const option = document.querySelector('.answer-options [role="option"]:not(.is-placeholder)')
      if (!option) return false
      option.click()
      return true
    })()`,
  )
}

/* ------------------------------------------------------------------ */
/* Fake OpenAI-compatible endpoint (no CORS headers on purpose)        */
/* ------------------------------------------------------------------ */

function startFakeEndpoint() {
  const seen = []
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      seen.push({ url: request.url, headers: request.headers, body })
      response.writeHead(200, {
        // Deliberately no access-control-* headers: only a main-process request
        // can read this. A renderer fetch would be blocked by CORS.
        'content-type': 'application/json',
      })
      response.end(
        JSON.stringify({
          id: 'chatcmpl-electron-check',
          object: 'chat.completion',
          model: 'electron-check-model',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: EXAMPLE_QUESTIONS_JSON },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 },
        }),
      )
    })
  })
  return new Promise((resolveServer) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolveServer({ port, seen, close: () => server.close() })
    })
  })
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

function resolveExecutable() {
  const explicit = value('exe')
  if (explicit) return resolve(ROOT, explicit)
  if (flag('from-exe')) {
    if (!existsSync(RELEASE)) throw new Error('release/ does not exist yet â€?run the packaging step')
    const portable = readdirSync(RELEASE).find((name) => /portable\.exe$/i.test(name))
    if (!portable) throw new Error('no *-portable.exe in release/')
    return join(RELEASE, portable)
  }
  const unpacked = join(RELEASE, 'win-unpacked', 'IELTS-Reading-Mock.exe')
  if (!existsSync(unpacked)) throw new Error(`missing ${unpacked} â€?run the packaging step`)
  return unpacked
}

function launch(exePath, userDataDir) {
  const port = nextPort++
  const env = {
    ...process.env,
    IELTS_USER_DATA_DIR: userDataDir,
    IELTS_REMOTE_DEBUGGING_PORT: String(port),
  }
  // Some shells (CI, editor terminals) export this; with it set, Electron runs
  // as a plain Node process instead of starting the app.
  delete env.ELECTRON_RUN_AS_NODE

  // `--no-sandbox` is only needed where Chromium's sandbox cannot initialise
  // (locked-down session, some VMs): there the app exits with 0x80000003 before
  // any app code runs. It is a launch switch, never a package default.
  const switches = [`--remote-debugging-port=${port}`]
  if (flag('no-sandbox')) switches.push('--no-sandbox')

  const child = spawn(exePath, switches, {
    // The app is a GUI process; nothing to pipe. `ignore` also keeps this
    // working under a restricted token.
    stdio: 'ignore',
    env,
  })
  const exited = new Promise((resolveExit) => child.once('exit', (code) => resolveExit(code)))
  return { child, port, exited, switches }
}

async function shutdown(cdp, session, label) {
  try {
    await cdp.send('Runtime.evaluate', { expression: 'window.close()' })
  } catch {
    // Window already gone.
  }
  cdp.close()
  const exited = await Promise.race([session.exited.then(() => true), sleep(12000).then(() => false)])
  if (!exited) {
    check(`${label}: the app exits when its window closes`, false, 'still running, killing')
    spawn('taskkill', ['/IM', 'IELTS-Reading-Mock.exe', '/F'], { stdio: 'ignore' })
    await sleep(1200)
  } else {
    check(`${label}: the app exits when its window closes`, true)
  }
}

/* ------------------------------------------------------------------ */
/* Steps                                                               */
/* ------------------------------------------------------------------ */

let shotMenu = null
let shotExam = null
let shotGenerate = null

async function firstRun(profile, exePath) {
  const session = launch(exePath, profile)
  const cdp = await Cdp.connect(session.port)

  const title = await evaluate(cdp, 'document.title')
  check('window title is the exam-style title', title.startsWith('IELTS Reading'), title)

  const rootFilled = await waitFor(cdp, '.menu-start', 20000)
  check('the bundled interface rendered the main menu', rootFilled)

  const storage = await evaluate(cdp, 'window.__ieltsDesktopStorage')
  check(
    'progress is stored by the desktop app (file-backed store installed)',
    Boolean(storage && storage.installed),
    JSON.stringify(storage),
  )
  const storePath = storage?.path ?? ''
  check(
    'the store lives in the user data folder, not in the app folder',
    storePath.startsWith(profile) && /storage\.json$/i.test(storePath),
    storePath,
  )

  const shimWritable = await evaluate(
    cdp,
    `(() => { try { localStorage.setItem('__probe', '1'); const ok = localStorage.getItem('__probe') === '1'; localStorage.removeItem('__probe'); return ok } catch { return false } })()`,
  )
  check('the localStorage API still behaves like localStorage', shimWritable)

  shotMenu = await cdp.screenshot('13-electron-main-menu.png')
  check('screenshot of the packaged main menu', Boolean(shotMenu), shotMenu.replace(ROOT, '.'))

  // --- answer a real paper -------------------------------------------------
  await click(cdp, '.menu-start')
  const prepReady = await waitFor(cdp, '.prep-begin')
  check('START opens the pre-game lobby', prepReady)

  await click(cdp, '.prep-begin')
  const examReady = await waitFor(cdp, '#question-1')
  check('Begin Test opens the computer-delivered exam view', examReady)

  const articleId = await evaluate(
    cdp,
    `JSON.parse(localStorage.getItem('ielts-reading:active-article') ?? 'null') ??
      JSON.parse(localStorage.getItem('ielts-reading:library'))[0].id`,
  )
  check('the active article id is readable from the store', typeof articleId === 'string' && articleId.length > 0, articleId)

  const kinds = []
  for (const number of [1, 2, 3]) {
    const kind = await answerQuestion(cdp, number)
    kinds.push(`Q${number}:${kind}`)
    if (kind === 'select') await pickFirstListOption(cdp)
    await sleep(200)
  }
  check(
    'every question type in the paper can be answered',
    kinds.every((entry) => !entry.endsWith(':unknown') && !entry.endsWith(':missing')),
    kinds.join(' '),
  )
  await sleep(300)

  const answersKey = `${articleId}:answers`
  const answers = await evaluate(
    cdp,
    `localStorage.getItem(${JSON.stringify(answersKey)})`,
  )
  const filled = (() => {
    try {
      return Object.values(JSON.parse(answers ?? '{}')).filter((value) => String(value ?? '').trim()).length
    } catch {
      return 0
    }
  })()
  check(
    'answers are written as the exam is taken',
    filled >= 1,
    `${filled} answered, payload ${answers}`,
  )

  const markedKey = `${articleId}:marked`
  const markButton = await evaluate(
    cdp,
    `(() => {
      const button = [...document.querySelectorAll('.nav-right .btn, .nav-left .btn, button')]
        .find((node) => (node.textContent || '').trim() === 'Mark')
      if (!button) return false
      button.click()
      return true
    })()`,
  )
  await sleep(300)
  const marked = await evaluate(cdp, `localStorage.getItem(${JSON.stringify(markedKey)})`)
  check('the Mark button persists the review flag', markButton ? typeof marked === 'string' : true, marked)

  shotExam = await cdp.screenshot('14-electron-exam.png')
  check('screenshot of the packaged exam view', Boolean(shotExam), String(shotExam).replace(ROOT, '.'))

  await shutdown(cdp, session, 'first run')

  // The file itself must exist and hold the answers key.
  const storeFile = join(profile, 'storage.json')
  check('storage.json was created', existsSync(storeFile), storeFile)
  if (existsSync(storeFile)) {
    const raw = readFileSync(storeFile, 'utf8')
    const decoded = JSON.parse(raw)
    check(
      'storage.json holds the answer payload',
      Boolean(decoded?.data?.[answersKey]) && raw.length > 100,
      `${Math.round(raw.length / 1024)} KB, ${decoded?.keys} keys`,
    )
  }

  return { answers, answersKey, articleId }
}

async function secondRun(profile, exePath, before) {
  const session = launch(exePath, profile)
  const cdp = await Cdp.connect(session.port)
  await waitFor(cdp, '.menu-start', 20000)

  const reopened = await evaluate(cdp, `localStorage.getItem(${JSON.stringify(before.answersKey)})`)
  check(
    'progress survives closing and reopening the app',
    Boolean(reopened) && reopened === before.answers,
    reopened === before.answers ? 'identical payload' : `was ${reopened}`,
  )

  await click(cdp, '.menu-start')
  await waitFor(cdp, '.prep-begin')
  await click(cdp, '.prep-begin')
  await waitFor(cdp, '#question-1')
  const restored = await evaluate(
    cdp,
    `(() => ({
       checked: document.querySelectorAll('.options .option input:checked').length,
       blanks: [...document.querySelectorAll('.blank-input')].filter((input) => input.value.trim()).length,
       selects: [...document.querySelectorAll('.answer-select-value')].filter((node) => !node.classList.contains('is-placeholder')).length,
     }))()`,
  )
  check(
    'the reopened exam shows the saved work',
    restored.checked + restored.blanks + restored.selects >= 1,
    `${restored.checked} option(s), ${restored.blanks} blank(s), ${restored.selects} list answer(s)`,
  )

  await shutdown(cdp, session, 'second run')
}

async function aiRun(profile, exePath) {
  const endpoint = await startFakeEndpoint()
  const session = launch(exePath, profile)
  const cdp = await Cdp.connect(session.port)
  await waitFor(cdp, '.menu-start', 20000)

  await click(cdp, '.menu-start')
  await waitFor(cdp, '.prep-begin')
  await clickByText(cdp, '.prep-secondary .btn', 'Generate questions')
  const generateReady = await waitFor(cdp, '.generate-actions')
  check('the generation view opens in the packaged app', generateReady)

  const desktopCopy = await textOf(cdp, '.panel-sub')
  check(
    'the view tells the truth about who sends the request',
    desktopCopy.includes('desktop app'),
    desktopCopy.slice(0, 80),
  )

  // Ask for the mix the bundled example happens to have: 2 multiple choice + 2
  // sentence completion. Then the fake model answer is a perfect match.
  await setValue(cdp, '[data-type-count="select"]', '0')
  await setValue(cdp, '[data-type-count="radio"]', '2')
  await setValue(cdp, '[data-type-count="text"]', '2')
  await sleep(200)

  const total = await evaluate(cdp, `document.querySelector('[data-total-questions]').dataset.totalQuestions`)
  check('the question mix updates to 4 questions', total === '4', total)

  await setField(cdp, 'Base URL', `http://127.0.0.1:${endpoint.port}`)
  await setField(cdp, 'Model', 'electron-check-model')
  await setValue(cdp, 'input[type="password"]', 'sk-electron-check')

  const endpointLine = await textOf(cdp, '.generate-endpoint')
  check(
    'the request route is derived from the Base URL',
    endpointLine.includes(`127.0.0.1:${endpoint.port}/chat/completions`),
    endpointLine,
  )

  await clickByText(cdp, '.generate-actions .btn', 'Generate questions')
  const previewed = await waitFor(cdp, '.generate-preview', 45000)
  check('the generated set comes back and renders a preview', previewed)

  if (previewed) {
    const mixOk = await exists(cdp, '[data-mix="ok"]')
    check('the generated set matches the requested mix', mixOk)
    const summary = await textOf(cdp, '.generate-preview-summary')
    check(
      'the preview shows 2 groups and 4 questions',
      summary.includes('4 questions') && summary.includes('2 groups'),
      summary.replace(/\s+/g, ' '),
    )
    shotGenerate = await cdp.screenshot('15-electron-generate.png')
    check('screenshot of the packaged generation view', Boolean(shotGenerate), String(shotGenerate).replace(ROOT, '.'))
  } else {
    const failure = await textOf(cdp, '.generate-notice-error')
    check('generation reported a failure instead', false, failure)
  }

  check('the endpoint received exactly one request', endpoint.seen.length === 1, `${endpoint.seen.length} request(s)`)
  const request = endpoint.seen[0]
  if (request) {
    check(
      'the API key reached the endpoint from the main process',
      request.headers.authorization === 'Bearer sk-electron-check',
      request.headers.authorization,
    )
    check(
      'the request body carries the model and both messages',
      request.body.includes('electron-check-model') && request.body.includes('"messages"'),
      `${Math.round(request.body.length / 1024)} KB body`,
    )
  }

  await shutdown(cdp, session, 'AI run')
  endpoint.close()
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

const exePath = resolveExecutable()
console.log(`Checking packaged app: ${exePath}`)
console.log(`Profile: ${TEMP_PROFILE}`)
console.log(`Launch switches: ${flag('no-sandbox') ? '--no-sandbox ' : ''}--remote-debugging-port=<n>\n`)

rmSync(TEMP_PROFILE, { recursive: true, force: true, maxRetries: 3 })
mkdirSync(TEMP_PROFILE, { recursive: true })

try {
  const before = await firstRun(TEMP_PROFILE, exePath)
  await secondRun(TEMP_PROFILE, exePath, before)
  await aiRun(TEMP_PROFILE, exePath)
} catch (error) {
  console.error('\nThe check could not finish:', error?.message ?? error)
  failures += 1
}

console.log('')
console.log(`${results.length - failures}/${results.length} checks passed`)
if (failures > 0) {
  console.log('\nFailed checks:')
  for (const result of results.filter((entry) => !entry.passed)) {
    console.log(`  - ${result.label}${result.detail === undefined ? '' : ` (${result.detail})`}`)
  }
}
process.exit(failures === 0 ? 0 : 1)
