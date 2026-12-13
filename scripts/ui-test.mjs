/**
 * End-to-end UI test for the IELTS reading mock.
 *
 * The assertions run *inside the real page* in headless Chrome, against the
 * production build loaded over file://, and the results are read back out of
 * the rendered DOM. Every check therefore exercises the actual React app with
 * real DOM events, and the test needs no browser automation dependency, no
 * DevTools connection and no network.
 *
 *   node scripts/ui-test.mjs
 *
 * Run 1 (fresh profile) walks the whole flow: main menu, import, the exam
 * interface for both a question-less and a question-bearing passage, the
 * history log and article deletion.
 * Run 2 reloads with the same profile to prove everything survives a refresh.
 * Run 3 captures screenshots into screenshots/.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const SHOT_DIR = join(ROOT, 'screenshots')
const PROFILE_DIR = join(ROOT, '.chrome-profile')
const VIRTUAL_TIME_MS = 120000

const BUILTIN_TITLE = 'Charting the Deep: How Sound Reveals the Ocean'

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
]

const CHROME = CHROME_CANDIDATES.find((candidate) => existsSync(candidate))
if (!CHROME) {
  console.error('No Chrome or Edge executable found')
  process.exit(1)
}

const FLAGS = [
  '--headless=new',
  '--no-proxy-server',
  '--disable-extensions',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  '--allow-file-access-from-files',
  '--window-size=1600,1000',
  `--user-data-dir=${PROFILE_DIR}`,
]

/**
 * The app honours `prefers-reduced-motion`, so most runs force it on to keep
 * question-jump scrolling instant and the view transition out of the way.
 * The transition check runs both ways.
 */
const REDUCED_MOTION_FLAG = '--force-prefers-reduced-motion'

function chromeFlags({ reducedMotion = true } = {}) {
  return reducedMotion ? [...FLAGS, REDUCED_MOTION_FLAG] : [...FLAGS]
}

/* ================================================================== */
/* In-page assertions                                                  */
/* ================================================================== */

/**
 * Fold every non-ASCII character into a \\uXXXX escape.
 *
 * The harness is injected inline into `dist/index.html`, which declares no
 * charset ahead of the injected script. A raw non-ASCII byte there makes Chrome
 * fall back to Windows-1252, corrupting the script; because the corruption is
 * silent, the run simply produces no results. Escaping keeps the injected
 * document pure ASCII, and the escape sequences are decoded by the JS parser
 * before the strings are ever used.
 */
function toAsciiEscapes(text) {
  // Surrogate pairs are handled naturally: each half becomes its own \uXXXX
  // escape, and the parser recombines them.
  return text.replace(/[\u007f-\uffff]/g, (char) => {
    const hex = char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
    return `\\u${hex}`
  })
}

