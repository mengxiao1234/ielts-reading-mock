/**
 * Smoke test for the dev server.
 *
 * It does not start a server itself â€?point it at a running one:
 *   node scripts/smoke-test.mjs            (defaults to http://127.0.0.1:5173)
 *   SMOKE_URL=http://127.0.0.1:5199 node scripts/smoke-test.mjs
 *
 * It checks that the shell is served and that the React/TS modules are
 * actually transformed by esbuild, which is the part most likely to break on
 * an unusual machine.
 */

const BASE = process.env.SMOKE_URL ?? 'http://127.0.0.1:5173'
const checks = []

function record(name, ok, detail) {
  checks.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` â€?${detail}` : ''}`)
}

async function get(path) {
  const res = await fetch(BASE + path, { headers: { accept: '*/*' } })
  return { status: res.status, text: await res.text() }
}

async function waitForServer(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/`)
      if (res.ok) return true
    } catch {
      /* server not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

const up = await waitForServer()
record('dev server responds', up, BASE)
if (!up) {
  console.log('SMOKE_RESULT=FAIL')
  process.exit(1)
}

const index = await get('/')
record(
  'index.html served with #root mount point',
  index.status === 200 && index.text.includes('id="root"'),
  `status=${index.status} bytes=${index.text.length}`,
)
record('index.html references /src/main.tsx', index.text.includes('/src/main.tsx'))

const main = await get('/src/main.tsx')
record(
  'main.tsx compiled (JSX -> jsx runtime)',
  main.status === 200 && main.text.includes('jsx'),
  `status=${main.status} bytes=${main.text.length}`,
)

const app = await get('/src/App.tsx')
record(
  'App.tsx compiled and routes every view',
  app.status === 200 &&
    app.text.includes('MainMenu') &&
    app.text.includes('PrepView') &&
    app.text.includes('ExamView') &&
    app.text.includes('ReadView') &&
    app.text.includes('GenerateView') &&
    app.text.includes('ImportQuestionsDialog') &&
    app.text.includes('updateLlmSettings') &&
    app.text.includes('setArticleQuestions') &&
    app.text.includes('ResultView') &&
    app.text.includes('onSubmit') &&
    app.text.includes('jsx'),
  `status=${app.status} bytes=${app.text.length}`,
)

const prepView = await get('/src/components/PrepView.tsx')
record(
  'PrepView.tsx compiled with the pre-game lobby',
  prepView.status === 200 &&
    prepView.text.includes('Begin Test') &&
    prepView.text.includes('prep-warning') &&
    prepView.text.includes('Read passage only') &&
    prepView.text.includes('jsx'),
  `status=${prepView.status} bytes=${prepView.text.length}`,
)

const importQuestions = await get('/src/components/ImportQuestionsDialog.tsx')
record(
  'ImportQuestionsDialog.tsx compiled',
  importQuestions.status === 200 &&
    importQuestions.text.includes('importQuestionsFromJson') &&
    importQuestions.text.includes('import-q-errors'),
  `status=${importQuestions.status} bytes=${importQuestions.text.length}`,
)

const readView = await get('/src/components/ReadView.tsx')
record(
  'ReadView.tsx compiled with the untimed reading view',
  readView.status === 200 &&
    readView.text.includes('PassagePane') &&
    readView.text.includes('read-badge'),
  `status=${readView.status} bytes=${readView.text.length}`,
)

const generateView = await get('/src/components/GenerateView.tsx')
record(
  'GenerateView.tsx compiled with the real generation flow',
  generateView.status === 200 &&
    generateView.text.includes('Base URL') &&
    generateView.text.includes('generate-placeholder') &&
    generateView.text.includes('generateQuestions') &&
    generateView.text.includes('Save to article') &&
    generateView.text.includes('data-type-count') &&
    generateView.text.includes('data-total-questions') &&
    generateView.text.includes('llmMock'),
  `status=${generateView.status} bytes=${generateView.text.length}`,
)

const generate = await get('/src/lib/generate.ts')
record(
  'generate.ts compiled with prompts, mix checking, retry and the transport',
  generate.status === 200 &&
    generate.text.includes('buildSystemPrompt') &&
    generate.text.includes('buildUserPrompt') &&
    generate.text.includes('buildRetryPrompt') &&
    generate.text.includes('checkTypeCounts') &&
    generate.text.includes('mixContractLine') &&
    generate.text.includes('generateQuestions') &&
    generate.text.includes('createChatCompletion') &&
    generate.text.includes('start'),
  `status=${generate.status} bytes=${generate.text.length}`,
)

const llmSettings = await get('/src/lib/llmSettings.ts')
record(
  'llmSettings.ts compiled with the endpoint and mix helpers',
  llmSettings.status === 200 &&
    llmSettings.text.includes('normalizeLlmSettings') &&
    llmSettings.text.includes('buildChatCompletionsUrl') &&
    llmSettings.text.includes('totalRequestedQuestions') &&
    llmSettings.text.includes('isGeneratableMix') &&
    llmSettings.text.includes('api.deepseek.com'),
  `status=${llmSettings.status} bytes=${llmSettings.text.length}`,
)

const answerSelect = await get('/src/components/AnswerSelect.tsx')
record(
  'AnswerSelect.tsx compiled with the themed answer list',
  answerSelect.status === 200 &&
    answerSelect.text.includes('answer-options') &&
    answerSelect.text.includes('listbox') &&
    answerSelect.text.includes('answer-select-native'),
  `status=${answerSelect.status} bytes=${answerSelect.text.length}`,
)

const examView = await get('/src/components/ExamView.tsx')
record(
  'ExamView.tsx compiled with both panes',
  examView.status === 200 &&
    examView.text.includes('PassagePane') &&
    examView.text.includes('AnswerPane') &&
    examView.text.includes('jsx'),
  `status=${examView.status} bytes=${examView.text.length}`,
)

const library = await get('/src/lib/library.ts')
record(
  'library module compiled',
  library.status === 200 &&
    library.text.includes('splitIntoParagraphs') &&
    library.text.includes('normalizeLibrary') &&
    library.text.includes('filterGroupsByScope') &&
    library.text.includes('importQuestionsFromJson'),
  `status=${library.status} bytes=${library.text.length}`,
)

const grading = await get('/src/lib/grading.ts')
record(
  'grading.ts compiled with the marking engine',
  grading.status === 200 &&
    grading.text.includes('normalizeAnswerText') &&
    grading.text.includes('isAnswerCorrect') &&
    grading.text.includes('gradeAttempt') &&
    grading.text.includes('verdictLabel'),
  `status=${grading.status} bytes=${grading.text.length}`,
)

const resultView = await get('/src/components/ResultView.tsx')
record(
  'ResultView.tsx compiled with the marked paper',
  resultView.status === 200 &&
    resultView.text.includes('data-result-score') &&
    resultView.text.includes('Show explanation') &&
    resultView.text.includes('Try again') &&
    resultView.text.includes('jsx'),
  `status=${resultView.status} bytes=${resultView.text.length}`,
)

const css = await get('/src/styles/app.css')
record(
  'exam stylesheet served',
  css.status === 200 && css.text.includes('.navigator') && css.text.includes('.timer-clock'),
  `status=${css.status} bytes=${css.text.length}`,
)

const viewsCss = await get('/src/styles/views.css')
record(
  'views stylesheet served with the view transition',
  viewsCss.status === 200 &&
    viewsCss.text.includes('.menu-start') &&
    viewsCss.text.includes('.article-row') &&
    viewsCss.text.includes('@keyframes view-enter') &&
    viewsCss.text.includes('prefers-reduced-motion'),
  `status=${viewsCss.status} bytes=${viewsCss.text.length}`,
)

const failures = checks.filter((check) => !check.ok)
console.log(
  `SMOKE_RESULT=${failures.length === 0 ? 'PASS' : 'FAIL'} (${checks.length - failures.length}/${checks.length})`,
)
process.exit(failures.length === 0 ? 0 : 1)