// String.raw keeps the escapes and the ${...} holes exactly as written, so the
// only transformation applied below is the ASCII folding.
const HARNESS_SOURCE = String.raw`
const results = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const $ = (s) => document.querySelector(s)
const $$ = (s) => Array.from(document.querySelectorAll(s))
const text = (el) => (el ? el.textContent.trim() : null)

const mode = new URLSearchParams(location.search).get('mode') ?? 'flow'
const reportMode =
  mode === 'flow' ||
  mode === 'restore' ||
  mode === 'motion' ||
  mode === 'seed-legacy' ||
  mode === 'legacy' ||
  mode === 'timeup'

// Results are published into the DOM after every check, so a dump taken before
// the run finishes still shows exactly how far it got.
const pre = document.createElement('pre')
pre.id = 'harness-output'
pre.style.display = 'none'
if (reportMode) document.body.appendChild(pre)

function publish() {
  if (!reportMode) return
  const bytes = new TextEncoder().encode(JSON.stringify(results))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  pre.textContent = btoa(binary)
}

const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail: String(detail ?? '') })
  publish()
}

// A harness that dies silently is the most expensive kind of failure: no
// results are published at all, and the dump gives no clue why. Report the
// crash as a result instead.
window.addEventListener('error', (event) => {
  check('harness: uncaught error', false, String(event.message) + ' @ ' + String(event.lineno))
})
window.addEventListener('unhandledrejection', (event) => {
  check('harness: unhandled rejection', false, String(event.reason && event.reason.message))
})

async function waitFor(fn, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    try { const v = fn(); if (v) return v } catch (e) { /* keep waiting */ }
    await sleep(120)
  }
  return null
}

async function step(name, fn) {
  // The stage is published too: if the run dies mid-way, the dump shows how far
  // it got instead of leaving an empty result set.
  if (reportMode) pre.dataset.stage = name
  try { await fn() } catch (error) { check(name + ' threw', false, error.message) }
  publish()
}

function clickByText(selector, needle) {
  const el = $$(selector).find((e) => e.textContent.includes(needle))
  if (!el) {
    const seen = $$(selector).map((e) => e.textContent.trim()).join(' | ')
    throw new Error('no ' + selector + ' containing "' + needle + '" - saw: [' + seen + ']')
  }
  el.click()
  return el
}
function rowFor(title) {
  const row = $$('.article-row').find((r) => text(r.querySelector('.article-title')) === title)
  if (!row) throw new Error('no article row titled "' + title + '"')
  return row
}

async function setNativeValue(el, value) {
  if (!el) throw new Error('missing input to fill')
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  await sleep(220)
}

async function selectInParagraph(index, from, to) {
  const textEl = $$('.para')[index].querySelector('[data-para-text]')
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT)
  const nodes = []
  let node
  while ((node = walker.nextNode())) nodes.push(node)
  const target = nodes.find((n) => n.data.length >= to) ?? nodes[0]
  const range = document.createRange()
  range.setStart(target, Math.min(from, target.data.length - 1))
  range.setEnd(target, Math.min(to, target.data.length))
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  const rect = range.getBoundingClientRect()
  textEl.dispatchEvent(new MouseEvent('mouseup', {
    bubbles: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }))
  await sleep(260)
}

function storedArticle(id) {
  const library = JSON.parse(localStorage.getItem('ielts-reading:library') || '[]')
  return library.filter((a) => a.id === id)[0] || null
}

function storedArticleByTitle(title) {
  const library = JSON.parse(localStorage.getItem('ielts-reading:library') || '[]')
  return library.filter((a) => a.title === title)[0] || null
}

/** The checked question types of an article, as stored. */
function storedScope(id) {
  const article = storedArticle(id)
  return article ? JSON.stringify(article.questionScope) : 'missing'
}

/**
 * Everything on screen that would give the answer key away.
 *
 * Text answers and locating sentences are searched for literally: they are
 * authored as tokens that appear nowhere else. Choice answers have to be on
 * screen as option values, so those are checked structurally instead - nothing
 * may single one option out.
 */
function answerLeaks(secrets) {
  const leaks = []
  // Only the React root: the harness script itself lives in <body> and would
  // otherwise match its own search strings.
  const root = $('#root') || document.body
  const bodyText = root.textContent || ''
  const html = root.outerHTML
  for (const secret of secrets) {
    if (bodyText.indexOf(secret) !== -1) leaks.push('"' + secret + '"')
  }
  for (const selector of [
    '[data-answer]',
    '[data-correct]',
    '.is-answer',
    '.is-correct',
    '.answer-key',
    '.correct-option',
  ]) {
    const found = $$(selector)
    if (found.length > 0) leaks.push(selector + ' x' + found.length)
  }
  if (html.indexOf('ZZEVIDENCE') !== -1) leaks.push('evidence token in markup')
  if (html.toLowerCase().indexOf('locating sentence') !== -1) leaks.push('evidence label')
  if (html.toLowerCase().indexOf('explanation') !== -1) leaks.push('explanation label')
  return leaks
}

/**
 * One string per option row of a question, covering everything that could
 * distinguish the correct option before the candidate has chosen.
 */
function optionSignatures(questionNumber) {
  return $$('#question-' + questionNumber + ' .option').map((row) => {
    const input = row.querySelector('input')
    return [
      row.className,
      input ? input.className : 'no-input',
      input ? String(input.checked) : 'no-input',
    ].join('|')
  })
}

/** START on the main menu now lands on the pre-game lobby. */
async function openPrep() {
  if ($('.view-prep')) return
  // Any other screen routes back to the menu through .btn-menu (the lobby, the
  // read view, generation, history, settings all use it).
  const menuButton = $('.btn-menu')
  if (!$('.view-menu') && menuButton) {
    menuButton.click()
    await waitFor(() => $('.view-menu'), 8000)
  }
  $('.menu-start').click()
  await waitFor(() => $('.view-prep'), 8000)
  await sleep(250)
}

async function beginTest() {
  $('.prep-begin').click()
  await waitFor(() => $('.app'))
  await sleep(300)
}

async function enterExam() {
  await openPrep()
  await beginTest()
}

/**
 * The lobby puts its secondary routes in the warning card when the passage has
 * no questions, and in the row under Begin Test when it does. Pick whichever
 * is present so the helpers work in both states.
 */
function secondaryScope() {
  return $('.prep-warning-actions') ? '.prep-warning-actions .btn' : '.prep-secondary .btn'
}

async function openReadOnly() {
  await openPrep()
  clickByText(secondaryScope(), 'Read passage only')
  await waitFor(() => $('.read-app'))
  await sleep(250)
}

async function openGenerate() {
  await openPrep()
  clickByText(secondaryScope(), 'Generate questions')
  const ready = await waitFor(() => $('.generate-actions'), 8000)
  if (!ready) {
    throw new Error(
      'the generation view did not open; prep=' + !!$('.view-prep') +
        ' warning=' + !!$('.prep-warning') + ' menu=' + !!$('.view-menu'),
    )
  }
  await sleep(250)
}

/**
 * Point the generation view at a scripted, offline stand-in for the endpoint.
 *
 * window.__IELTS_LLM_MOCK__ is read by the app itself (see lib/mockChat), so the
 * run drives the real component: real buttons, real request building, real
 * validation - just no key and no network. The API key still has to be typed,
 * because refusing to generate without one is part of what is being tested.
 */
async function openGenerateMock(scenario) {
  window.__IELTS_LLM_MOCK__ = scenario
  if ($('.generate-actions')) {
    // Menu leaves the lobby chain for the main menu, so the next open starts
    // from a clean screen rather than an existing preview.
    clickByText('.btn-menu', 'Menu')
    await waitFor(() => $('.view-menu'))
    await sleep(150)
  }
  await openGenerate()
}

async function openImportQuestions() {
  await openPrep()
  clickByText(secondaryScope(), 'Import questions')
  await waitFor(() => $('.textarea-json'))
  await sleep(250)
}

async function backToMenu() {
  $('.btn-menu').click()
  await waitFor(() => $('.view-menu'))
  await sleep(200)
}

let storageOk = true
try { window.localStorage.setItem('__probe', '1'); window.localStorage.removeItem('__probe') }
catch (e) { storageOk = false }

const IMPORT_TITLE = 'Ocean Currents'
// NOTE: the harness source is a String.raw template, so these must be written
// as \\n escapes for the *browser* to interpret - writing a literal newline
// inside a JS string literal would be a syntax error there.
const IMPORT_BODY = IMPORT_TITLE + '\n\n' +
  'Surface currents are driven mainly by wind.\n\n' +
  'Deep currents are driven by differences in density.\n\n' +
  'Together they move heat around the planet.'

if (mode === 'shot-exam') {
  await waitFor(() => $('.menu-start'))
  await enterExam()
} else if (mode === 'shot-prep') {
  await waitFor(() => $('.menu-start'))
  await openPrep()
  await sleep(500)
} else if (mode === 'shot-read') {
  await waitFor(() => $('.menu-start'))
  await openReadOnly()
  await sleep(500)
} else if (mode === 'shot-generate') {
  await waitFor(() => $('.menu-start'))
  await openGenerate()
  await sleep(500)
} else if (mode === 'shot-generate-preview') {
  // A generated, validated set rendered in the preview panel.
  await waitFor(() => $('.menu-start'))
  await openPrep()
  clickByText(secondaryScope(), 'Generate questions')
  await waitFor(() => $('.generate-actions'))
  await setNativeValue($('.view-body input[type="password"]'), 'sk-screenshot-key')
  clickByText('.generate-actions .btn', 'Generate questions')
  await waitFor(() => $('[data-preview="ok"]'), 30000)
  await sleep(400)
  // Bring the review panel to the top so the shot shows the accepted set and
  // the action row rather than the (already documented) configuration form.
  const preview = $('.generate-preview')
  if (preview) preview.scrollIntoView({ block: 'start' })
  await sleep(600)
} else if (mode === 'shot-mix-mismatch') {
  // The "the model did not follow your mix" report, with its deviation table.
  await waitFor(() => $('.menu-start'))
  await openPrep()
  clickByText(secondaryScope(), 'Generate questions')
  await waitFor(() => $('.generate-actions'))
  await setNativeValue($('.view-body input[type="password"]'), 'sk-screenshot-key')
  clickByText('.generate-actions .btn', 'Generate questions')
  await waitFor(() => $('[data-mix="mismatch"]'), 30000)
  await sleep(400)
  const report = $('[data-mix="mismatch"]')
  if (report) report.scrollIntoView({ block: 'center' })
  await sleep(600)
} else if (mode === 'shot-exam-select') {
  // The custom answer list, drawn open so the styling is visible.
  await waitFor(() => $('.menu-start'))
  await enterExam()
  await sleep(300)
  const trigger = $('.answer-select')
  if (trigger) trigger.click()
  await sleep(500)
} else if (mode === 'shot-prep-multi') {
  // Two question types checked at once, which is the point of this stage.
  await waitFor(() => $('.menu-start'))
  await openPrep()
  $$('.prep-scope-input')[1].click()
  await sleep(300)
  $$('.prep-scope-input')[2].click()
  await sleep(600)
} else if (mode === 'shot-result') {
  // The marked paper. The shipped example set is imported first, so the report
  // has a locating sentence and an author explanation to reveal.
  await waitFor(() => $('.menu-start'))
  await openImportQuestions()
  clickByText('.import-q-toolbar .btn', 'Load example')
  await sleep(350)
  clickByText('.modal-lg .modal-actions .btn-primary', 'questions')
  await sleep(550)
  // An earlier shot may have narrowed the scope; the whole paper is wanted.
  if ($('.prep-scope-all') && text($('.prep-scope-all')) === 'Clear all') {
    clickByText('.prep-scope-all', 'Clear all')
    await sleep(300)
  }
  await beginTest()
  $$('#question-1 .option input')[0].click()
  await sleep(150)
  $$('#question-2 .option input')[0].click()
  await sleep(150)
  await setNativeValue($('#question-3 .blank-input'), 'Wind')
  clickByText('.nav-right .btn', 'Submit')
  await sleep(300)
  clickByText('.modal .btn-primary', 'Submit and see results')
  await waitFor(() => $('.view-result'), 8000)
  await sleep(300)
  clickByText('[data-result-toggle="1"]', 'Show explanation')
  await sleep(200)
  clickByText('[data-result-toggle="3"]', 'Show explanation')
  await sleep(700)
} else if (mode === 'shot-import') {
  await waitFor(() => $('.menu-start'))
  await openImportQuestions()
  // A payload whose second question has an answer that is not among its own
  // options, so the shot shows the path-precise error report.
  await setNativeValue(
    $('.textarea-json'),
    JSON.stringify(
      [
        {
          rangeLabel: 'Questions 1\u20132',
          instruction:
            'Do the following statements agree with the information given in the passage? Write TRUE, FALSE or NOT GIVEN.',
          questions: [
            {
              number: 1,
              type: 'radio',
              prompt: 'Surface currents are powered mainly by wind.',
              options: ['TRUE', 'FALSE', 'NOT GIVEN'],
              answer: 'TRUE',
              evidence: 'Surface currents are driven mainly by wind.',
            },
            {
              number: 2,
              type: 'radio',
              prompt: 'Deep currents are caused by the gravity of the moon.',
              options: ['TRUE', 'FALSE', 'NOT GIVEN'],
              answer: 'MAYBE',
            },
          ],
        },
      ],
      null,
      2,
    ),
  )
  await sleep(600)
} else if (mode === 'motion') {
  await waitFor(() => $('.view-menu'))
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const root = $('.view-menu')
  const style = getComputedStyle(root)

  check('the view root carries the transition class', root.classList.contains('view-enter'))
  check(
    reduced
      ? 'reduced motion: the view transition is switched off'
      : 'the view transition animates',
    reduced ? style.animationName === 'none' : style.animationName === 'view-enter',
    'reduced=' + reduced + ' animation=' + style.animationName,
  )

  if (!reduced) {
    check('the transition is short (180-220ms)', style.animationDuration === '0.2s', style.animationDuration)
    check('the transition adds no delay', style.animationDelay === '0s', style.animationDelay)
    check('the transition does not linger after it ends',
      style.animationFillMode === 'none', style.animationFillMode)
    check('exactly one view root is animated at a time',
      $$('.view-enter').length === 1, $$('.view-enter').length + ' animated roots')
  }

  $('.menu-start').click()
  await waitFor(() => $('.view-prep'))
  check('the lobby root animates in as well',
    $('.view-prep').classList.contains('view-enter'))
  check('still only one animated root after the switch',
    $$('.view-enter').length === 1, $$('.view-enter').length + ' animated roots')
} else if (mode === 'seed-legacy') {
  // Write the question scope in the OLD single-value shape and stop. The next
  // run loads the page fresh with this profile, which is exactly what an
  // upgrade from the previous build looks like.
  await waitFor(() => $('.menu-start'))
  const library = JSON.parse(localStorage.getItem('ielts-reading:library') || '[]')
  const target = library.filter((article) => article.id === 'demo-passage-1')[0]
  check('legacy seed: the built-in article is in storage', !!target,
    library.map((article) => article.id).join(', '))
  if (target) {
    target.questionScope = 'radio'
    localStorage.setItem('ielts-reading:library', JSON.stringify(library))
  }
  const reRead = JSON.parse(localStorage.getItem('ielts-reading:library') || '[]')
  check('legacy seed: a single-value scope is now stored',
    !!reRead[0] && reRead[0].questionScope === 'radio',
    String(reRead[0] && reRead[0].questionScope))
} else if (mode === 'legacy') {
  // Same profile, fresh page: the old value has to come back as a checked box.
  await waitFor(() => $('.menu-start'))
  await openPrep()
  check('legacy: the old single-value scope opens as a checked type',
    $$('.prep-scope-input:checked').length === 1 &&
      $$('.prep-scope-option')[1].classList.contains('is-active') &&
      storedArticle('demo-passage-1').questionScope === 'radio',
    $$('.prep-scope-input:checked').length + ' checked, stored ' +
      String(storedArticle('demo-passage-1').questionScope))
  check('legacy: the migrated scope still drives the attempt',
    text($('.prep-scope-summary')) === '4 of 13 questions selected',
    text($('.prep-scope-summary')))
  await beginTest()
  const legacyNumbers = $$('.qnum-btn').map((b) => text(b))
  check('legacy: the migrated drill shows only that type',
    legacyNumbers.join(',') === '6,7,8,9', legacyNumbers.join(','))
  await backToMenu()

  // The next write is the list shape, so storage stops carrying the old value.
  await openPrep()
  $$('.prep-scope-option')[1].click()
  await sleep(300)
  check('legacy: the next write uses the list shape',
    storedScope('demo-passage-1') === '[]' &&
      text($('.prep-scope-summary')) === '13 of 13 questions selected',
    storedScope('demo-passage-1'))
  await backToMenu()
} else if (mode === 'timeup') {
  // The countdown reaches zero. The paper must hand itself in and land on the
  // report with the "time was up" banner. Runs on its own virtual-time budget
  // because it has to sit through a real one-minute countdown.
  await waitFor(() => $('.menu-start'))
  await openPrep()
  await setNativeValue($('#prep-minutes'), '1')
  await sleep(300)
  check('a one-minute paper is set up for the clock test',
    $('#prep-minutes').value === '1' && storedArticle('demo-passage-1').durationSec === 60,
    $('#prep-minutes').value + ' min / ' + String(storedArticle('demo-passage-1').durationSec))
  await beginTest()
  check('the one-minute paper starts at 01:00', text($('.timer-clock')) === '01:00',
    text($('.timer-clock')))
  $('.timer-controls button').click()
  await sleep(500)
  check('the clock is running', String(text($('.timer-controls button'))).indexOf('Pause') !== -1,
    text($('.timer-controls button')))

  // Sit through the countdown; the timer hands the paper in by itself.
  const landed = await waitFor(() => $('.view-result'), 90000)
  check('the clock running out opens the marked paper by itself', !!landed,
    'result=' + !!$('.view-result') + ' exam=' + !!$('.app'))
  check('the report explains that time ran out',
    !!$('[data-result-timeup]') &&
      String(text($('[data-result-timeup]'))).indexOf('Time was up') !== -1,
    text($('[data-result-timeup]')))
  check('the auto-submitted paper is marked',
    !!$('[data-result-score]') && text($('[data-result-score]')).indexOf(' / ') !== -1,
    text($('[data-result-score]')))
  check('an auto-submitted attempt is written to the history',
    JSON.parse(localStorage.getItem('ielts-reading:history') || '[]')
      .some((record) => record.articleId === 'demo-passage-1'),
    localStorage.getItem('ielts-reading:history'))

  // Put the passage back the way the screenshots expect to find it.
  clickByText('.view-header .btn-soft', 'Prepare')
  await waitFor(() => $('.view-prep'))
  await setNativeValue($('#prep-minutes'), '17')
  await sleep(300)
  check('the time limit is restored for the remaining runs',
    storedArticle('demo-passage-1').durationSec === 1020,
    String(storedArticle('demo-passage-1').durationSec))
} else if (mode === 'shot-history') {
  await waitFor(() => $('.menu-start'))
  clickByText('.menu-tile', 'History')
  await waitFor(() => $('.view-page'))
  await sleep(400)
} else if (mode === 'restore') {
  await waitFor(() => $$('.article-list li').length > 0)

  await step('reload: library', async () => {
    check('reload: the library survived the refresh',
      $$('.article-list li').length === 1, $$('.article-list li').length + ' articles')
    check('reload: the deleted article stayed deleted',
      text($('.article-title')).indexOf('Ocean Currents') === -1, text($('.article-title')))
    check('reload: the built-in article is still there',
      text($('.article-title')).indexOf('Charting the Deep') === 0, text($('.article-title')))
    check('reload: the last-practised stamp is shown',
      String(text($('.article-meta'))).indexOf('practised') !== -1, text($('.article-meta')))
  })

  await step('reload: exam progress', async () => {
    await enterExam()
    check('reload: the exam opens with the built-in question set',
      $$('.qnum-btn').length === 13, $$('.qnum-btn').length + ' question buttons')
    check('reload: all eight paragraphs are still there',
      $$('.para').length === 8, $$('.para').length + ' paragraphs')
    check('reload: the countdown uses the lobby time limit',
      text($('.timer-clock')) === '17:00', text($('.timer-clock')))
    check('reload: the highlight was restored', $$('mark.ann-hl').length === 1,
      $$('mark.ann-hl').length + ' highlights')
    check('reload: the answer was restored',
      $$('.qnum-btn[data-answered="true"]').length === 1,
      $$('.qnum-btn[data-answered="true"]').length + ' answered')
    check('reload: the marked question was restored', !!$('.qnum-btn[data-marked="true"]'))
    await backToMenu()
  })

  await step('reload: generation configuration', async () => {
    const storedLlm = JSON.parse(localStorage.getItem('ielts-reading:llm') || 'null')
    check('reload: the endpoint configuration survived',
      !!storedLlm && storedLlm.baseUrl === 'https://api.deepseek.com' &&
        storedLlm.model === 'deepseek-chat',
      JSON.stringify(storedLlm))
    check('reload: the API key is still nowhere in storage',
      Object.keys(localStorage).every(
        (key) => String(localStorage.getItem(key)).indexOf('sk-ui-test-key') === -1),
      Object.keys(localStorage).join(', '))

    // The form is empty after a real page load, then repopulated from storage.
    await openGenerate()
    check('reload: the generate form reopens with the saved endpoint',
      $('.view-body input[type="text"]').value === 'https://api.deepseek.com',
      $('.view-body input[type="text"]').value)
    check('reload: the generate form reopens with the saved model',
      $$('.view-body input[type="text"]')[1].value === 'deepseek-chat',
      $$('.view-body input[type="text"]')[1].value)
    check('reload: the question mix came back from storage',
      $$('[data-type-count]').map((input) => input.value).join(',') === '4,2,2' &&
        text($('[data-total-questions]')) === '8 questions in total',
      $$('[data-type-count]').map((input) => input.value).join(',') + ' -> ' +
        text($('[data-total-questions]')))
    check('reload: the API key field is empty after a reload',
      $('.view-body input[type="password"]').value === '',
      $('.view-body input[type="password"]').value)
    clickByText('.btn-menu', 'Menu')
    await waitFor(() => $('.view-menu'))
  })

  await step('reload: lobby settings', async () => {
    await openPrep()
    const statRow = (label) => $$('.prep-stat').filter((s) => s.textContent.indexOf(label) !== -1)[0]
    check('reload: the lobby time limit survived the refresh',
      String(text(statRow('Time limit'))).indexOf('17 min') !== -1, text(statRow('Time limit')))
    check('reload: the time limit is stored on the article',
      storedArticle('demo-passage-1').durationSec === 1020,
      String(storedArticle('demo-passage-1').durationSec))
    check('reload: the question scope survived the refresh',
      storedScope('demo-passage-1') === '[]',
      storedScope('demo-passage-1'))
    check('reload: the scope picker reopens unchecked (that is All)',
      $$('.prep-scope-input:checked').length === 0 &&
        text($('.prep-scope-summary')) === '13 of 13 questions selected',
      $$('.prep-scope-input:checked').length + ' checked / ' + text($('.prep-scope-summary')))
    check('reload: the lobby no longer claims there are no attempts',
      String(text(statRow('Last attempt'))).indexOf('No attempts yet') === -1,
      text(statRow('Last attempt')))
    await backToMenu()
    check('reload: Menu from the lobby reaches the main menu', !!$('.view-menu'))
  })

  await step('reload: history', async () => {
    clickByText('.menu-tile', 'History')
    await waitFor(() => $('.view-page'))
    const rows = $$('.record-row')
    check('reload: every recorded attempt survived', rows.length === 3,
      rows.length + ' records')
    check('reload: the marked retry is intact',
      text(rows[0].querySelector('.record-fraction')) === '5 / 5' &&
        text(rows[0].querySelector('.record-accuracy')) === '100%',
      text(rows[0].querySelector('.record-fraction')))
    check('reload: the first marked attempt is intact',
      text(rows[1].querySelector('.record-fraction')) === '3 / 5' &&
        text(rows[1].querySelector('.record-accuracy')) === '60%',
      text(rows[1].querySelector('.record-fraction')))
    check('reload: the hand-recorded attempt is intact',
      text(rows[2].querySelector('.record-fraction')) === '9 / 13' &&
        text(rows[2].querySelector('.record-accuracy')) === '69.2%',
      text(rows[2].querySelector('.record-fraction')))
  })
} else {
  await waitFor(() => $$('.article-list li').length > 0)

  await step('main menu', async () => {
    check('the app opens on the main menu, not the exam',
      !!$('.view-menu') && !$('.app'), 'menu=' + !!$('.view-menu') + ' exam=' + !!$('.app'))
    check('the menu shows the product title',
      text($('.menu-title')) === 'IELTS Reading Practice', text($('.menu-title')))
    check('a START button is present and enabled',
      !!$('.menu-start') && $('.menu-start').disabled === false)
    check('START reads START', text($('.action-primary-label')) === 'START', text($('.action-primary-label')))
    check('the library is seeded with the built-in sample',
      $$('.article-list li').length === 1, $$('.article-list li').length + ' articles')
    check('the article row shows paragraph and question counts',
      String(text($('.article-meta'))).indexOf('8 paragraphs') !== -1 &&
        String(text($('.article-meta'))).indexOf('13 questions') !== -1,
      text($('.article-meta')))
    check('START summarises the selection',
      String(text($('.menu-start-hint'))).indexOf('8 paragraphs') !== -1, text($('.menu-start-hint')))
    check('the history tile reports an empty log',
      String(text($$('.menu-tile')[0])).indexOf('No attempts recorded yet') !== -1,
      text($$('.menu-tile')[0]))
    check('the settings tile is offered',
      String(text($$('.menu-tile')[1])).indexOf('Settings') !== -1)
    check('candidate state storage is available', storageOk,
      storageOk ? 'localStorage writable' : 'localStorage unavailable')
  })

  await step('import a pasted passage', async () => {
    clickByText('.btn-toggle', 'Import article')
    await sleep(350)
    check('the import dialog opens', !!$('.modal-lg'))

    await setNativeValue($('.modal-lg .textarea'), IMPORT_BODY)
    await sleep(350)
    check('the first line is detected as the title',
      $('.modal-lg .input').value === IMPORT_TITLE, $('.modal-lg .input').value)
    check('the preview reports three paragraphs',
      String(text($('.import-preview-head'))).indexOf('3 paragraphs') !== -1,
      text($('.import-preview-head')))
    check('the preview labels them A to C',
      String(text($('.import-preview-head'))).indexOf('A\u2013C') !== -1,
      text($('.import-preview-head')))

    clickByText('.modal-lg .btn-primary', 'Add to library')
    await sleep(450)
    check('the dialog closes after importing', !$('.modal-lg'))
    check('the library now lists two articles',
      $$('.article-list li').length === 2, $$('.article-list li').length + ' articles')
    check('the imported article becomes the selection',
      text($('.article-row.is-active .article-title')) === IMPORT_TITLE,
      text($('.article-row.is-active .article-title')))
    check('the imported article reports no questions yet',
      String(text($('.article-row.is-active .article-meta'))).indexOf('no questions yet') !== -1,
      text($('.article-row.is-active .article-meta')))
    check('START follows the new selection',
      String(text($('.menu-start-hint'))).indexOf('3 paragraphs') !== -1, text($('.menu-start-hint')))
  })

  await step('delete asks for confirmation', async () => {
    rowFor(IMPORT_TITLE).querySelector('.article-delete').click()
    await sleep(350)
    check('a confirmation dialog appears',
      !!$('.modal') && String(text($('.modal-title'))).indexOf('Remove this article') !== -1,
      text($('.modal-title')))
    clickByText('.modal .btn-soft', 'Cancel')
    await sleep(350)
    check('cancelling keeps the article',
      $$('.article-list li').length === 2, $$('.article-list li').length + ' articles')
  })

  await step('pre-game lobby: passage without questions', async () => {
    await openPrep()
    check('START opens the pre-game lobby, not the exam',
      !!$('.view-prep') && !$('.app'), 'prep=' + !!$('.view-prep') + ' exam=' + !!$('.app'))
    check('the lobby names the selected passage',
      text($('.prep-title')) === IMPORT_TITLE, text($('.prep-title')))

    const statRow = (label) => $$('.prep-stat').filter((s) => s.textContent.indexOf(label) !== -1)[0]
    check('the lobby reports the passage has no questions',
      String(text(statRow('Questions available'))).indexOf('None yet') !== -1,
      text(statRow('Questions available')))
    check('the lobby shows a No questions yet warning',
      !!$('.prep-warning') &&
        String(text($('.prep-warning-head'))).indexOf('No questions yet') !== -1,
      text($('.prep-warning-head')))
    check('Begin Test is disabled without questions', $('.prep-begin').disabled === true)

    const warningButtons = $$('.prep-warning-actions .btn')
    check('the warning offers Import an article',
      warningButtons.some((b) => b.textContent.indexOf('Import an article') !== -1 && !b.disabled))
    check('the warning offers Import questions',
      warningButtons.some((b) => b.textContent.indexOf('Import questions') !== -1 && !b.disabled))
    check('the warning offers Read passage only',
      warningButtons.some((b) => b.textContent.indexOf('Read passage only') !== -1 && !b.disabled))
    check('the warning offers Generate questions, now enabled',
      warningButtons.some((b) => b.textContent.indexOf('Generate questions') !== -1 && !b.disabled))
    check('the warning explains what unlocks Begin Test',
      String(text($('.prep-warning-note'))).indexOf('unlocks') !== -1, text($('.prep-warning-note')))

    // Begin Test is disabled, so the empty answer pane stays unreachable.
    $('.prep-begin').click()
    await sleep(700)
    check('clicking the disabled Begin Test does not open the exam',
      !$('.app') && !!$('.view-prep'), 'exam=' + !!$('.app') + ' lobby=' + !!$('.view-prep'))

    const scopeField = $$('.prep-field').filter((f) => f.textContent.indexOf('Questions to practise') !== -1)[0]
    check('the scope field reports there is nothing to drill',
      String(text(scopeField)).indexOf('No question types available') !== -1, text(scopeField))
    check('the hint explains why Begin is disabled',
      String(text($('.prep-begin-hint'))).indexOf('disabled until') !== -1, text($('.prep-begin-hint')))

    // "Import an article" is the documented route out of a question-less passage.
    clickByText('.prep-warning-actions .btn', 'Import an article')
    await sleep(450)
    check('Import an article opens the importer over the main menu',
      !!$('.modal-lg') && !!$('.view-menu'),
      'dialog=' + !!$('.modal-lg') + ' menu=' + !!$('.view-menu'))
    clickByText('.modal-lg .btn-soft', 'Cancel')
    await sleep(350)
    check('cancelling the importer returns to the menu with the library intact',
      !$('.modal-lg') && $$('.article-list li').length === 2,
      $$('.article-list li').length + ' articles')
  })

  await step('read passage only', async () => {
    await openReadOnly()
    check('Read passage only opens the reading view', !!$('.read-app'))
    check('the reading view shows the passage',
      $$('.para').length === 3, $$('.para').length + ' paragraphs')
    check('the reading view has no answer pane', !$('.pane-answers'))
    check('the reading view has no question navigator', !$('.navigator'))
    check('the reading view has no countdown', !$('.timer-clock'))
    check('the reading view is labelled untimed',
      String(text($('.read-badge'))).indexOf('untimed') !== -1, text($('.read-badge')))

    await selectInParagraph(0, 0, 20)
    check('marking tools work in the reading view',
      $$('.selection-toolbar .tool-btn').length === 4,
      $$('.selection-toolbar .tool-btn').map((b) => b.textContent.trim()).join(' / '))
    if ($('.selection-toolbar')) {
      $$('.selection-toolbar .tool-btn')[0].click()
      await sleep(300)
    }
    check('a highlight can be applied in the reading view',
      $$('mark.ann-hl').length === 1, $$('mark.ann-hl').length + ' highlights')

    clickByText('.read-app .btn-menu', 'Prepare')
    await waitFor(() => $('.view-prep'))
    check('Prepare returns to the lobby from the reading view', !!$('.view-prep'))
  })

  await step('question generation: API configuration', async () => {
    await openGenerate()
    check('Generate questions opens the generation view', !!$('.generate-actions'))

    const labels = $$('.field-label').map((element) => text(element))
    check('the form asks for the API configuration',
      labels.indexOf('Base URL') !== -1 &&
        labels.indexOf('Model') !== -1 &&
        labels.indexOf('API key') !== -1,
      labels.join(' | '))
    check('the mix offers one count per question type',
      $$('[data-type-count]').length === 3 &&
        $$('[data-type-count]').map((input) => input.dataset.typeCount).join(',') ===
          'select,radio,text',
      $$('[data-type-count]').map((input) => input.dataset.typeCount).join(','))
    check('the default mix is 4 headings, 2 multiple choice and 2 completion',
      $$('[data-type-count]').map((input) => input.value).join(',') === '4,2,2',
      $$('[data-type-count]').map((input) => input.value).join(','))
    check('the total is the sum of the per-type counts',
      text($('[data-total-questions]')) === '8 questions in total' &&
        $('[data-total-questions]').dataset.totalQuestions === '8',
      text($('[data-total-questions]')))
    check('the defaults are DeepSeek and deepseek-chat',
      $('.view-body input[type="text"]').value === 'https://api.deepseek.com' &&
        $$('.view-body input[type="text"]')[1].value === 'deepseek-chat',
      $('.view-body input[type="text"]').value + ' / ' +
        $$('.view-body input[type="text"]')[1].value)
    check('the key field is a password input',
      $('.view-body input[type="password"]') !== null)
    check('the resolved request route is shown under the Base URL',
      String(text($('.generate-endpoint'))).indexOf('https://api.deepseek.com/chat/completions') !== -1,
      text($('.generate-endpoint')))
    check('the stored configuration is the safe half only',
      JSON.parse(localStorage.getItem('ielts-reading:llm') || 'null').baseUrl ===
        'https://api.deepseek.com' &&
        !JSON.stringify(localStorage.getItem('ielts-reading:llm')).includes('key'),
      String(localStorage.getItem('ielts-reading:llm')))
    check('the header names the endpoint family, not a placeholder',
      String(text($('.view-header .badge'))).indexOf('OpenAI-compatible') !== -1,
      text($('.view-header .badge')))
    check('the preview starts empty', !!$('.generate-placeholder'))
    check('there is nothing to save yet',
      $$('.generate-actions .btn').some(
        (b) => b.textContent.indexOf('Save to article') !== -1 && b.disabled,
      ))

    // --- the mix drives the total, and the total gates Generate ---
    await setNativeValue($('[data-type-count="select"]'), '1')
    await sleep(250)
    check('editing one type updates the total live',
      text($('[data-total-questions]')) === '5 questions in total',
      text($('[data-total-questions]')))
    check('a type with a count is marked active',
      $$('[data-mix-row].is-on').length === 3,
      $$('[data-mix-row]').map((row) => row.dataset.mixRow + '=' +
        row.classList.contains('is-on')).join(' '))

    await setNativeValue($('[data-type-count="select"]'), '0')
    await setNativeValue($('[data-type-count="radio"]'), '0')
    await setNativeValue($('[data-type-count="text"]'), '0')
    await sleep(300)
    check('an all-zero mix totals zero questions',
      text($('[data-total-questions]')) === '0 questions in total' &&
        $('[data-total-questions]').dataset.totalQuestions === '0',
      text($('[data-total-questions]')))
    check('a zero count marks that type inactive',
      $$('[data-mix-row].is-on').length === 0,
      $$('[data-mix-row].is-on').length + ' active rows')
    check('an all-zero mix explains why Generate is unavailable',
      !!$('[data-mix-problem]') &&
        String(text($('[data-mix-problem]'))).indexOf('at least one') !== -1,
      text($('[data-mix-problem]')))
    check('an all-zero mix disables Generate',
      $$('.generate-actions .btn').some(
        (b) => b.textContent.indexOf('Generate questions') !== -1 && b.disabled,
      ))

    // Put the shipped mix back for the remaining checks.
    await setNativeValue($('[data-type-count="select"]'), '4')
    await setNativeValue($('[data-type-count="radio"]'), '2')
    await setNativeValue($('[data-type-count="text"]'), '2')
    await sleep(300)
    check('the mix can be restored and Generate re-enabled',
      text($('[data-total-questions]')) === '8 questions in total' &&
        !$('[data-mix-problem]') &&
        $$('.generate-actions .btn').some(
          (b) => b.textContent.indexOf('Generate questions') !== -1 && !b.disabled,
        ),
      text($('[data-total-questions]')))

    // No key: the run must stop before any request, with a clear message.
    clickByText('.generate-actions .btn', 'Generate questions')
    await sleep(350)
    check('generating without a key explains itself',
      !!$('.generate-notice-error') &&
        String(text($('.generate-notice-error'))).indexOf('API key') !== -1,
      text($('.generate-notice-error')))
    check('nothing is generated and nothing is saved without a key',
      !$('[data-preview="ok"]') &&
        (storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups.length === 0)
    check('the failure does not close the view or clear the form',
      !!$('.generate-actions') && !!$('.view-body input[type="password"]'))

    clickByText('.generate-actions .btn', 'Paste JSON instead')
    await sleep(400)
    check('Paste JSON instead still opens the importer from here', !!$('.textarea-json'))
    clickByText('.modal-lg .btn-soft', 'Cancel')
    await sleep(350)
    check('cancelling the importer keeps the generation view open', !!$('.generate-actions'))

    clickByText('.view-header .btn-soft', 'Prepare')
    await waitFor(() => $('.view-prep'))
    check('Prepare returns to the lobby from the generation view', !!$('.view-prep'))
    // Every screen routes to the main menu through .btn-menu, whichever
    // container the screen uses for its top row.
    clickByText('.btn-menu', 'Menu')
    await waitFor(() => $('.view-menu'))
    check('Menu leaves the generation view for the main menu', !!$('.view-menu'))
  })

  await step('question generation: settings persistence', async () => {
    // The previous step left the app on the main menu.
    await openGenerate()
    await setNativeValue($('.view-body input[type="password"]'), 'sk-secret-tab-only')
    await setNativeValue($('.view-body input[type="text"]'), 'https://api.openai.com/v1')
    await setNativeValue($$('.view-body input[type="text"]')[1], 'gpt-4o-mini')
    // A mix with one type switched off, so the persisted shape is pinned too.
    await setNativeValue($('[data-type-count="select"]'), '3')
    await setNativeValue($('[data-type-count="radio"]'), '1')
    await setNativeValue($('[data-type-count="text"]'), '0')
    await sleep(400)

    const storedSettings = localStorage.getItem('ielts-reading:llm')
    check('the endpoint, model and per-type mix are persisted',
      !!storedSettings &&
        JSON.parse(storedSettings).baseUrl === 'https://api.openai.com/v1' &&
        JSON.parse(storedSettings).model === 'gpt-4o-mini' &&
        JSON.parse(storedSettings).typeCounts.select === 3 &&
        JSON.parse(storedSettings).typeCounts.radio === 1 &&
        JSON.parse(storedSettings).typeCounts.text === 0,
      String(storedSettings))
    check('the API key is nowhere in localStorage',
      Object.keys(localStorage).every((key) => String(localStorage.getItem(key)).indexOf('sk-secret') === -1),
      Object.keys(localStorage).join(', '))
    check('the key stays in the tab while it is typed',
      $('.view-body input[type="password"]').value === 'sk-secret-tab-only',
      $('.view-body input[type="password"]').value)

    // The reload itself is asserted in run 2 ("restore"), because reloading the
    // page from inside the harness would restart the harness.

    // Put the shipped defaults back so the remaining checks are unaffected.
    await setNativeValue($('.view-body input[type="text"]'), 'https://api.deepseek.com')
    await setNativeValue($$('.view-body input[type="text"]')[1], 'deepseek-chat')
    await setNativeValue($('[data-type-count="select"]'), '4')
    await setNativeValue($('[data-type-count="radio"]'), '2')
    await setNativeValue($('[data-type-count="text"]'), '2')
    await sleep(350)
  })

  await step('question generation: generate, review and save', async () => {
    await openGenerateMock('success')
    check('the view reports that the stub endpoint is in use',
      !!$('.generate-mock-note'))

    await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
    clickByText('.generate-actions .btn', 'Generate questions')
    await sleep(140)
    check('the loading state appears while the model is answering',
      !!$('.generate-loading') && String(text($('.generate-loading'))).indexOf('Cancel') !== -1,
      text($('.generate-loading')))

    await waitFor(() => $('[data-preview="ok"]'), 30000)
    check('the validated question set is previewed', !!$('[data-preview="ok"]'))
    check('the preview confirms the mix was followed',
      !!$('[data-mix="ok"]') &&
        String(text($('[data-mix="ok"]'))).indexOf('Matches your mix') !== -1,
      text($('[data-mix="ok"]')))
    check('the preview summarises the groups and question types',
      String(text($('.generate-preview-summary'))).indexOf('3 groups') !== -1 &&
        String(text($('.generate-preview-summary'))).indexOf('8 questions') !== -1 &&
        String(text($('.generate-preview-summary'))).indexOf('4 matching') !== -1 &&
        String(text($('.generate-preview-summary'))).indexOf('2 multiple choice') !== -1,
      text($('.generate-preview-summary')))
    check('the styled stub answers the requested 4/2/2 mix',
      $$('.generate-group').length === 3 &&
        $$('.generate-group')[0].querySelectorAll('.generate-question').length === 4 &&
        $$('.generate-group')[1].querySelectorAll('.generate-question').length === 2 &&
        $$('.generate-group')[2].querySelectorAll('.generate-question').length === 2,
      $$('.generate-group').map((group) => group.querySelectorAll('.generate-question').length)
        .join('+'))
    check('the fenced model output was unwrapped before validation',
      $$('.generate-group').length === 3, $$('.generate-group').length + ' groups')
    check('the preview keeps the answer keys in the DOM',
      $$('.generate-answer').length === 8, $$('.generate-answer').length + ' answers')
    check('the answers and locating sentences are collapsed by default',
      $('[data-preview="ok"]').dataset.answersHidden === 'true' &&
        $$('.generate-answer').every((line) => line.hidden) &&
        $$('.generate-evidence').every((line) => line.hidden),
      'hidden=' + $('[data-preview="ok"]').dataset.answersHidden)
    check('no option is highlighted as the answer while collapsed',
      $$('.generate-option.is-answer').length === 0,
      $$('.generate-option.is-answer').length + ' highlighted options')
    check('the hidden key is explained and offered as one click',
      !!$('.generate-answers-hidden') && text($('[data-answer-toggle]')) === 'Show answers',
      text($('[data-answer-toggle]')))
    check('no answer value is visible in the preview text',
      $$('.generate-answer').every((line) => !line.offsetParent) &&
        $$('.generate-answer').every((line) => !line.getClientRects().length),
      'all answer lines have no layout box')

    clickByText('[data-answer-toggle]', 'Show answers')
    await sleep(250)
    check('clicking Show answers expands the key',
      $('[data-preview="ok"]').dataset.answersHidden === 'false' &&
        $$('.generate-answer').every((line) => !line.hidden) &&
        $$('.generate-evidence').every((line) => !line.hidden),
      'hidden=' + $('[data-preview="ok"]').dataset.answersHidden)
    check('the expanded answers show the key values',
      $$('.generate-answer').map((line) => text(line)).join(' | ').indexOf('Answer:') !== -1 &&
        $$('.generate-answer').map((line) => text(line)).join(' | ').indexOf('TRUE') !== -1,
      text($$('.generate-answer')[0]))
    check('the matching answer is highlighted once revealed',
      $$('.generate-option.is-answer').length >= 1,
      $$('.generate-option.is-answer').length + ' highlighted options')
    check('every modelled question carries its locating sentence',
      $$('.generate-evidence').length === 8 &&
        $$('.generate-evidence.is-missing').length === 0,
      $$('.generate-evidence').length + ' evidence lines, ' +
        $$('.generate-evidence.is-missing').length + ' missing')

    clickByText('[data-answer-toggle]', 'Hide answers')
    await sleep(250)
    check('Hide answers collapses the key again',
      $$('.generate-answer').every((line) => line.hidden) &&
        $$('.generate-option.is-answer').length === 0 &&
        text($('[data-answer-toggle]')) === 'Show answers',
      'hidden=' + $('[data-preview="ok"]').dataset.answersHidden)
    check('a complete set raises no missing-evidence warnings',
      !$('.generate-warnings'))
    check('the raw model output is available for diagnosis',
      !!$('[data-raw="model-output"]') &&
        String(text($('[data-raw="model-output"]'))).indexOf('MAYBE') === -1 &&
        String(text($('[data-raw="model-output"]'))).length > 100,
      'length=' + String(text($('[data-raw="model-output"]'))).length)
    check('the raw output stays collapsed until it is asked for',
      $('[data-raw="model-output"]').hidden === true,
      String($('[data-raw="model-output"]').hidden))
    clickByText('.generate-raw-head .btn', 'Show raw output')
    await sleep(200)
    check('the raw output can be expanded',
      $('[data-raw="model-output"]').hidden === false &&
        String(text($('[data-raw="model-output"]'))).indexOf('TRUE') !== -1,
      'length=' + String(text($('[data-raw="model-output"]'))).length)
    check('saving is now available',
      $$('.generate-actions .btn').some(
        (b) => b.textContent.indexOf('Save to article') !== -1 && !b.disabled,
      ))

    clickByText('.generate-actions .btn', 'Save to article')
    await waitFor(() => $('.view-prep'))
    check('saving returns to the pre-game lobby', !!$('.view-prep'))
    check('the lobby is unlocked by the generated questions',
      $('.prep-begin').disabled === false)
    const statRow = (label) => $$('.prep-stat').filter((s) => s.textContent.indexOf(label) !== -1)[0]
    check('the lobby counts the generated questions',
      text(statRow('Questions available')) === 'Questions available8',
      text(statRow('Questions available')))
    check('the no-questions warning is gone', !$('.prep-warning'))

    const stored = storedArticleByTitle(IMPORT_TITLE)
    check('the generated set is written to the article',
      !!stored && stored.groups.length === 3 &&
        stored.groups.reduce((total, group) => total + group.questions.length, 0) === 8,
      stored ? stored.groups.length + ' groups' : 'missing')
    check('the stored set keeps the requested 4/2/2 mix',
      !!stored &&
        stored.groups[0].questions.length === 4 &&
        stored.groups[0].questions.every((question) => question.type === 'select') &&
        stored.groups[1].questions.length === 2 &&
        stored.groups[1].questions.every((question) => question.type === 'radio') &&
        stored.groups[2].questions.length === 2 &&
        stored.groups[2].questions.every((question) => question.type === 'text'),
      stored
        ? stored.groups.map((group) => group.questions[0].type + '×' + group.questions.length).join(' ')
        : 'missing')
    check('the stored questions keep their answers and evidence',
      !!stored &&
        stored.groups[1].questions[0].answer === 'TRUE' &&
        stored.groups[2].questions[0].evidence === 'Surface currents are driven mainly by wind.',
      stored ? String(stored.groups[1].questions[0].answer) : 'missing')

    await beginTest()
    check('the generated questions render in the exam',
      $$('.question').length === 8, $$('.question').length + ' questions')
    check('the navigator covers the generated questions',
      $$('.qnum-btn').map((b) => text(b)).join(',') === '1,2,3,4,5,6,7,8',
      $$('.qnum-btn').map((b) => text(b)).join(','))
    check('a generated true/false question shows its options',
      $$('#question-5 .option').length === 3, $$('#question-5 .option').length + ' options')
    check('a generated completion question shows an inline blank',
      !!$('#question-7 .blank-input'))
    check('a generated matching question uses the themed answer list',
      !!$('#question-1 .answer-select') && !!$('#question-1 .answer-options') === false)
    check('the generated group rubrics render',
      String(text($('.answers-body'))).indexOf('NO MORE THAN TWO WORDS') !== -1)
    await backToMenu()
  })

  await step('question generation: retry and failure handling', async () => {
    // 1. The first answer fails the structural check and the retry succeeds.
    await openGenerateMock('retry')
    await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
    clickByText('.generate-actions .btn', 'Generate questions')
    await waitFor(() => $('[data-preview="ok"]'), 30000)
    check('a rejected first answer is retried automatically',
      !!$('[data-preview="ok"]'))
    check('the retry is reported rather than hidden',
      !!$('.generate-notice') &&
        String(text($('.generate-notice'))).indexOf('was rejected') !== -1,
      text($('.generate-notice')))

    // 2. Discarding a preview must not touch the set that was saved earlier.
    clickByText('.generate-actions .btn', 'Discard')
    await sleep(300)
    check('discarding clears the preview', !$('[data-preview="ok"]') && !!$('.generate-placeholder'))
    check('discarding says the set was not saved',
      !!$('.generate-notice') &&
        String(text($('.generate-notice'))).indexOf('not saved') !== -1,
      text($('.generate-notice')))
    check('discarding leaves the saved question set alone',
      (storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups.length === 3,
      ((storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups || []).length + ' groups')

    // 3. Both attempts are rejected: show the problems and the raw answer.
    await openGenerateMock('invalid')
    await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
    clickByText('.generate-actions .btn', 'Generate questions')
    await waitFor(() => $('.generate-errors'), 30000)
    check('an invalid question set is rejected, not saved',
      !!$('.generate-errors') && !$('[data-preview="ok"]'))
    check('the validator names the exact JSON path',
      String(text($('.generate-errors'))).indexOf('groups[0].questions[0].answer') !== -1,
      text($('.generate-errors')))
    check('the rejection says it happened on both attempts',
      String(text($('.generate-errors .import-q-errors-head'))).indexOf('both attempts') !== -1,
      text($('.generate-errors .import-q-errors-head')))
    check('the raw model output is offered for diagnosis',
      !!$('[data-raw="model-output"]') &&
        String(text($('[data-raw="model-output"]'))).indexOf('MAYBE') !== -1,
      'raw length=' + String(text($('[data-raw="model-output"]'))).length)
    check('Save to article stays disabled after a rejection',
      $$('.generate-actions .btn').some(
        (b) => b.textContent.indexOf('Save to article') !== -1 && b.disabled,
      ))
    check('a rejection does not touch the question set that is already saved',
      (storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups.length === 3,
      ((storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups || []).length + ' groups')

    // 4. Transport failures get their own message and never throw.
    for (const [scenario, needle, label] of [
      ['http-error', 'HTTP 401', 'an HTTP failure'],
      ['network-error', 'Could not reach', 'an unreachable endpoint'],
    ]) {
      await openGenerateMock(scenario)
      await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
      clickByText('.generate-actions .btn', 'Generate questions')
      await waitFor(() => $('.generate-notice-error'), 30000)
      check(label + ' is reported in the view',
        String(text($('.generate-notice-error'))).indexOf(needle) !== -1,
        text($('.generate-notice-error')))
      check(label + ' leaves the view usable',
        !!$('.generate-actions') && !!$('.generate-placeholder'))
    }
  })

  await step('question generation: enforcing the requested mix', async () => {
    // 1. A well-formed answer whose counts ignore the mix is retried, not saved.
    await openGenerateMock('fix-mix')
    await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
    clickByText('.generate-actions .btn', 'Generate questions')
    await waitFor(() => $('[data-preview="ok"]'), 30000)
    check('a wrong mix is re-requested and the second answer is accepted',
      !!$('[data-preview="ok"]') && !!$('[data-mix="ok"]'))
    check('the mix retry is reported',
      !!$('.generate-notice') &&
        String(text($('.generate-notice'))).indexOf('was rejected') !== -1,
      text($('.generate-notice')))
    check('the accepted set matches the 4/2/2 mix',
      $$('.generate-group').map((group) => group.querySelectorAll('.generate-question').length)
        .join('+') === '4+2+2',
      $$('.generate-group').map((group) => group.querySelectorAll('.generate-question').length)
        .join('+'))

    // 2. A model that ignores the mix every time is reported, not saved.
    await openGenerateMock('wrong-mix')
    await setNativeValue($('.view-body input[type="password"]'), 'sk-ui-test-key')
    clickByText('.generate-actions .btn', 'Generate questions')
    await waitFor(() => $('[data-mix="mismatch"]'), 30000)
    check('a set that never matches the mix is refused',
      !!$('[data-mix="mismatch"]') && !$('[data-preview="ok"]'))
    check('the report says the model did not follow the mix',
      String(text($('.generate-mix-error-head'))).indexOf('did not follow your question mix') !== -1,
      text($('.generate-mix-error-head')))
    check('the report says the retry did not help',
      String(text($('.generate-mix-error-head'))).indexOf('re-requested once') !== -1,
      text($('.generate-mix-error-head')))
    check('the placeholder title names the mix failure',
      String(text($('.empty-state-title'))).indexOf('did not follow your question mix') !== -1,
      text($('.empty-state-title')))

    const rows = $$('[data-mismatch]')
    const cellsOf = (row) => Array.from(row.querySelectorAll('td')).map((cell) => text(cell))
    // An even spread of 8 over three types is 3/3/2: headings short by one,
    // multiple choice over by one, completion exactly right (so absent).
    check('the deviation table lists exactly the types that are off',
      rows.map((row) => row.dataset.mismatch).join(',') === 'select,radio',
      rows.map((row) => row.dataset.mismatch).join(','))
    check('the deviation table shows a shortfall with its size',
      cellsOf(rows[0]).join('|') === '4|3|-1 (too few)',
      cellsOf(rows[0]).join('|'))
    check('the deviation table shows an overrun with its size',
      cellsOf(rows[1]).join('|') === '2|3|+1 (too many)',
      cellsOf(rows[1]).join('|'))
    check('the type that matched is not listed as a deviation',
      !rows.some((row) => row.dataset.mismatch === 'text'),
      rows.map((row) => row.dataset.mismatch).join(','))
    check('the mix failure explains that nothing can be saved',
      String(text($('.generate-mix-error-text'))).indexOf('nothing can be saved') !== -1,
      text($('.generate-mix-error-text')))
    check('Save to article stays disabled on a mix failure',
      $$('.generate-actions .btn').some(
        (b) => b.textContent.indexOf('Save to article') !== -1 && b.disabled,
      ))
    check('the raw output is still offered for a mix failure',
      !!$('[data-raw="model-output"]') &&
        String(text($('[data-raw="model-output"]'))).length > 100)
    check('a mix failure leaves the article untouched',
      (storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups.length === 3,
      ((storedArticleByTitle(IMPORT_TITLE) || { groups: [] }).groups || []).length + ' groups')
  })

  await step('import questions from JSON', async () => {
    await openImportQuestions()
    check('Import questions opens the JSON importer', !!$('.textarea-json'))
    check('the importer starts with validation quiet', !$('.import-q-errors') && !$('.import-q-ok'))

    // 1. Not JSON at all.
    await setNativeValue($('.textarea-json'), '{ "questions": [ }')
    await sleep(300)
    check('malformed JSON is reported as such',
      !!$('.import-q-errors') &&
        String(text($('.import-q-errors-head'))).indexOf('problem') !== -1,
      text($('.import-q-errors-head')))
    check('malformed JSON points at the JSON itself',
      String(text($('.import-q-errors'))).indexOf('Invalid JSON') !== -1,
      text($('.import-q-errors')))
    check('malformed JSON neither crashes nor closes the dialog',
      !!$('.textarea-json') && !!$('.view-prep'))
    check('submitting stays disabled while the JSON is broken',
      $$('.modal-lg .modal-actions .btn-primary')[0].disabled === true)

    // 2. Valid JSON, but a question with options and no answer.
    await setNativeValue(
      $('.textarea-json'),
      JSON.stringify([
        {
          instruction: 'x',
          questions: [
            { number: 1, type: 'radio', prompt: 'No answer here.', options: ['A', 'B'] },
          ],
        },
      ]),
    )
    await sleep(300)
    check('a missing answer is located by JSON path',
      String(text($('.import-q-errors'))).indexOf('groups[0].questions[0].answer') !== -1,
      text($('.import-q-errors')))
    check('the error says what is missing',
      String(text($('.import-q-errors'))).indexOf('non-empty "answer"') !== -1)

    // 3. An answer that is not among the options.
    await setNativeValue(
      $('.textarea-json'),
      JSON.stringify([
        {
          instruction: 'x',
          questions: [{ number: 1, type: 'radio', prompt: 'P', options: ['A', 'B'], answer: 'C' }],
        },
      ]),
    )
    await sleep(300)
    check('an answer outside the options is rejected',
      String(text($('.import-q-errors'))).indexOf('not one of the option values') !== -1,
      text($('.import-q-errors')))

    // 4. An unknown question type.
    await setNativeValue(
      $('.textarea-json'),
      JSON.stringify([
        { instruction: 'x', questions: [{ number: 1, type: 'essay', prompt: 'P', answer: 'A' }] },
      ]),
    )
    await sleep(300)
    check('an unknown question type is rejected with its type path',
      String(text($('.import-q-errors'))).indexOf('groups[0].questions[0].type') !== -1,
      text($('.import-q-errors')))

    // 5. The shipped example.
    clickByText('.import-q-toolbar .btn', 'Load example')
    await sleep(400)
    check('the shipped example validates', !!$('.import-q-ok'), text($('.import-q-errors')))
    check('the summary counts the example',
      String(text($('.import-q-summary'))).indexOf('2 groups') !== -1 &&
        String(text($('.import-q-summary'))).indexOf('4 questions') !== -1,
      text($('.import-q-summary')))
    check('questions with no locating sentence are flagged, not rejected',
      !!$('.import-q-warnings') && $$('.import-q-warnings li').length === 2,
      $$('.import-q-warnings li').length + ' warnings')
    check('submitting is enabled once the payload is valid',
      $$('.modal-lg .modal-actions .btn-primary')[0].disabled === false)

    clickByText('.modal-lg .modal-actions .btn-primary', 'questions')
    await sleep(500)
    check('the importer closes after adding', !$('.modal-lg'))

    // The lobby must reflect the new question set immediately.
    const statRow = (label) => $$('.prep-stat').filter((s) => s.textContent.indexOf(label) !== -1)[0]
    check('the lobby picks up the imported question count',
      text(statRow('Questions available')) === 'Questions available4',
      text(statRow('Questions available')))
    check('the lobby counts them for this attempt',
      text(statRow('In this attempt')) === 'In this attempt4',
      text(statRow('In this attempt')))
    check('Begin Test is unlocked', $('.prep-begin').disabled === false)
    check('the no-questions warning is gone', !$('.prep-warning'))
    check('the imported set offers one checkbox per question type',
      $$('.prep-scope-option').length === 2 && $$('.prep-scope-input').length === 2,
      $$('.prep-scope-option').map((o) => text(o.querySelector('.prep-scope-label'))).join(' | '))
    check('nothing is checked for the imported set, which means all of it',
      $$('.prep-scope-input:checked').length === 0 &&
        text($('.prep-scope-summary')) === '4 of 4 questions selected',
      text($('.prep-scope-summary')))

    const stored = storedArticleByTitle(IMPORT_TITLE)
    check('the question set is written to storage',
      !!stored && stored.groups.length === 2 &&
        stored.groups.reduce((total, group) => total + group.questions.length, 0) === 4,
      stored ? stored.groups.length + ' groups' : 'missing')
    check('the stored questions keep their answers and evidence',
      !!stored &&
        stored.groups[0].questions[0].answer === 'TRUE' &&
        stored.groups[0].questions[0].evidence === 'Surface currents are driven mainly by wind.',
      stored ? String(stored.groups[0].questions[0].answer) : 'missing')

    await beginTest()
    check('the imported questions render in the exam',
      $$('.question').length === 4, $$('.question').length + ' questions')
    check('the navigator covers the imported questions',
      $$('.qnum-btn').map((b) => text(b)).join(',') === '1,2,3,4',
      $$('.qnum-btn').map((b) => text(b)).join(','))
    check('a true/false question shows its options',
      $$('#question-1 .option').length === 3, $$('#question-1 .option').length + ' options')
    check('a completion question shows an inline blank', !!$('#question-3 .blank-input'))
    check('the imported group rubrics render',
      String(text($('.answers-body'))).indexOf('Choose NO MORE THAN TWO WORDS') !== -1 ||
        String(text($('.answers-body'))).indexOf('NO MORE THAN TWO WORDS') !== -1)

    await backToMenu()
    check('Menu leaves the imported attempt for the main menu', !!$('.view-menu'))
  })

  await step('practice screen: the answer key is never exposed', async () => {
    // A question set whose answers and locating sentences are unique tokens
    // that appear in no passage and no option label, so the practice screen can
    // be searched for them without false positives.
    const sentinel = [
      {
        rangeLabel: 'Questions 1\u20133',
        instruction: 'Complete the sentences below with NO MORE THAN TWO WORDS from the passage.',
        questions: [
          {
            number: 1,
            type: 'text',
            prompt: 'Surface currents are driven mainly by {{blank}}.',
            inputHint: 'NO MORE THAN TWO WORDS',
            answer: 'ZZKEYONEWORD',
            evidence: 'ZZEVIDENCEONELINE Surface currents are driven mainly by wind.',
          },
          {
            number: 2,
            type: 'text',
            prompt: 'Deep currents are driven by differences in {{blank}}.',
            inputHint: 'NO MORE THAN TWO WORDS',
            answer: 'ZZKEYTWOWORD',
            evidence: 'ZZEVIDENCETWOLINE Deep currents are driven by differences in density.',
          },
          {
            // A two-word key, so the marking tests can prove that inner runs of
            // whitespace are collapsed rather than taking the answer literally.
            number: 3,
            type: 'text',
            prompt: 'The deep water moves as a {{blank}}.',
            inputHint: 'NO MORE THAN TWO WORDS',
            answer: 'ZZKEYFIVE WORD',
            evidence: 'ZZEVIDENCEFIVELINE Deep currents are driven by differences in density.',
          },
        ],
      },
      {
        rangeLabel: 'Questions 4\u20135',
        instruction: 'Choose the correct letter, A, B or C.',
        questions: [
          {
            number: 4,
            type: 'radio',
            prompt: 'Which factor drives surface currents?',
            options: [
              { value: 'ZZOPTAVALUE', label: 'wind' },
              { value: 'ZZOPTBVALUE', label: 'the moon' },
              { value: 'ZZOPTCVALUE', label: 'ice' },
            ],
            answer: 'ZZOPTBVALUE',
            evidence: 'ZZEVIDENCETHREELINE Surface currents are driven mainly by wind.',
          },
          {
            number: 5,
            type: 'select',
            prompt: 'Which paragraph explains density?',
            options: [
              { value: 'ZZPARAONE', label: 'Paragraph A' },
              { value: 'ZZPARATWO', label: 'Paragraph B' },
              { value: 'ZZPARATHREE', label: 'Paragraph C' },
            ],
            answer: 'ZZPARATWO',
            evidence: 'ZZEVIDENCEFOURLINE Deep currents are driven by differences in density.',
          },
        ],
      },
    ]

    await openImportQuestions()
    await setNativeValue($('.textarea-json'), JSON.stringify(sentinel, null, 2))
    await sleep(400)
    check('the sentinel question set validates', !!$('.import-q-ok'), text($('.import-q-errors')))
    clickByText('.modal-lg .modal-actions .btn-primary', 'questions')
    await sleep(550)

    await beginTest()
    check('the sentinel set renders in the exam',
      $$('.question').length === 5, $$('.question').length + ' questions')

    // Everything the practice screen must never show: the three text answers and
    // all five locating sentences.
    const secrets = [
      'ZZKEYONEWORD',
      'ZZKEYTWOWORD',
      'ZZKEYFIVE WORD',
      'ZZEVIDENCEONELINE Surface currents are driven mainly by wind.',
      'ZZEVIDENCETWOLINE Deep currents are driven by differences in density.',
      'ZZEVIDENCEFIVELINE Deep currents are driven by differences in density.',
      'ZZEVIDENCETHREELINE Surface currents are driven mainly by wind.',
      'ZZEVIDENCEFOURLINE Deep currents are driven by differences in density.',
    ]

    let leaks = answerLeaks(secrets)
    check('the practice screen shows no answer text and no locating sentence',
      leaks.length === 0, leaks.join('; ') || 'clean')
    check('the practice screen carries no answer-key markup',
      $$('.app [data-answer], .app [data-correct], .app .answer-key').length === 0 &&
        ($('.app').outerHTML.indexOf('ZZEVIDENCE') === -1),
      'markup clean')

    // A choice answer has to be on screen as an option value; what must never
    // happen is one option being singled out.
    check('no option is marked as the correct one before answering',
      $$('.option.is-selected').length === 0 && $$('.option.is-answer').length === 0)
    check('every option of a choice question renders identically',
      new Set(optionSignatures(4)).size === 1, optionSignatures(4).join(' / '))
    check('the heading question opens on its placeholder, not on the key',
      String(text($('#question-5 .answer-select'))).indexOf('Select') !== -1 &&
        $('#question-5 .answer-select-value').classList.contains('is-placeholder') &&
        $$('#question-5 .answer-option.is-selected').length === 0 &&
        !$('#question-5 .answer-options'),
      text($('#question-5 .answer-select')) + ' / placeholder=' +
        $('#question-5 .answer-select-value').classList.contains('is-placeholder'))

    // Answering must not turn the screen into a marking sheet either.
    await setNativeValue($('#question-1 .blank-input'), 'my own guess')
    $('#question-4 .option input').click()
    await sleep(400)
    leaks = answerLeaks(secrets)
    check('answering still reveals no answer and no locating sentence',
      leaks.length === 0, leaks.join('; ') || 'clean')
    check('answering shows no right/wrong feedback',
      $$('.is-correct, .is-incorrect, .is-wrong, .answer-feedback, .score').length === 0,
      'no feedback elements')
    check('only the candidate own input appears',
      $('#question-1 .blank-input').value === 'my own guess' &&
        $('#question-4 .option.is-selected').querySelector('input').value === 'ZZOPTAVALUE',
      $('#question-1 .blank-input').value + ' / ' +
        $('#question-4 .option.is-selected').querySelector('input').value)

    await backToMenu()
    check('Menu leaves the sentinel attempt for the main menu', !!$('.view-menu'))
  })

  await step('pre-game lobby: settings and time limit', async () => {
    rowFor(${JSON.stringify(BUILTIN_TITLE)}).querySelector('.article-pick').click()
    await sleep(300)
    check('selecting an article updates the START label',
      text($('.action-primary-sub')) === ${JSON.stringify(BUILTIN_TITLE)}, text($('.action-primary-sub')))

    await openPrep()
    check('the lobby opens for the built-in passage',
      !!$('.view-prep') && text($('.prep-title')).indexOf('Charting the Deep') === 0,
      text($('.prep-title')))

    const statRow = (label) => $$('.prep-stat').filter((s) => s.textContent.indexOf(label) !== -1)[0]
    check('the overview lists the paragraph count',
      text(statRow('Paragraphs')) === 'Paragraphs8', text(statRow('Paragraphs')))
    check('the overview lists the available question count',
      text(statRow('Questions available')) === 'Questions available13',
      text(statRow('Questions available')))
    check('Begin Test is enabled when questions exist', $('.prep-begin').disabled === false)
    check('the lobby reports no attempts yet for this passage',
      String(text(statRow('Last attempt'))).indexOf('No attempts yet') !== -1,
      text(statRow('Last attempt')))

    const scopeOptions = $$('.prep-scope-option')
    check('the lobby offers a checkbox per question type',
      scopeOptions.length === 3 &&
        $$('.prep-scope-input[type="checkbox"]').length === 3 &&
        scopeOptions.map((o) => text(o.querySelector('.prep-scope-label'))).join('|') ===
          'List / heading matching|Multiple choice|Sentence completion',
      scopeOptions.map((o) => text(o.querySelector('.prep-scope-label'))).join(' | '))
    check('the scope field is a checkbox group, not a radio group',
      !!$('.prep-scope[role="group"]') && !$('[role="radiogroup"]'),
      'group=' + !!$('.prep-scope[role="group"]') + ' radiogroup=' + !!$('[role="radiogroup"]'))
    check('nothing is checked by default, which means all 13 questions',
      $$('.prep-scope-input:checked').length === 0 &&
        text($('.prep-scope-summary')) === '13 of 13 questions selected' &&
        String(text($('#prep-scope-hint'))).indexOf('Nothing is checked') !== -1,
      text($('.prep-scope-summary')) + ' / ' + text($('#prep-scope-hint')))
    check('the All shortcut offers to check every type',
      text($('.prep-scope-all')) === 'All questions' &&
        $('.prep-scope-all').dataset.scopeAll === 'off',
      text($('.prep-scope-all')) + ' / ' + $('.prep-scope-all').dataset.scopeAll)

    // Time limit: typing commits straight away and persists on the article.
    await setNativeValue($('#prep-minutes'), '17')
    await sleep(300)
    check('a typed time limit is persisted on the article',
      storedArticle('demo-passage-1').durationSec === 1020,
      String(storedArticle('demo-passage-1').durationSec))
    check('the overview reflects the new time limit',
      String(text(statRow('Time limit'))).indexOf('17 min') !== -1, text(statRow('Time limit')))

    clickByText('.prep-preset', '25')
    await sleep(300)
    check('a preset button updates the time limit',
      storedArticle('demo-passage-1').durationSec === 1500 &&
        String(text(statRow('Time limit'))).indexOf('25 min') !== -1,
      String(storedArticle('demo-passage-1').durationSec))

    await setNativeValue($('#prep-minutes'), '17')
    await sleep(300)
    check('the time limit can be typed back',
      storedArticle('demo-passage-1').durationSec === 1020,
      String(storedArticle('demo-passage-1').durationSec))

    /* --- multi-select scope: one type, then two together, then All --- */

    // A checkbox row is a label around the real input, so clicking the row is
    // exactly what a candidate does. Queried fresh each time: the lobby is
    // re-mounted whenever the attempt is left and re-entered.
    const scopeRow = (index) => $$('.prep-scope-option')[index]
    scopeRow(1).click()
    await sleep(300)
    check('checking one type marks that row and narrows the attempt',
      scopeRow(1).classList.contains('is-active') &&
        $$('.prep-scope-option.is-active').length === 1 &&
        String(text(scopeRow(1))).indexOf('Multiple choice') !== -1,
      text(scopeRow(1)) + ' / active=' + $$('.prep-scope-option.is-active').length)
    check('the single selected type is stored as a one-item list',
      storedScope('demo-passage-1') === '["radio"]', storedScope('demo-passage-1'))
    check('the summary counts only the checked type',
      text($('.prep-scope-summary')) === '4 of 13 questions selected',
      text($('.prep-scope-summary')))
    check('the overview counts only the scoped questions',
      text(statRow('In this attempt')) === 'In this attempt4', text(statRow('In this attempt')))

    // The core of this stage: two types at once.
    scopeRow(2).click()
    await sleep(300)
    check('a second type can be checked at the same time',
      scopeRow(1).classList.contains('is-active') &&
        scopeRow(2).classList.contains('is-active') &&
        $$('.prep-scope-option.is-active').length === 2 &&
        $$('.prep-scope-input:checked').length === 2,
      $$('.prep-scope-option.is-active').map((o) => text(o.querySelector('.prep-scope-label'))).join(' + '))
    check('the combination is stored on the article',
      storedScope('demo-passage-1') === '["radio","text"]', storedScope('demo-passage-1'))
    check('the summary adds the checked types up',
      text($('.prep-scope-summary')) === '8 of 13 questions selected' &&
        $('.prep-scope-summary').dataset.scopeCount === '8' &&
        $('.prep-scope-summary').dataset.scopeTotal === '13',
      text($('.prep-scope-summary')))
    check('the overview counts the combination',
      text(statRow('In this attempt')) === 'In this attempt8', text(statRow('In this attempt')))
    check('Begin Test says how many questions the combination has',
      String(text($('.prep-begin-hint'))).indexOf('8 questions') !== -1, text($('.prep-begin-hint')))

    await beginTest()
    const combinedNumbers = $$('.qnum-btn').map((b) => text(b))
    check('the combined attempt shows only the checked types',
      combinedNumbers.join(',') === '6,7,8,9,10,11,12,13', combinedNumbers.join(','))
    check('the combined questions keep their original numbers',
      !!$('.question') && $('.question').id === 'question-6',
      $('.question') ? $('.question').id : 'none')
    await backToMenu()

    // Unchecking one of the two drops it from the attempt.
    await openPrep()
    scopeRow(1).click()
    await sleep(300)
    check('unchecking one type leaves the other checked',
      $$('.prep-scope-input:checked').length === 1 &&
        storedScope('demo-passage-1') === '["text"]' &&
        text($('.prep-scope-summary')) === '4 of 13 questions selected',
      storedScope('demo-passage-1') + ' / ' + text($('.prep-scope-summary')))

    // The All shortcut checks everything, and unchecks everything again: an
    // empty selection is still the whole set, which the hint says out loud.
    clickByText('.prep-scope-all', 'All questions')
    await sleep(300)
    check('All questions checks every type',
      $$('.prep-scope-input:checked').length === 3 &&
        storedScope('demo-passage-1') === '["select","radio","text"]' &&
        text($('.prep-scope-summary')) === '13 of 13 questions selected',
      storedScope('demo-passage-1') + ' / ' + $$('.prep-scope-input:checked').length + ' checked')
    check('the All shortcut flips to Clear all once everything is checked',
      text($('.prep-scope-all')) === 'Clear all' &&
        $('.prep-scope-all').dataset.scopeAll === 'on',
      text($('.prep-scope-all')))

    clickByText('.prep-scope-all', 'Clear all')
    await sleep(300)
    check('Clear all returns to the unfiltered whole set',
      $$('.prep-scope-input:checked').length === 0 &&
        storedScope('demo-passage-1') === '[]' &&
        text($('.prep-scope-summary')) === '13 of 13 questions selected',
      storedScope('demo-passage-1') + ' / ' + text($('.prep-scope-summary')))

    await beginTest()
    check('an empty selection practises every question',
      $$('.qnum-btn').length === 13, $$('.qnum-btn').length + ' questions')
    await backToMenu()
  })

  await step('built-in article: countdown timer', async () => {
    await openPrep()
    check('Begin Test is still available for the full set', $('.prep-begin').disabled === false)

    await beginTest()
    check('the built-in passage renders its eight paragraphs',
      $$('.para').length === 8, $$('.para').length + ' paragraphs')
    check('all 13 questions render', $$('.question').length === 13,
      $$('.question').length + ' questions')
    check('the countdown uses the time limit chosen in the lobby',
      text($('.timer-clock')) === '17:00', text($('.timer-clock')))

    $('.timer-controls button').click()
    await sleep(2400)
    check('Start begins the countdown',
      text($('.timer-clock')) !== '17:00' &&
        String(text($('.timer-controls button'))).indexOf('Pause') !== -1,
      text($('.timer-clock')))

    $('.timer-controls button').click()
    await sleep(1200)
    const held = text($('.timer-clock'))
    await sleep(1200)
    check('Pause holds the clock', text($('.timer-clock')) === held, 'held at ' + held)

    $$('.timer-controls button')[1].click()
    await sleep(300)
    check('Reset returns to the lobby time limit', text($('.timer-clock')) === '17:00', text($('.timer-clock')))
  })

  await step('built-in article: marking and navigation', async () => {
    await selectInParagraph(0, 8, 40)
    check('the marking toolbar appears with four tools',
      $$('.selection-toolbar .tool-btn').length === 4,
      $$('.selection-toolbar .tool-btn').map((b) => b.textContent.trim()).join(' / '))
    $$('.selection-toolbar .tool-btn')[0].click()
    await sleep(320)
    check('Highlight marks the selection',
      $$('mark.ann-hl').length === 1 && !!$('mark.ann-hl'))
    check('the highlight is yellow',
      getComputedStyle($('mark.ann-hl')).backgroundColor === 'rgb(255, 242, 117)',
      getComputedStyle($('mark.ann-hl')).backgroundColor)

    clickByText('.qnum-btn', '9')
    await sleep(900)
    check('clicking a question number jumps to it',
      text($('.qnum-btn[data-current="true"]')) === '9' &&
        $('.question.is-current').id === 'question-9',
      'current=' + text($('.qnum-btn[data-current="true"]')) +
        ' pane=' + $('.question.is-current').id)
    // Smooth scrolling is animated, so give it time to settle.
    const scroller = $('.pane-answers .pane-scroll')
    let scrolled = 0
    for (let i = 0; i < 30 && scrolled === 0; i += 1) {
      await sleep(150)
      scrolled = scroller.scrollTop
    }
    check('the answer pane scrolled to the question', scrolled > 0,
      'scrollTop=' + Math.round(scrolled) + ' scrollHeight=' + scroller.scrollHeight +
        ' clientHeight=' + scroller.clientHeight)
    // The jump's own scroll event must not hand the current question to a
    // neighbour (a jump near the bottom of the pane is clamped).
    check('the jump destination stays the current question',
      text($('.qnum-btn[data-current="true"]')) === '9',
      'current=' + text($('.qnum-btn[data-current="true"]')))

    $('#question-6 input[type="radio"]').click()
    await sleep(280)
    const q6 = $$('.qnum-btn').filter((b) => text(b) === '6')[0]
    check('answering a question registers in the navigator',
      q6.dataset.answered === 'true', 'data-answered=' + q6.dataset.answered)

    // Focusing that radio can scroll the answer pane, and the navigator follows
    // the scroll, so return to question 9 explicitly before marking it.
    clickByText('.qnum-btn', '9')
    await sleep(800)
    clickByText('.nav-right .btn-toggle', 'Mark')
    await sleep(320)
    const currentBtn = $('.qnum-btn[data-current="true"]')
    check('Mark flags the current question',
      currentBtn.dataset.marked === 'true',
      'current=' + text(currentBtn) + ' marked=' + currentBtn.dataset.marked +
        ' markedButtons=[' + $$('.qnum-btn[data-marked="true"]').map((b) => text(b)).join('|') + ']')
    check('the marked question turns amber',
      getComputedStyle(currentBtn).backgroundColor === 'rgb(227, 155, 26)',
      getComputedStyle(currentBtn).backgroundColor)

    clickByText('.nav-right .btn-toggle', 'Review')
    await sleep(320)
    check('Review mode activates', $('.qstrip').dataset.review === 'true')
    check('the review legend appears',
      String(text($('.nav-legend'))).indexOf('Needs review') !== -1, text($('.nav-legend')))

    // --- the List of Headings answer control ---
    const trigger = $('#question-1 .answer-select')
    check('a matching question uses the themed answer control',
      !!trigger && $('#question-1 select.answer-select-native') !== null)
    trigger.click()
    await sleep(260)
    check('the control opens a drawn list, not the OS popup',
      !!$('#question-1 .answer-options') && $$('#question-1 .answer-option').length === 9,
      $$('#question-1 .answer-option').length + ' options')
    check('the trigger reports the list is open',
      trigger.getAttribute('aria-expanded') === 'true',
      String(trigger.getAttribute('aria-expanded')))
    check('the control is styled from the shared tokens',
      getComputedStyle($('#question-1 .answer-option.is-selected')).backgroundColor ===
        'rgb(232, 241, 250)',
      getComputedStyle($('#question-1 .answer-option.is-selected')).backgroundColor)
    check('the open list is drawn with the shared surface and navy border',
      getComputedStyle($('#question-1 .answer-options')).backgroundColor === 'rgb(255, 255, 255)' &&
        getComputedStyle($('#question-1 .answer-options')).borderTopColor === 'rgb(29, 80, 137)',
      getComputedStyle($('#question-1 .answer-options')).backgroundColor + ' / ' +
        getComputedStyle($('#question-1 .answer-options')).borderTopColor)
    check('the unselected prompt row is styled as a placeholder, not a choice',
      getComputedStyle($('#question-1 .answer-option.is-placeholder')).fontStyle === 'italic',
      getComputedStyle($('#question-1 .answer-option.is-placeholder')).fontStyle)

    const headingII = $$('#question-1 .answer-option').filter(
      (option) => (option.querySelector('.answer-option-key') || {}).textContent === 'ii',
    )[0]
    headingII.click()
    await sleep(300)
    check('picking an option closes the list and fills the trigger',
      !$('#question-1 .answer-options') &&
        String(text(trigger)).indexOf('ii') !== -1,
      text(trigger))
    check('the chosen heading is recorded in the navigator',
      $$('.qnum-btn').filter((b) => text(b) === '1')[0].dataset.answered === 'true')

    // Keyboard driving, then back to the empty option so the state other
    // checks depend on (one answered question) does not change.
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await sleep(200)
    check('ArrowDown opens the list for keyboard users',
      !!$('#question-1 .answer-options'))
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(200)
    check('Escape closes the list again', !$('#question-1 .answer-options'))
    trigger.click()
    await sleep(200)
    $('#question-1 .answer-option.is-placeholder').click()
    await sleep(250)
    check('the control can be returned to its empty state',
      String(text(trigger)).indexOf('Select') !== -1, text(trigger))

    await backToMenu()
  })

  await step('history: empty state and recording a result', async () => {
    clickByText('.menu-tile', 'History')
    await waitFor(() => $('.view-page'))
    check('the history page opens with an empty state',
      !!$('.empty-state') && text($('.empty-state-title')) === 'No attempts recorded yet',
      text($('.empty-state-title')))
    check('the history header explains itself',
      String(text($('.view-sub'))).indexOf('recorded') !== -1, text($('.view-sub')))

    clickByText('.empty-state .btn-primary', 'Record a result')
    await sleep(350)
    check('the record form opens', !!$('.modal') && text($('.modal-title')) === 'Record a result',
      text($('.modal-title')))

    const inputs = $$('.modal .input')
    await setNativeValue(inputs[0], '9')
    await setNativeValue(inputs[1], '13')
    await setNativeValue(inputs[2], '18')
    await sleep(250)
    check('the accuracy preview updates live',
      String(text($('.form-summary'))).indexOf('69.2%') !== -1, text($('.form-summary')))

    clickByText('.modal .btn-primary', 'Save result')
    await sleep(450)
    check('the record is listed', $$('.record-row').length === 1,
      $$('.record-row').length + ' records')
    check('the record stores the article title',
      text($('.record-title')) === ${JSON.stringify(BUILTIN_TITLE)}, text($('.record-title')))
    check('the record stores the score', text($('.record-fraction')) === '9 / 13',
      text($('.record-fraction')))
    check('the record stores the accuracy', text($('.record-accuracy')) === '69.2%',
      text($('.record-accuracy')))
    check('the record stores the date and duration',
      String(text($('.record-meta'))).indexOf('18m') !== -1, text($('.record-meta')))
    check('the attempt counter updates', text($$('.stat-value')[0]) === '1',
      text($$('.stat-value')[0]))

    clickByText('.view-header .btn-soft', 'Menu')
    await waitFor(() => $('.view-menu'))
    check('the menu tile now reports the attempt',
      String(text($$('.menu-tile')[0])).indexOf('1 recorded attempt') !== -1,
      text($$('.menu-tile')[0]))
  })

  await step('submission: marked paper, retry and history', async () => {
    /* --- attempt 1: case, inner spaces, a wrong option and a blank --- */

    rowFor(IMPORT_TITLE).querySelector('.article-pick').click()
    await sleep(300)
    await openPrep()
    check('the sentinel paper is selected for the marked attempt',
      text($('.prep-title')) === IMPORT_TITLE, text($('.prep-title')))
    await beginTest()
    check('the marked attempt opens with all five questions',
      $$('.question').length === 5, $$('.question').length + ' questions')

    // Q1: different case and surrounding spaces — must still be marked correct.
    await setNativeValue($('#question-1 .blank-input'), '  zzkeyoneword  ')
    // Q2: deliberately left blank.
    // Q3: inner whitespace runs collapsed — must still be marked correct.
    await setNativeValue($('#question-3 .blank-input'), 'ZZKEYFIVE   WORD')
    // Q4: the wrong option (wind) instead of the key (the moon).
    $$('#question-4 .option input')[0].click()
    await sleep(200)
    // Q5: the correct heading, picked through the drawn list.
    $('#question-5 .answer-select').click()
    await sleep(250)
    const heading = $$('#question-5 .answer-option')
      .filter((option) => text(option).indexOf('Paragraph B') !== -1)[0]
    if (!heading) throw new Error('no "Paragraph B" option in the heading list')
    heading.click()
    await sleep(250)

    clickByText('.nav-right .btn', 'Submit')
    await sleep(300)
    check('Submit asks first and counts the unanswered questions',
      !!$('.modal') &&
        String(text($('#confirm-message'))).indexOf('answered 4 of 5') !== -1 &&
        String(text($('#confirm-message'))).indexOf('1 question is still blank') !== -1,
      text($('#confirm-message')))
    clickByText('.modal .btn-soft', 'Cancel')
    await sleep(300)
    check('cancelling the confirmation keeps the paper open',
      !!$('.app') && !$('.view-result') && !$('.modal'),
      'exam=' + !!$('.app') + ' result=' + !!$('.view-result') + ' modal=' + !!$('.modal'))

    clickByText('.nav-right .btn', 'Submit')
    await sleep(250)
    clickByText('.modal .btn-primary', 'Submit and see results')
    await waitFor(() => $('.view-result'), 8000)
    await sleep(300)

    check('submitting opens the marked paper',
      !!$('.view-result') && !$('.app'), 'result=' + !!$('.view-result') + ' exam=' + !!$('.app'))
    check('the score is marked correctly', text($('[data-result-score]')) === '3 / 5',
      text($('[data-result-score]')))
    check('the accuracy is 60%', text($('[data-result-accuracy]')) === '60%',
      text($('[data-result-accuracy]')))
    check('the blank is reported separately', text($('[data-result-blank]')) === '1',
      text($('[data-result-blank]')))
    check('the time used is shown',
      /^[0-9]+m [0-9]+s$/.test(String(text($('[data-result-duration]')))),
      text($('[data-result-duration]')))
    check('the paper is grouped by question type',
      $$('[data-result-section]').map((section) => section.dataset.resultSection).join(',') ===
        'select,radio,text',
      $$('[data-result-section]').map((section) => section.dataset.resultSection).join(','))
    check('each type carries its own score',
      text($('[data-result-type-score="select"]')) === '1 / 1' &&
        text($('[data-result-type-score="radio"]')) === '0 / 1' &&
        text($('[data-result-type-score="text"]')) === '2 / 3',
      text($('[data-result-type-score="select"]')) + ' | ' +
        text($('[data-result-type-score="radio"]')) + ' | ' +
        text($('[data-result-type-score="text"]')))

    const verdictOf = (number) => $('[data-result-question="' + number + '"]').dataset.verdict
    check('a completion answer ignores case and surrounding spaces',
      verdictOf(1) === 'correct' && text($('[data-result-given="1"]')) === 'zzkeyoneword' &&
        text($('[data-result-answer="1"]')) === 'ZZKEYONEWORD',
      verdictOf(1) + ' / ' + text($('[data-result-given="1"]')))
    check('a completion answer ignores inner whitespace runs',
      verdictOf(3) === 'correct' && text($('[data-result-given="3"]')) === 'ZZKEYFIVE   WORD',
      verdictOf(3) + ' / ' + text($('[data-result-given="3"]')))
    check('a question left empty is marked Not answered, not Incorrect',
      verdictOf(2) === 'blank' &&
        text($('[data-result-verdict="2"]')) === 'Not answered' &&
        text($('[data-result-given="2"]')) === '\u2014',
      verdictOf(2) + ' / ' + text($('[data-result-verdict="2"]')))
    check('a wrong option is marked Incorrect', verdictOf(4) === 'incorrect' &&
      text($('[data-result-verdict="4"]')) === 'Incorrect', verdictOf(4))
    check('the right heading is marked Correct', verdictOf(5) === 'correct', verdictOf(5))

    // The key is shown on the report — this is the screen that is allowed to.
    check('the report shows both answers side by side',
      String(text($('[data-result-question="4"]'))).indexOf('Your answer:') !== -1 &&
        String(text($('[data-result-question="4"]'))).indexOf('Correct answer:') !== -1, 'both shown')

    check('explanations start collapsed',
      !$('[data-result-detail="2"]') &&
        ($('.view-result').textContent.indexOf('ZZEVIDENCETWOLINE') === -1),
      'no details yet')
    clickByText('[data-result-toggle="2"]', 'Show explanation')
    await sleep(250)
    check('expanding one question reveals its locating sentence',
      String(text($('[data-result-evidence="2"]'))).indexOf('ZZEVIDENCETWOLINE') !== -1,
      text($('[data-result-evidence="2"]')))
    check('the explanation is framed from the evidence',
      String(text($('[data-result-explanation="2"]'))).indexOf('The passage says') !== -1,
      text($('[data-result-explanation="2"]')))
    check('the other questions stay collapsed',
      !$('[data-result-detail="1"]') && !$('[data-result-detail="3"]'))
    clickByText('[data-result-toggle="2"]', 'Hide explanation')
    await sleep(200)
    check('the detail collapses again', !$('[data-result-detail="2"]'))

    /* --- the retry: a clean paper, a perfect score, a second record --- */

    clickByText('.result-actions .btn', 'Try again')
    await waitFor(() => $('.app'), 8000)
    await sleep(350)
    check('Try again re-enters the same paper with a fresh clock',
      $$('.question').length === 5 &&
        text($('.timer-clock')) === '20:00' &&
        !!$('.nav-submit'),
      $$('.question').length + ' questions, clock ' + text($('.timer-clock')))
    check('the previous answers were discarded for the retry',
      $$('.qnum-btn[data-answered="true"]').length === 0 &&
        $$('.blank-input').every((input) => input.value === ''),
      $$('.qnum-btn[data-answered="true"]').length + ' answered')

    await setNativeValue($('#question-1 .blank-input'), 'ZZKEYONEWORD')
    await setNativeValue($('#question-2 .blank-input'), '  ZZKEYTWOWORD  ')
    await setNativeValue($('#question-3 .blank-input'), 'zzkeyfive   word')
    $$('#question-4 .option input')[1].click()
    await sleep(200)
    $('#question-5 .answer-select').click()
    await sleep(250)
    const headingAgain = $$('#question-5 .answer-option')
      .filter((option) => text(option).indexOf('Paragraph B') !== -1)[0]
    headingAgain.click()
    await sleep(250)

    clickByText('.nav-right .btn', 'Submit')
    await sleep(250)
    check('the confirmation says every question is answered',
      String(text($('#confirm-message'))).indexOf('All 5 questions are answered') !== -1,
      text($('#confirm-message')))
    clickByText('.modal .btn-primary', 'Submit and see results')
    await waitFor(() => $('.view-result'), 8000)
    await sleep(300)
    check('the retry scores full marks',
      text($('[data-result-score]')) === '5 / 5' &&
        text($('[data-result-accuracy]')) === '100%' &&
        text($('[data-result-blank]')) === '0',
      text($('[data-result-score]')) + ' / ' + text($('[data-result-accuracy]')))
    check('a retry with no wrong answers has no incorrect rows',
      $$('.result-q.is-incorrect').length === 0 &&
        $$('.result-q.is-correct').length === 5,
      $$('.result-q.is-correct').length + ' correct rows')

    /* --- history: two records for the same article, the old one intact --- */

    clickByText('.view-header .btn-menu', 'Menu')
    await waitFor(() => $('.view-menu'))
    check('leaving the report returns to the main menu', !!$('.view-menu'))

    clickByText('.menu-tile', 'History')
    await waitFor(() => $('.view-page'))
    const rows = $$('.record-row')
    check('the retry added a record instead of replacing the first one',
      rows.length === 3, rows.length + ' records')
    check('the newest record is the perfect retry',
      text(rows[0].querySelector('.record-fraction')) === '5 / 5' &&
        text(rows[0].querySelector('.record-accuracy')) === '100%',
      text(rows[0].querySelector('.record-fraction')) + ' ' +
        text(rows[0].querySelector('.record-accuracy')))
    check('the first marked attempt is still there',
      text(rows[1].querySelector('.record-fraction')) === '3 / 5' &&
        text(rows[1].querySelector('.record-accuracy')) === '60%',
      text(rows[1].querySelector('.record-fraction')) + ' ' +
        text(rows[1].querySelector('.record-accuracy')))
    check('the hand-recorded attempt is untouched',
      text(rows[2].querySelector('.record-fraction')) === '9 / 13' &&
        text(rows[2].querySelector('.record-accuracy')) === '69.2%',
      text(rows[2].querySelector('.record-fraction')))
    check('both marked attempts name the article they came from',
      text(rows[0].querySelector('.record-title')) === IMPORT_TITLE &&
        text(rows[1].querySelector('.record-title')) === IMPORT_TITLE,
      text(rows[0].querySelector('.record-title')) + ' / ' +
        text(rows[1].querySelector('.record-title')))
    check('a marked attempt shows the time it took',
      String(text(rows[0].querySelector('.record-meta'))).indexOf('m ') !== -1,
      text(rows[0].querySelector('.record-meta')))

    clickByText('.view-header .btn-soft', 'Menu')
    await waitFor(() => $('.view-menu'))
    check('Menu leaves the attempt log for the main menu', !!$('.view-menu'))
  })

  await step('settings defaults', async () => {
    clickByText('.menu-tile', 'Settings')
    await waitFor(() => $('.view-page'))
    check('the settings page lists the test defaults',
      String(text($('.view-body'))).indexOf('Time limit for imported articles') !== -1)
    check('the settings page offers the danger zone',
      String(text($('.view-body'))).indexOf('Clear attempt history') !== -1)

    clickByText('.panel-row-control .seg-btn', 'A B C')
    await sleep(200)
    clickByText('.panel-row-control .seg-btn', '1 2 3')
    await sleep(250)
    check('the default paragraph label style is settable',
      JSON.parse(localStorage.getItem('ielts-reading:settings')).defaultLabelStyle === 'number',
      localStorage.getItem('ielts-reading:settings'))
    // Put it back so later assertions are not affected.
    clickByText('.panel-row-control .seg-btn', 'A B C')
    await sleep(200)

    clickByText('.view-header .btn-soft', 'Menu')
    await waitFor(() => $('.view-menu'))
  })

  await step('confirming a deletion', async () => {
    rowFor(IMPORT_TITLE).querySelector('.article-delete').click()
    await sleep(350)
    clickByText('.modal .btn-danger', 'Remove article')
    await sleep(450)
    check('confirming removes the article',
      $$('.article-list li').length === 1, $$('.article-list li').length + ' articles')
    check('the built-in article remains',
      String(text($('.article-title'))).indexOf('Charting the Deep') === 0, text($('.article-title')))
    check('the removed article left no saved state behind',
      Object.keys(localStorage).every((k) => k.indexOf('article-') !== 0),
      Object.keys(localStorage).join(', '))
  })

  await step('persistence', async () => {
    if (!storageOk) return
    const library = JSON.parse(localStorage.getItem('ielts-reading:library') || '[]')
    const history = JSON.parse(localStorage.getItem('ielts-reading:history') || '[]')
    check('the library is persisted', library.length === 1, library.length + ' articles')
    check('the attempt history is persisted', history.length === 3, history.length + ' records')
    check('the newest record is the marked retry',
      history[0] && history[0].correct === 5 && history[0].total === 5 &&
        history[0].accuracy === 100,
      history[0] && history[0].correct + '/' + history[0].total)
    check('the user-recorded attempt is still in the log',
      history.some((record) => record.correct === 9 && record.total === 13),
      history.map((record) => record.correct + '/' + record.total).join(', '))
    check('a marked attempt stores the time it took',
      history[0] && history[0].durationSec > 0, history[0] && String(history[0].durationSec))
    check('the retry did not overwrite the first marked attempt',
      history.filter((record) => record.total === 5).length === 2,
      history.filter((record) => record.total === 5).length + ' five-question records')
    check('the built-in article keeps its answers',
      !!localStorage.getItem('demo-passage-1:answers'), 'key present')
    const stored = storedArticle('demo-passage-1')
    check('the lobby time limit is persisted on the article',
      stored && stored.durationSec === 1020, stored && String(stored.durationSec))
    check('the lobby question scope is persisted on the article',
      stored && storedScope('demo-passage-1') === '[]',
      stored && storedScope('demo-passage-1'))
    check('the built-in question set is untouched by the AI run',
      stored && stored.groups.length === 3 &&
        stored.groups.reduce((total, group) => total + group.questions.length, 0) === 13,
      stored ? stored.groups.length + ' groups' : 'missing')
    check('the generation endpoint is persisted so it is ready next time',
      !!localStorage.getItem('ielts-reading:llm'),
      String(localStorage.getItem('ielts-reading:llm')))
  })
}

if (reportMode) {
  publish()
  document.title = 'HARNESS_DONE'
}
`

/** The injected script: ASCII-only, interpolated, ready to inline. */
const HARNESS_JS = toAsciiEscapes(HARNESS_SOURCE)

/* ================================================================== */
/* Build + drive                                                       */
/* ================================================================== */

function build() {
  const result = spawnSync(
    process.execPath,
    [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )
  if (result.status !== 0) {
    throw new Error(`vite build failed:\n${result.stdout}\n${result.stderr}`)
  }
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('vite build produced no dist/index.html')
}

function writeHarness() {
  // The inline script is injected into a document with no charset declaration
  // ahead of it, so a single non-ASCII byte flips Chrome's encoding sniffing to
  // Windows-1252 and the whole script fails to parse — silently, with no
  // harness output at all. Keep the harness ASCII (use \\uXXXX escapes).
  const nonAscii = [...HARNESS_JS].find((char) => char.charCodeAt(0) > 126)
  if (nonAscii) {
    throw new Error(
      `the harness contains a non-ASCII character (${nonAscii}, U+${nonAscii
        .charCodeAt(0)
        .toString(16)
        .toUpperCase()}) - escape it instead`,
    )
  }

  const indexHtml = readFileSync(join(DIST, 'index.html'), 'utf8')
  // NOTE: the replacement must be a function. With a plain string, `$$` inside
  // the harness would be treated as an escape sequence and collapsed to `$`,
  // silently corrupting every `$$(selector)` helper call.
  const inject = () => `<script type="module">${HARNESS_JS}</script>\n</body>`
  const html = indexHtml.replace('</body>', inject)
  if (html === indexHtml) throw new Error('could not inject the harness into dist/index.html')
  if (!html.includes(HARNESS_JS)) {
    throw new Error('the harness was altered during injection — check for $ patterns in the replacement')
  }
  writeFileSync(join(DIST, '__harness.html'), html, 'utf8')
}

const harnessUrl = (mode) => `${pathToFileURL(join(DIST, '__harness.html')).href}?mode=${mode}`

function dump(mode, options = {}) {
  const url = harnessUrl(mode)
  // The budget is virtual time, not wall time: it is how long the harness is
  // allowed to take before the DOM is dumped. A mode that has to sit through a
  // real countdown asks for a bigger one.
  const budget = options.budget ?? VIRTUAL_TIME_MS
  console.log('  dump start:', mode)
  const result = spawnSync(
    CHROME,
    [...chromeFlags(options), `--virtual-time-budget=${budget}`, '--dump-dom', url],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 240000 },
  )
  const dom = result.stdout ?? ''
  console.log('  dump done:', mode, 'status', result.status, 'bytes', dom.length)
  // The serializer adds a style attribute, so don't anchor on the bare tag.
  const match = dom.match(/<pre[^>]*id="harness-output"[^>]*>([A-Za-z0-9+/=]*)<\/pre>/)
  if (!match) {
    // Keep the dump only when the run could not be read back, for diagnosis.
    writeFileSync(join(ROOT, '.ui-dump.html'), dom, 'utf8')
    const stage = dom.match(/id="harness-output"[^>]*data-stage="([^"]*)"/)
    const root = dom.match(/<div id="root">([\s\S]{0,120})/)
    throw new Error(
      `no harness output from ${url}.\n` +
        `DOM bytes: ${dom.length}, harness element: ${dom.includes('harness-output')}, ` +
        `stage: ${stage ? stage[1] : '(none)'}\n` +
        `root: ${root ? root[1].replace(/\s+/g, ' ') : '(no #root)'}\n` +
        `DOM head: ${dom.replace(/\s+/g, ' ').slice(0, 600)}\n` +
        `stderr: ${(result.stderr ?? '').slice(0, 400)}`,
    )
  }
  return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'))
}

function report(items) {
  for (const item of items) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.detail ? ` — ${item.detail}` : ''}`)
  }
  return items.filter((item) => !item.ok).length
}

function shot(file, url, options) {
  spawnSync(CHROME, [...chromeFlags(options), `--virtual-time-budget=20000`, `--screenshot=${join(SHOT_DIR, file)}`, url], {
    encoding: 'utf8',
    timeout: 180000,
  })
}

function main() {
  if (!existsSync(SHOT_DIR)) mkdirSync(SHOT_DIR, { recursive: true })
  rmSync(PROFILE_DIR, { recursive: true, force: true })

  console.log('building the app…')
  build()
  writeHarness()

  console.log('\n--- walking the app: menu, import, exam, history ---')
  const flow = dump('flow')
  let failures = report(flow)

  const storageOk = flow.find((item) => item.name === 'candidate state storage is available')?.ok
  let restore = []
  if (storageOk) {
    console.log('\n--- reloading to check persistence ---')
    restore = dump('restore')
    failures += report(restore)
  } else {
    console.log('\n--- persistence checks skipped (file:// has no storage) ---')
  }

  // The transition is checked both ways: animated normally, and switched off
  // when the operating system asks for reduced motion.
  console.log('\n--- view transition ---')
  const motion = dump('motion', { reducedMotion: false })
  failures += report(motion)
  const motionReduced = dump('motion', { reducedMotion: true })
  failures += report(motionReduced)

  // An upgrade from the previous build: storage written with a single-value
  // scope is read by a fresh page load and has to arrive as a checked box.
  console.log('\n--- legacy question scope migration ---')
  const legacySeed = dump('seed-legacy')
  failures += report(legacySeed)
  const legacy = dump('legacy')
  failures += report(legacy)

  // The countdown running out hands the paper in: a real one-minute countdown,
  // fast-forwarded by the virtual clock, so it costs seconds of wall time.
  // Runs *after* the screenshots: it clears this attempt's answers, and the
  // exam screenshot is meant to show a half-finished paper.
  console.log('\n--- screenshots ---')
  // The plain build opens on the main menu.
  shot('01-main-menu.png', pathToFileURL(join(DIST, 'index.html')).href)
  shot('02-prep-lobby.png', harnessUrl('shot-prep'))
  shot('03-exam-interface.png', harnessUrl('shot-exam'))
  shot('04-history.png', harnessUrl('shot-history'))
  shot('05-read-only.png', harnessUrl('shot-read'))
  shot('06-import-questions.png', harnessUrl('shot-import'))
  shot('07-generate-questions.png', harnessUrl('shot-generate'))
  // The generated set as reviewed before saving, and the themed answer list.
  shot('08-generate-preview.png', harnessUrl('shot-generate-preview&llmMock=success'))
  shot('09-answer-list.png', harnessUrl('shot-exam-select'))
  // How a model that ignores the requested mix is reported.
  shot('10-generate-mix-mismatch.png', harnessUrl('shot-mix-mismatch&llmMock=wrong-mix'))
  // Several question types checked at once on the lobby's scope picker.
  shot('11-prep-scope-multi.png', harnessUrl('shot-prep-multi'))
  // The marked paper, with two explanations expanded.
  shot('12-result.png', harnessUrl('shot-result'))

  // Last, because handing a paper in by clock also clears its saved answers.
  console.log('\n--- time-up auto submission ---')
  const timeup = dump('timeup', { budget: 240000 })
  failures += report(timeup)

  const all = [
    ...flow,
    ...restore,
    ...motion,
    ...motionReduced,
    ...legacySeed,
    ...legacy,
    ...timeup,
  ]
  const total = all.length
  console.log(`\nUI_RESULT=${failures === 0 && total > 0 ? 'PASS' : 'FAIL'} (${total - failures}/${total})`)
  console.log(`screenshots: ${SHOT_DIR}`)
  if (failures > 0) process.exitCode = 1
}

try {
  main()
} catch (error) {
  console.error(`ERROR ${error.message}`)
  process.exitCode = 1
} finally {
  try {
    rmSync(join(DIST, '__harness.html'), { force: true })
    rmSync(PROFILE_DIR, { recursive: true, force: true })
  } catch {
    /* best effort */
  }
}
