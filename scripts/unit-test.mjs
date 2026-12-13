/**
 * Unit tests for the pure logic that the interface depends on:
 * annotation segmentation and countdown formatting.
 *
 *   node scripts/unit-test.mjs
 *
 * Uses Node's built-in test runner; the TypeScript modules are loaded through
 * Node's native type stripping, so there is no build step and no test
 * dependency.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

const { buildSegments, overlaps, findIntersecting } = await import('../src/lib/annotations.ts')
const {
  displayPrompt,
  formatClock,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
} = await import('../src/lib/format.ts')
const {
  accuracyOf,
  articleStorageKeys,
  averageAccuracy,
  bestAccuracy,
  buildParagraphs,
  countQuestions,
  createHistoryRecord,
  createImportedArticle,
  EXAMPLE_QUESTIONS_JSON,
  examFromArticle,
  extractQuestionGroupsJson,
  filterGroupsByScope,
  importQuestionsFromJson,
  normalizeHistory,
  normalizeLibrary,
  normalizeQuestionScope,
  normalizeSettings,
  paragraphLabel,
  parseQuestionGroups,
  prepareImport,
  pruneQuestionScope,
  questionCount,
  questionRangeLabel,
  questionScopeOptions,
  questionStateKeys,
  questionTypesPresent,
  scopeStillAvailable,
  splitIntoParagraphs,
} = await import('../src/lib/library.ts')

const {
  DEFAULT_LLM_SETTINGS,
  DEFAULT_TYPE_COUNTS,
  MAX_PER_TYPE,
  MAX_TOTAL_QUESTIONS,
  buildChatCompletionsUrl,
  clampTypeCount,
  countFor,
  isGeneratableMix,
  looksLikeApiKey,
  normalizeLlmSettings,
  normalizeTypeCounts,
  requestedTypes,
  totalRequestedQuestions,
} = await import('../src/lib/llmSettings.ts')

const {
  EXAMPLE_QUESTIONS_PRETTY,
  exampleQuestionGroups,
} = await import('../src/data/exampleQuestions.ts')

const {
  explanationFor,
  gradeAttempt,
  gradeQuestion,
  isAnswerCorrect,
  isBlankAnswer,
  normalizeAnswerText,
  verdictLabel,
} = await import('../src/lib/grading.ts')

const {
  GenerationError,
  MAX_GENERATION_ATTEMPTS,
  buildRetryPrompt,
  buildSystemPrompt,
  buildUserPrompt,
  checkTypeCounts,
  describeChatError,
  describeType,
  generateQuestions,
  mismatchIssues,
  mixContractLine,
  validateGeneratedOutput,
} = await import('../src/lib/generate.ts')

let counter = 0
const ann = (overrides) => ({
  id: `a${(counter += 1)}`,
  paraId: 'p1',
  start: 0,
  end: 1,
  type: 'highlight',
  createdAt: 0,
  ...overrides,
})

/* ------------------------------------------------------------------ */
/* formatClock                                                         */
/* ------------------------------------------------------------------ */

test('formatClock renders mm:ss', () => {
  assert.equal(formatClock(1200), '20:00')
  assert.equal(formatClock(59), '00:59')
  assert.equal(formatClock(0), '00:00')
  assert.equal(formatClock(605), '10:05')
})

test('formatClock adds hours only when needed', () => {
  assert.equal(formatClock(3600), '1:00:00')
  assert.equal(formatClock(3661), '1:01:01')
  assert.equal(formatClock(3599), '59:59')
})

test('formatClock never goes negative', () => {
  assert.equal(formatClock(-5), '00:00')
})

/* ------------------------------------------------------------------ */
/* overlaps                                                            */
/* ------------------------------------------------------------------ */

test('overlaps detects genuine intersections', () => {
  assert.equal(overlaps(ann({ start: 0, end: 5 }), 3, 8), true)
  assert.equal(overlaps(ann({ start: 3, end: 8 }), 0, 5), true)
  assert.equal(overlaps(ann({ start: 2, end: 4 }), 0, 10), true)
})

test('overlaps ignores merely touching ranges', () => {
  assert.equal(overlaps(ann({ start: 0, end: 5 }), 5, 10), false)
  assert.equal(overlaps(ann({ start: 5, end: 10 }), 0, 5), false)
  assert.equal(overlaps(ann({ start: 8, end: 10 }), 0, 5), false)
})

/* ------------------------------------------------------------------ */
/* findIntersecting                                                    */
/* ------------------------------------------------------------------ */

test('findIntersecting filters by paragraph and type', () => {
  const all = [
    ann({ paraId: 'p1', start: 0, end: 5, type: 'highlight' }),
    ann({ paraId: 'p1', start: 4, end: 9, type: 'underline' }),
    ann({ paraId: 'p2', start: 0, end: 5, type: 'highlight' }),
  ]
  assert.equal(findIntersecting(all, 'p1', 3, 6).length, 2)
  assert.equal(findIntersecting(all, 'p1', 3, 6, ['underline']).length, 1)
  assert.equal(findIntersecting(all, 'p2', 3, 6).length, 1)
  assert.equal(findIntersecting(all, 'p3', 0, 99).length, 0)
})

/* ------------------------------------------------------------------ */
/* buildSegments                                                       */
/* ------------------------------------------------------------------ */

test('buildSegments returns the whole text when there are no annotations', () => {
  const { segments, markers } = buildSegments('abcdefghij', [])
  assert.equal(segments.length, 1)
  assert.equal(segments[0].text, 'abcdefghij')
  assert.equal(markers.length, 0)
})

test('buildSegments never loses or duplicates characters', () => {
  const text = 'abcdefghij'
  const { segments } = buildSegments(text, [
    ann({ start: 2, end: 5 }),
    ann({ start: 0, end: 3, type: 'underline' }),
    ann({ start: 6, end: 9, type: 'note', note: 'hello' }),
  ])
  assert.equal(segments.map((s) => s.text).join(''), text)
  assert.deepEqual(
    segments.map((s) => [s.start, s.end]),
    [[0, 2], [2, 3], [3, 5], [5, 6], [6, 9], [9, 10]],
  )
})

test('buildSegments splits around a single highlight', () => {
  const { segments } = buildSegments('abcdefghij', [ann({ start: 2, end: 5 })])
  assert.deepEqual(
    segments.map((s) => [s.text, Boolean(s.highlight)]),
    [['ab', false], ['cde', true], ['fghij', false]],
  )
})

test('buildSegments nests highlight, underline and note on the same run', () => {
  const { segments, markers } = buildSegments('abcdefghij', [
    ann({ start: 0, end: 10, type: 'highlight', color: 'yellow' }),
    ann({ start: 3, end: 6, type: 'underline' }),
    ann({ start: 4, end: 8, type: 'note', note: 'x' }),
  ])
  assert.equal(segments.map((s) => s.text).join(''), 'abcdefghij')

  const middle = segments.find((s) => s.start === 4 && s.end === 6)
  assert.ok(middle.highlight, 'highlight covers the middle run')
  assert.ok(middle.underline, 'underline covers the middle run')
  assert.ok(middle.note, 'note covers the middle run')

  const highlightOnly = segments.find((s) => s.start === 0 && s.end === 3)
  assert.equal(highlightOnly.underline, undefined)
  assert.equal(highlightOnly.note, undefined)

  // The note marker belongs at the note's end offset.
  assert.equal(markers.length, 1)
  assert.equal(markers[0].offset, 8)
})

test('buildSegments lets the widest highlight win', () => {
  const outer = ann({ start: 2, end: 8 })
  const inner = ann({ start: 4, end: 6 })
  const { segments } = buildSegments('abcdefghij', [inner, outer])
  const nested = segments.find((s) => s.start === 4 && s.end === 6)
  assert.equal(nested.highlight.id, outer.id)
})

test('buildSegments clips annotations that run past the end of the paragraph', () => {
  const { segments, markers } = buildSegments('abcdefghij', [
    ann({ start: 8, end: 40, type: 'note', note: 'tail' }),
  ])
  assert.equal(segments.map((s) => s.text).join(''), 'abcdefghij')
  assert.equal(segments[segments.length - 1].end, 10)
  assert.equal(markers[0].offset, 10)
})

test('buildSegments drops empty and fully out-of-range annotations', () => {
  const { segments, markers } = buildSegments('abcdefghij', [
    ann({ start: 3, end: 3 }),
    ann({ start: 20, end: 30 }),
  ])
  assert.equal(segments.length, 1)
  assert.equal(segments[0].text, 'abcdefghij')
  assert.equal(markers.length, 0)
})

test('buildSegments handles annotations that cover the entire paragraph', () => {
  const { segments } = buildSegments('abc', [ann({ start: 0, end: 3, type: 'underline' })])
  assert.equal(segments.length, 1)
  assert.equal(segments[0].text, 'abc')
  assert.ok(segments[0].underline)
})

/* ================================================================== */
/* Library: paragraph labelling and import parsing                     */
/* ================================================================== */

test('paragraphLabel runs A-Z then continues AA, AB...', () => {
  assert.equal(paragraphLabel(0), 'A')
  assert.equal(paragraphLabel(1), 'B')
  assert.equal(paragraphLabel(25), 'Z')
  assert.equal(paragraphLabel(26), 'AA')
  assert.equal(paragraphLabel(27), 'AB')
  assert.equal(paragraphLabel(51), 'AZ')
  assert.equal(paragraphLabel(52), 'BA')
})

test('splitIntoParagraphs splits on blank lines', () => {
  const text = 'First paragraph.\n\nSecond paragraph.\n\n\nThird paragraph.'
  assert.deepEqual(splitIntoParagraphs(text), [
    'First paragraph.',
    'Second paragraph.',
    'Third paragraph.',
  ])
})

test('splitIntoParagraphs falls back to one paragraph per line', () => {
  // Pasted prose often has no blank lines at all.
  assert.deepEqual(splitIntoParagraphs('Line one.\nLine two.\nLine three.'), [
    'Line one.',
    'Line two.',
    'Line three.',
  ])
})

test('splitIntoParagraphs joins wrapped lines inside a paragraph', () => {
  const text = 'A sentence that was\nwrapped across lines.\n\nAnother paragraph.'
  assert.deepEqual(splitIntoParagraphs(text), [
    'A sentence that was wrapped across lines.',
    'Another paragraph.',
  ])
})

test('splitIntoParagraphs normalises CRLF, BOM and stray whitespace', () => {
  const text = '\uFEFFFirst   para.\r\n\r\nSecond\t\tpara.\r\n'
  assert.deepEqual(splitIntoParagraphs(text), ['First para.', 'Second para.'])
})

test('splitIntoParagraphs returns nothing for empty or blank input', () => {
  assert.deepEqual(splitIntoParagraphs(''), [])
  assert.deepEqual(splitIntoParagraphs('   \n\n  \t '), [])
})

test('prepareImport lifts a short first line out as the title', () => {
  const draft = prepareImport('The Science of Sleep\n\nSleep is not a single state.\n\nIt has stages.')
  assert.equal(draft.title, 'The Science of Sleep')
  assert.equal(draft.titleTakenFromFirstLine, true)
  assert.equal(draft.body.startsWith('Sleep is not'), true)
  assert.deepEqual(splitIntoParagraphs(draft.body), [
    'Sleep is not a single state.',
    'It has stages.',
  ])
})

test('prepareImport does not treat a long opening line as a title', () => {
  const long = 'x'.repeat(120)
  const draft = prepareImport(`${long}\n\nBody paragraph.`)
  assert.equal(draft.titleTakenFromFirstLine, false)
  assert.equal(draft.title, '')
  assert.equal(draft.body.includes(long), true)
})

test('prepareImport needs a blank line after the first line', () => {
  const draft = prepareImport('Heading line\nBody line\nMore body')
  assert.equal(draft.titleTakenFromFirstLine, false)
  assert.equal(draft.body.includes('Heading line'), true)
})

test('prepareImport falls back to the supplied file name', () => {
  const draft = prepareImport('Just one paragraph of prose.', 'my-article')
  assert.equal(draft.title, 'my-article')
  assert.equal(draft.titleTakenFromFirstLine, false)
  // A single line must never be swallowed as a title, leaving an empty body.
  assert.equal(draft.body, 'Just one paragraph of prose.')
  assert.deepEqual(splitIntoParagraphs(draft.body), ['Just one paragraph of prose.'])
})

test('prepareImport keeps the body when a title has no paragraphs after it', () => {
  const draft = prepareImport('Only A Heading\n\n', 'fallback')
  assert.equal(draft.titleTakenFromFirstLine, false)
  assert.equal(draft.title, 'fallback')
  assert.equal(draft.body.includes('Only A Heading'), true)
})

test('prepareImport handles empty input', () => {
  const draft = prepareImport('', 'fallback')
  assert.equal(draft.title, 'fallback')
  assert.equal(draft.body, '')
})

test('buildParagraphs numbers paragraphs A, B, C with stable ids', () => {
  const paragraphs = buildParagraphs(['one', 'two', 'three'])
  assert.deepEqual(
    paragraphs.map((p) => [p.id, p.label, p.text]),
    [
      ['p1', 'A', 'one'],
      ['p2', 'B', 'two'],
      ['p3', 'C', 'three'],
    ],
  )
})

test('createImportedArticle produces a question-less library entry', () => {
  const article = createImportedArticle({
    title: '  My Passage  ',
    paragraphs: buildParagraphs(['alpha', 'beta']),
    durationMin: 25,
  })
  assert.equal(article.title, 'My Passage')
  assert.equal(article.source, 'imported')
  assert.equal(article.durationSec, 1500)
  assert.deepEqual(article.groups, [])
  assert.equal(article.paragraphs.length, 2)
  assert.match(article.id, /^article-/)
})

test('createImportedArticle clamps the time limit and titles gaps', () => {
  const tiny = createImportedArticle({ title: '   ', paragraphs: [], durationMin: 0 })
  assert.equal(tiny.title, 'Untitled passage')
  assert.equal(tiny.durationSec, 60)
})

test('examFromArticle maps the stored article onto the exam shape', () => {
  const stored = {
    id: 'art-1',
    title: 'Deep Water',
    partLabel: 'READING PASSAGE 1',
    subtitle: 'Twenty minutes.',
    paragraphs: buildParagraphs(['alpha']),
    groups: [
      {
        id: 'g1',
        rangeLabel: 'Questions 1–2',
        instruction: 'Do this.',
        questions: [
          { id: 'q1', number: 1, type: 'text', prompt: 'a {{blank}} b' },
          { id: 'q2', number: 2, type: 'text', prompt: 'c {{blank}} d' },
        ],
      },
    ],
    durationSec: 900,
    source: 'imported',
    createdAt: 5,
  }
  const exam = examFromArticle(stored)
  assert.equal(exam.id, 'art-1')
  assert.equal(exam.durationSec, 900)
  assert.equal(exam.passage.title, 'Deep Water')
  assert.equal(exam.passage.partLabel, 'READING PASSAGE 1')
  assert.equal(exam.passage.paragraphs.length, 1)
  assert.equal(questionCount(stored), 2)
  assert.equal(exam.groups.length, 1)
})

test('questionCount sums questions across groups', () => {
  assert.equal(questionCount({ groups: [] }), 0)
  assert.equal(
    questionCount({
      groups: [
        { questions: [{}, {}, {}] },
        { questions: [{}] },
      ],
    }),
    4,
  )
})

test('articleStorageKeys keeps the historical per-article key format', () => {
  const keys = articleStorageKeys('demo-passage-1')
  assert.equal(keys.length, 6)
  assert.ok(keys.includes('demo-passage-1:answers'))
  assert.ok(keys.includes('demo-passage-1:annotations'))
  assert.ok(keys.every((key) => key.startsWith('demo-passage-1:')))
})

/* ================================================================== */
/* History                                                             */
/* ================================================================== */

test('accuracyOf rounds to one decimal and clamps', () => {
  assert.equal(accuracyOf(13, 13), 100)
  assert.equal(accuracyOf(0, 13), 0)
  assert.equal(accuracyOf(9, 13), 69.2)
  assert.equal(accuracyOf(1, 3), 33.3)
  assert.equal(accuracyOf(20, 13), 100)
  assert.equal(accuracyOf(-4, 13), 0)
  assert.equal(accuracyOf(5, 0), 0)
})

test('createHistoryRecord derives accuracy and clamps the inputs', () => {
  const record = createHistoryRecord({
    articleId: 'art-1',
    articleTitle: 'Deep Water',
    correct: 30,
    total: 13,
    durationSec: -5,
    recordedAt: 1700000000000,
  })
  assert.equal(record.correct, 13)
  assert.equal(record.total, 13)
  assert.equal(record.accuracy, 100)
  assert.equal(record.durationSec, 0)
  assert.equal(record.recordedAt, 1700000000000)
  assert.match(record.id, /^attempt-/)
})

test('createHistoryRecord tolerates a zero total', () => {
  const record = createHistoryRecord({
    articleId: 'a',
    articleTitle: 't',
    correct: 3,
    total: 0,
    durationSec: 60,
  })
  assert.equal(record.total, 1)
  assert.equal(record.correct, 1)
  assert.equal(record.accuracy, 100)
})

test('averageAccuracy and bestAccuracy handle the empty case', () => {
  assert.equal(averageAccuracy([]), 0)
  assert.equal(bestAccuracy([]), 0)
  const records = [{ accuracy: 50 }, { accuracy: 75.5 }, { accuracy: 100 }]
  assert.equal(averageAccuracy(records), 75.2)
  assert.equal(bestAccuracy(records), 100)
})

/* ================================================================== */
/* Formatting helpers                                                  */
/* ================================================================== */

test('formatDateTime renders a stable YYYY-MM-DD HH:mm', () => {
  assert.equal(formatDateTime(new Date(2025, 0, 31, 14, 5).getTime()), '2025-01-31 14:05')
  assert.equal(formatDateTime(new Date(2024, 11, 1, 9, 0).getTime()), '2024-12-01 09:00')
})

test('formatDuration renders minutes and seconds, or hours', () => {
  assert.equal(formatDuration(0), '0m 00s')
  assert.equal(formatDuration(1122), '18m 42s')
  assert.equal(formatDuration(59), '0m 59s')
  assert.equal(formatDuration(3600), '1h 00m')
  assert.equal(formatDuration(3900), '1h 05m')
  assert.equal(formatDuration(-10), '0m 00s')
})

test('displayPrompt draws the blank without stray spaces', () => {
  assert.equal(
    displayPrompt('Surface currents are driven mainly by {{blank}}.'),
    'Surface currents are driven mainly by ______.',
  )
  // A blank in the middle of a sentence keeps exactly one space on each side.
  assert.equal(
    displayPrompt('The deep ocean is dark because seawater {{blank}} light.'),
    'The deep ocean is dark because seawater ______ light.',
  )
  assert.equal(displayPrompt('No blank here.'), 'No blank here.')
})

test('formatRelativeTime describes recent timestamps', () => {
  const now = new Date(2025, 5, 15, 12, 0).getTime()
  const ago = (ms) => formatRelativeTime(now - ms, now)
  assert.equal(ago(0), 'just now')
  assert.equal(ago(30 * 1000), 'just now')
  assert.equal(ago(5 * 60 * 1000), '5 min ago')
  assert.equal(ago(3 * 3600 * 1000), '3 h ago')
  assert.equal(ago(25 * 3600 * 1000), 'yesterday')
  assert.equal(ago(4 * 24 * 3600 * 1000), '4 days ago')
  assert.equal(ago(60 * 24 * 3600 * 1000), '2 mo ago')
  assert.equal(ago(400 * 24 * 3600 * 1000), '1 y ago')
})

/* ================================================================== */
/* Defensive reads from localStorage                                   */
/* ================================================================== */

const validArticle = (overrides = {}) => ({
  id: 'a1',
  title: 'Title',
  partLabel: 'READING PASSAGE 1',
  paragraphs: [{ id: 'p1', label: 'A', text: 'hello' }],
  groups: [],
  durationSec: 1200,
  source: 'imported',
  createdAt: 1,
  ...overrides,
})

test('normalizeLibrary rejects anything that is not a usable article', () => {
  assert.deepEqual(normalizeLibrary(null), [])
  assert.deepEqual(normalizeLibrary('nope'), [])
  assert.deepEqual(normalizeLibrary([null, 42, {}]), [])
  // An article with no readable paragraphs is unusable.
  assert.deepEqual(normalizeLibrary([validArticle({ paragraphs: [] })]), [])
  // Duplicate ids are collapsed to the first occurrence.
  const dupes = normalizeLibrary([validArticle(), validArticle({ title: 'Second' })])
  assert.equal(dupes.length, 1)
  assert.equal(dupes[0].title, 'Title')
})

test('normalizeLibrary repairs missing fields and drops empty paragraphs', () => {
  const [article] = normalizeLibrary([
    validArticle({
      title: undefined,
      partLabel: undefined,
      durationSec: 5,
      source: 'weird',
      paragraphs: [
        { id: 'p1', label: 'A', text: 'kept' },
        { id: 'p2', label: 'B', text: '' },
        { id: 'p3', text: 'new label needed' },
      ],
    }),
  ])
  assert.equal(article.title, 'Untitled passage')
  assert.equal(article.partLabel, 'READING PASSAGE 1')
  assert.equal(article.durationSec, 60)
  assert.equal(article.source, 'imported')
  assert.deepEqual(
    article.paragraphs.map((p) => p.label),
    ['A', 'C'],
  )
})

test('normalizeHistory drops unusable rows, recomputes accuracy and sorts', () => {
  const records = normalizeHistory([
    { id: 'r1', total: 10, correct: 4, recordedAt: 100 },
    { id: 'r2', total: 0, correct: 5, recordedAt: 200 },
    null,
    'nope',
    { id: 'r3', total: 20, correct: 20, recordedAt: 300, accuracy: 3 },
  ])
  assert.deepEqual(
    records.map((r) => r.id),
    ['r3', 'r1'],
  )
  assert.equal(records[0].accuracy, 100)
  assert.equal(records[1].accuracy, 40)
})

test('normalizeSettings clamps everything into range', () => {
  assert.deepEqual(normalizeSettings(null), {
    defaultDurationMin: 20,
    defaultLabelStyle: 'letter',
    defaultFontScale: 1,
  })
  assert.deepEqual(normalizeSettings({ defaultDurationMin: 999, defaultLabelStyle: 'number', defaultFontScale: 9 }), {
    defaultDurationMin: 180,
    defaultLabelStyle: 'number',
    defaultFontScale: 1.7,
  })
  assert.deepEqual(normalizeSettings({ defaultDurationMin: 0, defaultFontScale: 0.1 }), {
    defaultDurationMin: 1,
    defaultLabelStyle: 'letter',
    defaultFontScale: 0.85,
  })
})

/* ================================================================== */
/* Question scope (pre-game lobby)                                     */
/* ================================================================== */

/** Same shape as the built-in sample: five heading items, four T/F/NG, four blanks. */
const scopeGroups = () => [
  {
    id: 'g1',
    rangeLabel: 'Questions 1–5',
    instruction: 'Headings',
    questions: [1, 2, 3, 4, 5].map((n) => ({ id: `q${n}`, number: n, type: 'select', prompt: '' })),
  },
  {
    id: 'g2',
    rangeLabel: 'Questions 6–9',
    instruction: 'True/False',
    questions: [6, 7, 8, 9].map((n) => ({ id: `q${n}`, number: n, type: 'radio', prompt: '' })),
  },
  {
    id: 'g3',
    rangeLabel: 'Questions 10–13',
    instruction: 'Completion',
    questions: [10, 11, 12, 13].map((n) => ({ id: `q${n}`, number: n, type: 'text', prompt: '' })),
  },
]

test('questionRangeLabel renders single and ranged labels', () => {
  assert.equal(questionRangeLabel([]), '')
  assert.equal(questionRangeLabel([7]), 'Question 7')
  assert.equal(questionRangeLabel([9, 6, 7, 8]), 'Questions 6–9')
  assert.equal(questionRangeLabel([1]), 'Question 1')
})

test('questionScopeOptions offers all questions plus each type present, in order', () => {
  const options = questionScopeOptions(scopeGroups())
  assert.deepEqual(
    options.map((option) => [option.value, option.count, option.rangeLabel]),
    [
      ['all', 13, 'Questions 1–13'],
      ['select', 5, 'Questions 1–5'],
      ['radio', 4, 'Questions 6–9'],
      ['text', 4, 'Questions 10–13'],
    ],
  )
  assert.equal(options[1].label, 'List / heading matching')
  assert.equal(options[2].label, 'Multiple choice')
  assert.equal(options[3].label, 'Sentence completion')
})

test('questionScopeOptions skips types that are not present', () => {
  const onlyCompletion = [scopeGroups()[2]]
  const options = questionScopeOptions(onlyCompletion)
  assert.deepEqual(
    options.map((option) => option.value),
    ['all', 'text'],
  )
})

test('questionScopeOptions is empty when the passage has no questions', () => {
  assert.deepEqual(questionScopeOptions([]), [])
  assert.deepEqual(questionScopeOptions([{ id: 'g', rangeLabel: '', instruction: '', questions: [] }]), [])
})

test('filterGroupsByScope keeps each question on its original number', () => {
  const scoped = filterGroupsByScope(scopeGroups(), 'radio')
  assert.equal(scoped.length, 1)
  assert.deepEqual(
    scoped[0].questions.map((question) => question.number),
    [6, 7, 8, 9],
  )
  // Range labels stay accurate because nothing is renumbered.
  assert.equal(scoped[0].rangeLabel, 'Questions 6–9')
  assert.equal(countQuestions(scoped), 4)
})

test("filterGroupsByScope returns the original groups for 'all'", () => {
  const groups = scopeGroups()
  assert.equal(filterGroupsByScope(groups, 'all'), groups)
})

test('filterGroupsByScope drops groups with no matching questions', () => {
  const scoped = filterGroupsByScope(scopeGroups(), 'text')
  assert.equal(scoped.length, 1)
  assert.equal(scoped[0].id, 'g3')
  assert.deepEqual(
    scoped[0].questions.map((question) => question.number),
    [10, 11, 12, 13],
  )
})

test('filterGroupsByScope leaves the input untouched', () => {
  const groups = scopeGroups()
  const before = JSON.stringify(groups)
  filterGroupsByScope(groups, 'radio')
  assert.equal(JSON.stringify(groups), before)
})

test('examFromArticle applies the article question scope', () => {
  const article = {
    id: 'a1',
    title: 'T',
    partLabel: 'READING PASSAGE 1',
    paragraphs: buildParagraphs(['alpha']),
    groups: scopeGroups(),
    durationSec: 1020,
    questionScope: 'text',
    source: 'imported',
    createdAt: 1,
  }
  const exam = examFromArticle(article)
  assert.equal(exam.durationSec, 1020)
  assert.equal(exam.groups.length, 1)
  assert.equal(countQuestions(exam.groups), 4)
})

test('examFromArticle lets an explicit scope override the stored one', () => {
  const article = {
    id: 'a1',
    title: 'T',
    partLabel: 'READING PASSAGE 1',
    paragraphs: buildParagraphs(['alpha']),
    groups: scopeGroups(),
    durationSec: 1200,
    questionScope: 'text',
    source: 'imported',
    createdAt: 1,
  }
  assert.equal(countQuestions(examFromArticle(article, 'select').groups), 5)
  assert.equal(countQuestions(examFromArticle(article, 'all').groups), 13)
  // No stored scope and no argument means everything.
  assert.equal(countQuestions(examFromArticle({ ...article, questionScope: undefined }).groups), 13)
})

test('normalizeLibrary migrates a legacy single-value scope into a list', () => {
  const withScope = (value) =>
    normalizeLibrary([
      {
        id: 'a1',
        title: 'T',
        paragraphs: [{ id: 'p1', label: 'A', text: 'hello' }],
        groups: [],
        durationSec: 1200,
        questionScope: value,
      },
    ])[0].questionScope

  // Old builds stored one question type; that is now a one-item list.
  assert.deepEqual(withScope('radio'), ['radio'])
  assert.deepEqual(withScope('text'), ['text'])
  // 'all' (and anything unusable) is the empty list, which is "the whole set".
  assert.deepEqual(withScope('all'), [])
  assert.deepEqual(withScope('nonsense'), [])
  assert.deepEqual(withScope(undefined), [])
  assert.deepEqual(withScope(42), [])
  // A list is de-duplicated and stored in canonical order.
  assert.deepEqual(withScope(['text', 'radio', 'radio']), ['radio', 'text'])
  assert.deepEqual(withScope(['text', 'nonsense', 7, null]), ['text'])
  assert.deepEqual(withScope([]), [])
})

test('countQuestions totals a set of groups', () => {
  assert.equal(countQuestions([]), 0)
  assert.equal(countQuestions(scopeGroups()), 13)
})

/* ------------------------------------------------------------------ */
/* Multi-select question scope                                         */
/* ------------------------------------------------------------------ */

test('normalizeQuestionScope returns the canonical list form', () => {
  assert.deepEqual(normalizeQuestionScope(['text', 'radio']), ['radio', 'text'])
  assert.deepEqual(normalizeQuestionScope(['select', 'select']), ['select'])
  assert.deepEqual(normalizeQuestionScope([]), [])
  // Legacy single values migrate to a one-item list, and 'all' to the empty list.
  assert.deepEqual(normalizeQuestionScope('radio'), ['radio'])
  assert.deepEqual(normalizeQuestionScope('all'), [])
  assert.deepEqual(normalizeQuestionScope(undefined), [])
  assert.deepEqual(normalizeQuestionScope(null), [])
  assert.deepEqual(normalizeQuestionScope('essay'), [])
  assert.deepEqual(normalizeQuestionScope({ 0: 'radio' }), [])
})

test('questionTypesPresent lists each type once, in first-seen order', () => {
  assert.deepEqual(questionTypesPresent(scopeGroups()), ['select', 'radio', 'text'])
  assert.deepEqual(questionTypesPresent([scopeGroups()[2]]), ['text'])
  assert.deepEqual(questionTypesPresent([]), [])
})

test('filterGroupsByScope keeps every selected type', () => {
  const scoped = filterGroupsByScope(scopeGroups(), ['radio', 'text'])
  assert.deepEqual(
    scoped.map((group) => group.id),
    ['g2', 'g3'],
  )
  assert.equal(countQuestions(scoped), 8)
  // Order of the stored list must not reorder the passage.
  assert.deepEqual(
    filterGroupsByScope(scopeGroups(), ['text', 'radio']).map((group) => group.id),
    ['g2', 'g3'],
  )
})

test('filterGroupsByScope keeps only the selected questions of a mixed group', () => {
  const mixed = [
    {
      id: 'mixed',
      rangeLabel: 'Questions 1–3',
      instruction: 'x',
      questions: [
        { id: 'q1', number: 1, type: 'text', prompt: 'a {{blank}}.' },
        { id: 'q2', number: 2, type: 'radio', prompt: 'b' },
        { id: 'q3', number: 3, type: 'text', prompt: 'c {{blank}}.' },
      ],
    },
  ]
  const scoped = filterGroupsByScope(mixed, ['text'])
  assert.deepEqual(
    scoped[0].questions.map((question) => question.number),
    [1, 3],
  )
  assert.equal(scoped[0].rangeLabel, 'Questions 1–3')
  // Both types selected means the group is returned whole.
  assert.equal(filterGroupsByScope(mixed, ['text', 'radio'])[0].questions.length, 3)
})

test('filterGroupsByScope treats an empty selection as the whole set', () => {
  const groups = scopeGroups()
  assert.equal(filterGroupsByScope(groups, []), groups)
  assert.equal(filterGroupsByScope(groups, undefined), groups)
  // A legacy single value still narrows to that one type.
  assert.equal(countQuestions(filterGroupsByScope(groups, 'radio')), 4)
})

test('filterGroupsByScope drops every group when no selected type exists', () => {
  assert.deepEqual(filterGroupsByScope([scopeGroups()[1]], ['text']), [])
})

test('pruneQuestionScope drops types a new question set no longer has', () => {
  const noChoice = [scopeGroups()[0], scopeGroups()[2]]
  assert.deepEqual(pruneQuestionScope(noChoice, ['radio', 'text']), ['text'])
  // Nothing in common: back to "all questions" rather than an empty attempt.
  assert.deepEqual(pruneQuestionScope(noChoice, ['radio']), [])
  // An empty scope stays empty (it is already "all").
  assert.deepEqual(pruneQuestionScope(scopeGroups(), []), [])
  assert.deepEqual(pruneQuestionScope(scopeGroups(), ['select', 'text']), ['select', 'text'])
})

test('scopeStillAvailable understands a multi-select scope', () => {
  const groups = scopeGroups()
  assert.equal(scopeStillAvailable(groups, ['radio', 'text']), true)
  // One surviving type is enough to keep the drill meaningful.
  assert.equal(scopeStillAvailable(groups, ['select', 'radio']), true)
  assert.equal(scopeStillAvailable(groups, ['select']), true)
  assert.equal(scopeStillAvailable([scopeGroups()[1]], ['text']), false)
  assert.equal(scopeStillAvailable(groups, []), true)
  assert.equal(scopeStillAvailable([], []), false)
})

test('examFromArticle practises a combination of question types', () => {
  const article = {
    id: 'a1',
    title: 'T',
    partLabel: 'READING PASSAGE 1',
    paragraphs: buildParagraphs(['alpha']),
    groups: scopeGroups(),
    durationSec: 1020,
    questionScope: ['radio', 'text'],
    source: 'imported',
    createdAt: 1,
  }
  const exam = examFromArticle(article)
  assert.equal(countQuestions(exam.groups), 8)
  assert.deepEqual(
    exam.groups.flatMap((group) => group.questions.map((question) => question.type)),
    ['radio', 'radio', 'radio', 'radio', 'text', 'text', 'text', 'text'],
  )
  // An explicit argument still wins over the stored selection.
  assert.equal(countQuestions(examFromArticle(article, ['text']).groups), 4)
  assert.equal(countQuestions(examFromArticle(article, []).groups), 13)
})

/* ================================================================== */
/* Manual question import (JSON validation)                            */
/* ================================================================== */

/** A minimal valid payload that individual tests then break. */
const validPayload = () => ({
  instruction: 'Choose the correct answer.',
  questions: [
    {
      number: 1,
      type: 'radio',
      prompt: 'A statement about the passage.',
      options: [
        { value: 'TRUE', label: 'TRUE' },
        { value: 'FALSE', label: 'FALSE' },
      ],
      answer: 'TRUE',
      evidence: 'A statement about the passage.',
    },
  ],
})

/** First error path, for asserting where a problem was located. */
const firstPath = (result) => (result.errors[0] ? result.errors[0].path : null)

test('importQuestionsFromJson asks for input when the box is empty', () => {
  const result = importQuestionsFromJson('   ')
  assert.equal(result.ok, false)
  assert.match(result.errors[0].message, /Paste the questions JSON/)
})

test('importQuestionsFromJson reports malformed JSON without throwing', () => {
  const result = importQuestionsFromJson('[{ "questions": ')
  assert.equal(result.ok, false)
  assert.match(result.errors[0].message, /^Invalid JSON/)
  assert.deepEqual(result.groups, [])
})

test('parseQuestionGroups rejects an unusable top-level shape', () => {
  assert.equal(parseQuestionGroups(42).ok, false)
  assert.match(parseQuestionGroups(42).errors[0].message, /Expected an array of question groups/)
  assert.equal(parseQuestionGroups({ nope: true }).ok, false)
  assert.equal(parseQuestionGroups([]).ok, false)
  assert.match(parseQuestionGroups([]).errors[0].message, /no question groups/)
})

test('parseQuestionGroups accepts an array, an Exam-like object and a lone group', () => {
  const fromArray = parseQuestionGroups([validPayload()])
  assert.equal(fromArray.ok, true)

  const fromExam = parseQuestionGroups({ id: 'x', groups: [validPayload()] })
  assert.equal(fromExam.ok, true)

  const fromSingle = parseQuestionGroups(validPayload())
  assert.equal(fromSingle.ok, true)
  assert.equal(fromSingle.summary.questions, 1)
})

test('parseQuestionGroups summarises groups, questions and types', () => {
  const result = importQuestionsFromJson(EXAMPLE_QUESTIONS_JSON)
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.deepEqual(result.summary, {
    groups: 2,
    questions: 4,
    byType: { select: 0, radio: 2, text: 2 },
  })
})

test('the shipped example is valid but flags the two questions without a locating sentence', () => {
  const result = importQuestionsFromJson(EXAMPLE_QUESTIONS_JSON)
  assert.equal(result.ok, true)
  assert.equal(result.warnings.length, 2)
  assert.ok(result.warnings.every((issue) => /locating sentence/.test(issue.message)))
  assert.equal(result.warnings[0].path, 'groups[0].questions[1].evidence')
})

test('parseQuestionGroups keeps answers, hints and evidence', () => {
  const [group] = importQuestionsFromJson(EXAMPLE_QUESTIONS_JSON).groups
  assert.equal(group.rangeLabel, 'Questions 1\u20132')
  assert.equal(group.questions[0].answer, 'TRUE')
  assert.equal(
    group.questions[0].evidence,
    'Surface currents are driven mainly by wind.',
  )
  const [completion] = importQuestionsFromJson(EXAMPLE_QUESTIONS_JSON).groups[1].questions
  assert.equal(completion.inputHint, 'NO MORE THAN TWO WORDS')
  assert.equal(completion.evidence, 'Surface currents are driven mainly by wind.')
})

test('parseQuestionGroups rejects a group with no questions array', () => {
  const result = parseQuestionGroups([{ instruction: 'x' }])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions')
})

test('parseQuestionGroups requires a positive integer number', () => {
  const missing = validPayload()
  delete missing.questions[0].number
  assert.equal(firstPath(parseQuestionGroups([missing])), 'groups[0].questions[0].number')

  const zero = validPayload()
  zero.questions[0].number = 0
  assert.match(parseQuestionGroups([zero]).errors[0].message, /positive integer/)

  const fractional = validPayload()
  fractional.questions[0].number = 1.5
  assert.equal(parseQuestionGroups([fractional]).ok, false)
})

test('parseQuestionGroups rejects duplicate question numbers', () => {
  const payload = validPayload()
  payload.questions.push({ ...payload.questions[0], prompt: 'Another one.' })
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions[1].number')
  assert.match(result.errors[0].message, /already used/)
})

test('parseQuestionGroups rejects an unknown question type', () => {
  const payload = validPayload()
  payload.questions[0].type = 'essay'
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions[0].type')
  assert.match(result.errors[0].message, /select, radio, text/)
})

test('parseQuestionGroups requires a prompt and an answer', () => {
  const noPrompt = validPayload()
  noPrompt.questions[0].prompt = '   '
  assert.equal(firstPath(parseQuestionGroups([noPrompt])), 'groups[0].questions[0].prompt')

  const noAnswer = validPayload()
  delete noAnswer.questions[0].answer
  assert.equal(firstPath(parseQuestionGroups([noAnswer])), 'groups[0].questions[0].answer')
})

test('parseQuestionGroups requires options for select and radio', () => {
  for (const type of ['select', 'radio']) {
    const payload = validPayload()
    payload.questions[0].type = type
    delete payload.questions[0].options
    const result = parseQuestionGroups([payload])
    assert.equal(result.ok, false, type)
    assert.equal(firstPath(result), 'groups[0].questions[0].options')
    assert.match(result.errors[0].message, new RegExp(`"${type}" question`))
  }
})

test('parseQuestionGroups requires the answer to be one of the options', () => {
  const payload = validPayload()
  payload.questions[0].answer = 'MAYBE'
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions[0].answer')
  assert.match(result.errors[0].message, /not one of the option values \(TRUE, FALSE\)/)
})

test('parseQuestionGroups accepts plain-string options', () => {
  const payload = validPayload()
  payload.questions[0].options = ['TRUE', 'FALSE']
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.deepEqual(result.groups[0].questions[0].options, [
    { value: 'TRUE', label: 'TRUE' },
    { value: 'FALSE', label: 'FALSE' },
  ])
})

test('parseQuestionGroups rejects an option with neither value nor label', () => {
  const payload = validPayload()
  payload.questions[0].options = [{ value: '  ', label: '' }]
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions[0].options[0].value')
})

test('parseQuestionGroups accepts a "Select…" placeholder option', () => {
  // This is the shape the built-in sample and the generation prompt both use:
  // an empty value with a label is an affordance, never an answer.
  const payload = validPayload()
  payload.questions[0].options = [{ value: '', label: 'Select\u2026' }, 'A', 'B']
  payload.questions[0].answer = 'A'
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.deepEqual(result.groups[0].questions[0].options[0], { value: '', label: 'Select\u2026' })
})

test('parseQuestionGroups still refuses an empty answer', () => {
  const payload = validPayload()
  payload.questions[0].options = [{ value: '', label: 'Select\u2026' }, 'A']
  payload.questions[0].answer = ''
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[0].questions[0].answer')
})

test('parseQuestionGroups warns about a missing instruction and supplies a default', () => {
  const payload = validPayload()
  delete payload.instruction
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, true)
  assert.equal(result.groups[0].instruction, 'Answer the questions below.')
  assert.ok(result.warnings.some((issue) => /default rubric/.test(issue.message)))
})

test('parseQuestionGroups derives the range label from the question numbers', () => {
  const payload = validPayload()
  payload.questions = [
    { ...payload.questions[0], number: 6 },
    { ...payload.questions[0], number: 7, prompt: 'Second.' },
  ]
  const result = parseQuestionGroups([payload])
  assert.equal(result.groups[0].rangeLabel, 'Questions 6\u20137')
})

test('parseQuestionGroups warns when a text question carries options', () => {
  const payload = validPayload()
  payload.questions[0].type = 'text'
  payload.questions[0].answer = 'wind'
  const result = parseQuestionGroups([payload])
  assert.equal(result.ok, true)
  assert.equal(result.groups[0].questions[0].options, undefined)
  assert.ok(result.warnings.some((issue) => /ignores "options"/.test(issue.message)))
})

test('parseQuestionGroups carries a reference list through', () => {
  const payload = validPayload()
  payload.referenceList = {
    title: 'List of Headings',
    items: [{ value: 'i', label: 'First heading' }],
  }
  const result = parseQuestionGroups([payload])
  assert.deepEqual(result.groups[0].referenceList, {
    title: 'List of Headings',
    items: [{ value: 'i', label: 'First heading' }],
  })
})

test('parseQuestionGroups keeps supplied ids and invents the rest', () => {
  const payload = validPayload()
  payload.id = 'my-group'
  payload.questions[0].id = 'my-question'
  const result = parseQuestionGroups([payload])
  assert.equal(result.groups[0].id, 'my-group')
  assert.equal(result.groups[0].questions[0].id, 'my-question')

  const auto = parseQuestionGroups([validPayload()])
  assert.equal(auto.groups[0].id, 'g1')
  assert.equal(auto.groups[0].questions[0].id, 'q1')
})

test('parseQuestionGroups reports the second group by its own path', () => {
  const broken = validPayload()
  // Give it its own number, otherwise the duplicate-number check fires first.
  broken.questions[0].number = 2
  delete broken.questions[0].answer
  const result = parseQuestionGroups([validPayload(), broken])
  assert.equal(result.ok, false)
  assert.equal(firstPath(result), 'groups[1].questions[0].answer')
})

test('scopeStillAvailable tracks what a question set actually contains', () => {
  const groups = importQuestionsFromJson(EXAMPLE_QUESTIONS_JSON).groups
  assert.equal(groups.length, 2)
  assert.equal(scopeStillAvailable(groups, 'all'), true)
  assert.equal(scopeStillAvailable(groups, 'radio'), true)
  assert.equal(scopeStillAvailable(groups, 'text'), true)
  assert.equal(scopeStillAvailable(groups, 'select'), false)
  assert.equal(scopeStillAvailable([], 'all'), false)
})

test('questionStateKeys clears only the question-numbered state', () => {
  const keys = questionStateKeys('art-1')
  assert.deepEqual(keys, ['art-1:answers', 'art-1:marked'])
  // Annotations and UI preferences must survive a question import.
  assert.equal(keys.includes('art-1:annotations'), false)
  assert.equal(keys.includes('art-1:splitRatio'), false)
})

/* ------------------------------------------------------------------ */
/* Model output extraction                                             */
/* ------------------------------------------------------------------ */

test('extractQuestionGroupsJson passes clean JSON through untouched', () => {
  const clean = '[{"instruction":"x","questions":[]}]'
  assert.equal(extractQuestionGroupsJson(clean), clean)
  assert.equal(extractQuestionGroupsJson(`  \n${clean}\n  `), clean)
})

test('extractQuestionGroupsJson unwraps a fenced block', () => {
  const body = '[{"instruction":"x","questions":[]}]'
  assert.equal(extractQuestionGroupsJson('```json\n' + body + '\n```'), body)
  assert.equal(extractQuestionGroupsJson('```\n' + body + '\n```'), body)
})

test('extractQuestionGroupsJson prefers the JSON fence over a prose one', () => {
  const body = '[{"instruction":"x","questions":[]}]'
  const raw = 'Here is my working:\n```text\nignore me\n```\n```json\n' + body + '\n```'
  assert.equal(extractQuestionGroupsJson(raw), body)
})

test('extractQuestionGroupsJson drops the sentence before the payload', () => {
  const body = '{"groups":[{"instruction":"x","questions":[]}]}'
  assert.equal(extractQuestionGroupsJson('Sure! Here are the questions:\n' + body), body)
  assert.equal(extractQuestionGroupsJson(body + '\nLet me know if you want more.'), body)
})

test('extractQuestionGroupsJson leaves nonsense alone for the validator to explain', () => {
  assert.equal(extractQuestionGroupsJson('I cannot help with that.'), 'I cannot help with that.')
  assert.equal(extractQuestionGroupsJson(''), '')
})

/* ------------------------------------------------------------------ */
/* Endpoint normalisation                                              */
/* ------------------------------------------------------------------ */

test('buildChatCompletionsUrl accepts every way of writing the endpoint', () => {
  assert.equal(
    buildChatCompletionsUrl('https://api.deepseek.com'),
    'https://api.deepseek.com/chat/completions',
  )
  assert.equal(
    buildChatCompletionsUrl('https://api.deepseek.com/'),
    'https://api.deepseek.com/chat/completions',
  )
  assert.equal(
    buildChatCompletionsUrl('https://api.openai.com/v1'),
    'https://api.openai.com/v1/chat/completions',
  )
  assert.equal(
    buildChatCompletionsUrl('https://api.openai.com/v1/'),
    'https://api.openai.com/v1/chat/completions',
  )
  assert.equal(
    buildChatCompletionsUrl('  https://api.openai.com/v1/chat/completions  '),
    'https://api.openai.com/v1/chat/completions',
  )
  assert.equal(buildChatCompletionsUrl(''), '')
})

test('buildChatCompletionsUrl keeps a query string but never a fragment', () => {
  assert.equal(
    buildChatCompletionsUrl('https://gateway.test/v1?api-version=2024'),
    'https://gateway.test/v1/chat/completions?api-version=2024',
  )
  assert.equal(
    buildChatCompletionsUrl('https://gateway.test/v1#top'),
    'https://gateway.test/v1/chat/completions',
  )
})

/* ------------------------------------------------------------------ */
/* Persisted generation settings                                       */
/* ------------------------------------------------------------------ */

test('normalizeLlmSettings falls back to the shipped defaults', () => {
  assert.deepEqual(normalizeLlmSettings(undefined), DEFAULT_LLM_SETTINGS)
  assert.deepEqual(normalizeLlmSettings('nonsense'), DEFAULT_LLM_SETTINGS)
  // A hand-edited or older value must not be able to point the request nowhere.
  assert.equal(normalizeLlmSettings({ baseUrl: '   ' }).baseUrl, DEFAULT_LLM_SETTINGS.baseUrl)
  assert.equal(normalizeLlmSettings({ model: '' }).model, DEFAULT_LLM_SETTINGS.model)
})

test('normalizeLlmSettings keeps a real per-type configuration', () => {
  const settings = normalizeLlmSettings({
    baseUrl: ' https://api.openai.com/v1 ',
    model: ' gpt-4o-mini ',
    typeCounts: { select: 3, radio: 0, text: 5 },
  })
  assert.equal(settings.baseUrl, 'https://api.openai.com/v1')
  assert.equal(settings.model, 'gpt-4o-mini')
  assert.deepEqual(settings.typeCounts, { select: 3, radio: 0, text: 5 })
})

test('normalizeLlmSettings fills in a missing type and clamps a silly one', () => {
  assert.deepEqual(normalizeTypeCounts({ select: 2 }), { select: 2, radio: 0, text: 0 })
  assert.deepEqual(normalizeTypeCounts({ select: -4, radio: 999, text: 2.6 }), {
    select: 0,
    radio: MAX_PER_TYPE,
    text: 3,
  })
  // An explicitly empty mix is preserved: the view decides nothing can be
  // generated, the normaliser does not silently invent a mix.
  assert.deepEqual(normalizeLlmSettings({ typeCounts: {} }).typeCounts, {
    select: 0,
    radio: 0,
    text: 0,
  })
})

test('normalizeLlmSettings migrates the legacy {types, questionCount} shape', () => {
  // Older builds stored "these types, N questions in total"; the closest
  // equivalent is N spread over exactly those types.
  assert.deepEqual(normalizeLlmSettings({ types: ['radio'], questionCount: 5 }).typeCounts, {
    select: 0,
    radio: 5,
    text: 0,
  })
  assert.deepEqual(normalizeLlmSettings({ types: ['select', 'radio'], questionCount: 5 }).typeCounts, {
    select: 3,
    radio: 2,
    text: 0,
  })
  // Unknown types are dropped; with no stored total the default total is kept.
  assert.deepEqual(normalizeLlmSettings({ types: ['radio', 'essay'] }).typeCounts, {
    select: 0,
    radio: 8,
    text: 0,
  })
  assert.deepEqual(normalizeLlmSettings({ types: [] }).typeCounts, DEFAULT_TYPE_COUNTS)
})

test('clampTypeCount keeps one type inside the supported range', () => {
  assert.equal(clampTypeCount(-3), 0)
  assert.equal(clampTypeCount(0), 0)
  assert.equal(clampTypeCount(8), 8)
  assert.equal(clampTypeCount(2.6), 3)
  assert.equal(clampTypeCount(400), MAX_PER_TYPE)
  assert.equal(clampTypeCount(Number.NaN), 0)
})

test('the total is always the sum of the per-type counts', () => {
  assert.equal(totalRequestedQuestions({ select: 4, radio: 2, text: 2 }), 8)
  assert.equal(totalRequestedQuestions({ select: 0, radio: 0, text: 0 }), 0)
  assert.equal(totalRequestedQuestions({ select: 3 }), 3)
  assert.equal(countFor({ select: 3 }, 'radio'), 0)
  assert.equal(countFor(undefined, 'select'), 0)
})

test('requestedTypes lists only the types asked for, in a stable order', () => {
  assert.deepEqual(requestedTypes({ select: 0, radio: 2, text: 3 }), ['radio', 'text'])
  assert.deepEqual(requestedTypes({ select: 1, radio: 0, text: 0 }), ['select'])
  assert.deepEqual(requestedTypes({}), [])
})

test('isGeneratableMix rejects an empty or over-large request', () => {
  assert.equal(isGeneratableMix({ select: 4, radio: 2, text: 2 }), true)
  assert.equal(isGeneratableMix({ select: 0, radio: 0, text: 0 }), false)
  // The whole-request guard rail is inclusive at the limit: 20 + 20 = 40 is
  // allowed, one more question is not. (A single type is capped at 20 anyway.)
  const atLimit = { select: MAX_PER_TYPE, radio: MAX_PER_TYPE, text: 0 }
  assert.equal(totalRequestedQuestions(atLimit), MAX_TOTAL_QUESTIONS)
  assert.equal(isGeneratableMix(atLimit), true)
  assert.equal(isGeneratableMix({ ...atLimit, text: 1 }), false)
})

test('looksLikeApiKey rejects blanks and whitespace', () => {
  assert.equal(looksLikeApiKey('sk-abcdefgh'), true)
  assert.equal(looksLikeApiKey(''), false)
  assert.equal(looksLikeApiKey('short'), false)
  assert.equal(looksLikeApiKey('has a space in it'), false)
})

/* ------------------------------------------------------------------ */
/* Prompts                                                             */
/* ------------------------------------------------------------------ */

test('buildSystemPrompt pins the output contract to the validator shape', () => {
  const prompt = buildSystemPrompt()
  assert.match(prompt, /JSON array of question groups/)
  // The worked example must be the real example, not a paraphrase that could
  // drift away from what parseQuestionGroups actually accepts.
  assert.ok(prompt.includes(EXAMPLE_QUESTIONS_PRETTY))
  assert.deepEqual(JSON.parse(EXAMPLE_QUESTIONS_PRETTY), exampleQuestionGroups())
  assert.deepEqual(JSON.parse(EXAMPLE_QUESTIONS_JSON), exampleQuestionGroups())
  assert.match(prompt, /{{blank}}/)
  assert.match(prompt, /"value"/)
  assert.match(prompt, /referenceList/)
  assert.match(prompt, /select/)
  assert.match(prompt, /radio/)
  assert.match(prompt, /text/)
  assert.match(prompt, /no markdown fences/)
})

test('buildUserPrompt asks for the exact per-type counts', () => {
  const prompt = buildUserPrompt({
    article: {
      title: 'Ocean Currents',
      paragraphs: [
        { id: 'p1', label: 'A', text: 'Surface currents are driven mainly by wind.' },
        { id: 'p2', label: 'B', text: 'Deep currents are driven by differences in density.' },
      ],
    },
    typeCounts: { select: 4, radio: 2, text: 3 },
  })
  assert.match(prompt, /Produce exactly 9 questions/)
  assert.match(prompt, /- 4 × list \/ heading matching \(`select`\)/)
  assert.match(prompt, /- 2 × multiple choice or TRUE \/ FALSE \/ NOT GIVEN \(`radio`\)/)
  assert.match(prompt, /- 3 × sentence completion \(`text`\)/)
  assert.match(prompt, /Number the questions 1–9 consecutively/)
  assert.match(prompt, /Question mix \(must match exactly\): select=4, radio=2, text=3\./)
  assert.match(prompt, /Total: 9 questions\./)
  assert.match(prompt, /TITLE: Ocean Currents/)
  assert.match(prompt, /A\. Surface currents are driven mainly by wind\./)
  assert.match(prompt, /B\. Deep currents are driven by differences in density\./)
})

test('buildUserPrompt omits a type whose count is zero', () => {
  const prompt = buildUserPrompt({
    article: { title: 'T', paragraphs: [{ id: 'p1', label: 'A', text: 'Body.' }] },
    typeCounts: { select: 0, radio: 2, text: 0 },
  })
  assert.match(prompt, /Produce exactly 2 questions/)
  assert.match(prompt, /- 2 × multiple choice or TRUE \/ FALSE \/ NOT GIVEN/)
  // The zero-count types must not be requested anywhere in the body.
  assert.ok(!/× .*`select`/.test(prompt), prompt)
  assert.ok(!/× .*`text`/.test(prompt), prompt)
  assert.match(prompt, /Question mix \(must match exactly\): radio=2\./)
})

test('buildUserPrompt names a single question without "questions"', () => {
  const prompt = buildUserPrompt({
    article: { title: 'T', paragraphs: [{ id: 'p1', label: 'A', text: 'Body.' }] },
    typeCounts: { select: 0, radio: 0, text: 1 },
  })
  assert.match(prompt, /Produce exactly 1 question,/)
  assert.match(prompt, /Number the questions 1 consecutively/)
})

test('mixContractLine is the machine-readable form of the mix', () => {
  assert.equal(
    mixContractLine({ select: 4, radio: 0, text: 2 }),
    'Question mix (must match exactly): select=4, text=2. Total: 6 questions.',
  )
})

/* ------------------------------------------------------------------ */
/* Mix conformance                                                     */
/* ------------------------------------------------------------------ */

/** A structurally valid set with the given per-type counts. */
function setWithMix(counts) {
  const groups = []
  let number = 1
  for (const [type, count] of Object.entries(counts)) {
    const questions = []
    for (let i = 0; i < count; i += 1) {
      questions.push(
        type === 'text'
          ? {
              number: number++,
              type: 'text',
              prompt: 'Deep currents are driven by {{blank}}.',
              answer: 'density',
              evidence: 'e',
            }
          : {
              number: number++,
              type,
              prompt: 'P',
              options: ['A', 'B'],
              answer: 'A',
              evidence: 'e',
            },
      )
    }
    if (questions.length > 0) groups.push({ instruction: 'x', questions })
  }
  return parseQuestionGroups(groups).groups
}

test('checkTypeCounts passes a set that matches the request exactly', () => {
  const groups = setWithMix({ select: 1, radio: 2 })
  const report = checkTypeCounts(groups, { select: 1, radio: 2, text: 0 })
  assert.equal(report.ok, true)
  assert.deepEqual(report.mismatches, [])
  assert.deepEqual(report.actual, { select: 1, radio: 2, text: 0 })
})

test('checkTypeCounts reports a type that was under-delivered', () => {
  const groups = setWithMix({ select: 1, radio: 1 })
  const report = checkTypeCounts(groups, { select: 1, radio: 2, text: 0 })
  assert.equal(report.ok, false)
  assert.deepEqual(report.mismatches, [
    { type: 'radio', requested: 2, actual: 1, direction: 'too-few' },
  ])
})

test('checkTypeCounts reports a type that was not asked for at all', () => {
  const groups = setWithMix({ select: 1, radio: 1, text: 2 })
  const report = checkTypeCounts(groups, { select: 1, radio: 1, text: 0 })
  assert.equal(report.ok, false)
  assert.deepEqual(report.mismatches, [
    { type: 'text', requested: 0, actual: 2, direction: 'too-many' },
  ])
})

test('checkTypeCounts counts by each question\'s own type, not its group', () => {
  // A model that mislabels the group still gets counted per question.
  const mixed = parseQuestionGroups([
    {
      instruction: 'x',
      questions: [
        { number: 1, type: 'radio', prompt: 'P', options: ['A'], answer: 'A' },
        { number: 2, type: 'text', prompt: 'q {{blank}}.', answer: 'A' },
      ],
    },
  ]).groups
  const report = checkTypeCounts(mixed, { select: 0, radio: 2, text: 0 })
  assert.deepEqual(report.actual, { select: 0, radio: 1, text: 1 })
  assert.equal(report.ok, false)
  assert.deepEqual(
    report.mismatches.map((mismatch) => mismatch.type).sort(),
    ['radio', 'text'],
  )
})

test('mismatchIssues phrases both directions for the retry prompt', () => {
  const issues = mismatchIssues({
    ok: false,
    requested: { select: 0, radio: 2, text: 1 },
    actual: { select: 3, radio: 1, text: 1 },
    mismatches: [
      { type: 'select', requested: 0, actual: 3, direction: 'too-many' },
      { type: 'radio', requested: 2, actual: 1, direction: 'too-few' },
    ],
  })
  assert.equal(issues[0].path, 'byType.select')
  assert.match(issues[0].message, /No select questions were requested, but 3 were produced/)
  assert.equal(issues[1].path, 'byType.radio')
  assert.match(issues[1].message, /2 radio questions were requested, but 1 were produced/)
})

test('buildRetryPrompt quotes the validator errors back', () => {
  const prompt = buildRetryPrompt('BASE', [
    { path: 'groups[0].questions[1].answer', message: '"MAYBE" is not one of the option values (TRUE, FALSE).' },
    { path: '', message: 'No usable questions were found in the payload.' },
  ])
  assert.match(prompt, /^BASE/)
  assert.match(prompt, /REJECTED BY THE VALIDATOR/)
  assert.match(prompt, /groups\[0\]\.questions\[1\]\.answer/)
  assert.match(prompt, /not one of the option values/)
  assert.match(prompt, /\(root\)/)
})

test('describeType names the type in both vocabularies', () => {
  assert.match(describeType('select'), /List \/ heading matching/)
  assert.match(describeType('select'), /referenceList/)
  assert.match(describeType('text'), /NO MORE THAN TWO WORDS/)
})

/* ------------------------------------------------------------------ */
/* Generated-output validation                                         */
/* ------------------------------------------------------------------ */

test('validateGeneratedOutput accepts a fenced, prose-wrapped answer', () => {
  const raw = 'Here you go:\n```json\n' + EXAMPLE_QUESTIONS_JSON + '\n```'
  const result = validateGeneratedOutput(raw)
  assert.equal(result.ok, true)
  assert.equal(result.raw, raw)
  assert.equal(result.summary.questions, 4)
  // The example itself is missing two locating sentences.
  assert.equal(result.warnings.length, 2)
})

test('validateGeneratedOutput explains an unparseable answer', () => {
  const result = validateGeneratedOutput('I am sorry, I cannot do that.')
  assert.equal(result.ok, false)
  assert.match(result.errors[0].message, /not valid JSON/)
  assert.equal(result.raw, 'I am sorry, I cannot do that.')
})

test('validateGeneratedOutput reports an empty answer', () => {
  const result = validateGeneratedOutput('   ')
  assert.equal(result.ok, false)
  assert.match(result.errors[0].message, /empty answer/)
})

test('validateGeneratedOutput keeps the validator path for a broken question', () => {
  const payload = [
    {
      instruction: 'x',
      questions: [{ number: 1, type: 'radio', prompt: 'P', options: ['A', 'B'], answer: 'C' }],
    },
  ]
  const result = validateGeneratedOutput(JSON.stringify(payload))
  assert.equal(result.ok, false)
  assert.equal(result.errors[0].path, 'groups[0].questions[0].answer')
})

test('validateGeneratedOutput rejects a payload with no groups', () => {
  const result = validateGeneratedOutput('{"questions": []}')
  assert.equal(result.ok, false)
  assert.match(result.errors[0].message, /non-empty "questions" array/)
})

/* ------------------------------------------------------------------ */
/* generateQuestions: retry, abort and transport failures               */
/* ------------------------------------------------------------------ */

const GEN_ARTICLE = {
  title: 'Ocean Currents',
  paragraphs: [{ id: 'p1', label: 'A', text: 'Surface currents are driven mainly by wind.' }],
}

/** The mix that `EXAMPLE_QUESTIONS_JSON` actually satisfies: 2 radio + 2 text. */
const EXAMPLE_MIX = { select: 0, radio: 2, text: 2 }

const GEN_SETTINGS = { ...DEFAULT_LLM_SETTINGS, typeCounts: EXAMPLE_MIX }

/** A fake transport that hands out scripted answers and records the requests. */
function scriptedChat(script) {
  const requests = []
  const chat = async (request) => {
    requests.push(request)
    const next = script[Math.min(requests.length - 1, script.length - 1)]
    if (next instanceof Error) throw next
    return { text: next }
  }
  return { chat, requests }
}

test('generateQuestions returns the first valid answer without retrying', async () => {
  const { chat, requests } = scriptedChat([EXAMPLE_QUESTIONS_JSON])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 1)
  assert.equal(result.summary.questions, 4)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://api.deepseek.com/chat/completions')
  assert.equal(requests[0].model, 'deepseek-chat')
  assert.equal(requests[0].apiKey, 'sk-test')
  assert.match(requests[0].prompt, /Produce exactly 4 questions/)
  assert.match(requests[0].prompt, /Question mix \(must match exactly\): radio=2, text=2\./)
})

test('generateQuestions retries once and reports the winning attempt', async () => {
  const broken = JSON.stringify([
    { instruction: 'x', questions: [{ number: 1, type: 'radio', prompt: 'P', options: ['A'], answer: 'B' }] },
  ])
  const { chat, requests } = scriptedChat([broken, EXAMPLE_QUESTIONS_JSON])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 2)
  assert.equal(requests.length, 2)
  // The retry must carry the validator's complaint, not just "try again".
  assert.match(requests[1].prompt, /REJECTED BY THE VALIDATOR/)
  assert.match(requests[1].prompt, /groups\[0\]\.questions\[0\]\.answer/)
})

test('generateQuestions stops after two rejected answers and keeps the raw text', async () => {
  const broken = '{ "groups": [ { "questions": [] } ] }'
  const { chat, requests } = scriptedChat([broken])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, false)
  assert.equal(result.attempts, MAX_GENERATION_ATTEMPTS)
  assert.equal(requests.length, MAX_GENERATION_ATTEMPTS)
  assert.equal(result.raw, broken)
  assert.ok(result.errors.length > 0)
  assert.match(result.failure, /did not pass validation/)
})

test('generateQuestions surfaces a transport failure as a thrown error', async () => {
  const { chat } = scriptedChat([new Error('The endpoint rejected the API key (HTTP 401).')])
  await assert.rejects(
    () =>
      generateQuestions({
        article: GEN_ARTICLE,
        settings: GEN_SETTINGS,
        apiKey: 'bad',
        chat,
      }),
    /HTTP 401/,
  )
})

test('generateQuestions reports cancellation instead of throwing', async () => {
  const abort = new Error('aborted')
  abort.name = 'AbortError'
  const { chat } = scriptedChat([abort])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.cancelled, true)
  assert.equal(result.ok, false)
  assert.equal(result.errors.length, 0)
})

test('generateQuestions refuses to build a request without a Base URL', async () => {
  const { chat, requests } = scriptedChat([EXAMPLE_QUESTIONS_JSON])
  await assert.rejects(
    () =>
      generateQuestions({
        article: GEN_ARTICLE,
        settings: { ...GEN_SETTINGS, baseUrl: '' },
        apiKey: 'sk-test',
        chat,
      }),
    (error) => error instanceof GenerationError && /Base URL is empty/.test(error.message),
  )
  assert.equal(requests.length, 0)
})

/* ------------------------------------------------------------------ */
/* generateQuestions: the requested mix                                */
/* ------------------------------------------------------------------ */

/** A structurally valid answer whose mix ignores the request. */
const wrongMixAnswer = JSON.stringify([
  {
    instruction: 'x',
    questions: [1, 2, 3, 4].map((number) => ({
      number,
      type: 'radio',
      prompt: `Statement ${number}.`,
      options: ['TRUE', 'FALSE'],
      answer: 'TRUE',
      evidence: 'e',
    })),
  },
])

test('generateQuestions rejects a well-formed answer with the wrong mix and retries', async () => {
  const { chat, requests } = scriptedChat([wrongMixAnswer, EXAMPLE_QUESTIONS_JSON])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 2)
  assert.equal(requests.length, 2)
  // The retry must quote the deviation, not just repeat the request.
  assert.match(requests[1].prompt, /REJECTED BY THE VALIDATOR/)
  assert.match(requests[1].prompt, /byType\.radio/)
  assert.match(requests[1].prompt, /2 radio questions were requested, but 4 were produced/)
  // The successful attempt has no deviations left.
  assert.deepEqual(result.mismatches, [])
  assert.deepEqual(result.actual, { select: 0, radio: 2, text: 2 })
})

test('generateQuestions gives up after two wrong mixes and reports the deviation', async () => {
  const { chat, requests } = scriptedChat([wrongMixAnswer])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: GEN_SETTINGS,
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, false)
  assert.equal(requests.length, MAX_GENERATION_ATTEMPTS)
  assert.match(result.failure, /did not follow the requested question mix/)
  assert.match(result.failure, /radio 4\/2/)
  assert.deepEqual(result.requested, { select: 0, radio: 2, text: 2 })
  assert.deepEqual(result.actual, { select: 0, radio: 4, text: 0 })
  assert.deepEqual(
    result.mismatches.map((mismatch) => [mismatch.type, mismatch.actual, mismatch.requested]),
    [
      ['radio', 4, 2],
      ['text', 0, 2],
    ],
  )
  // The deviations are also exposed as validator issues, so a caller that only
  // knows about errors still sees them.
  assert.deepEqual(
    result.errors.map((issue) => issue.path),
    ['byType.radio', 'byType.text'],
  )
})

test('generateQuestions counts a type that was not requested at all', async () => {
  // Asks for 2 text questions only; the answer adds two radio ones as well.
  const withExtra = JSON.stringify([
    {
      instruction: 'x',
      questions: [
        { number: 1, type: 'text', prompt: 'a {{blank}}.', answer: 'w', evidence: 'e' },
        { number: 2, type: 'text', prompt: 'b {{blank}}.', answer: 'w', evidence: 'e' },
        { number: 3, type: 'radio', prompt: 'c', options: ['T', 'F'], answer: 'T', evidence: 'e' },
      ],
    },
  ])
  const { chat } = scriptedChat([withExtra])
  const result = await generateQuestions({
    article: GEN_ARTICLE,
    settings: { ...GEN_SETTINGS, typeCounts: { select: 0, radio: 0, text: 2 } },
    apiKey: 'sk-test',
    chat,
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.mismatches, [
    { type: 'radio', requested: 0, actual: 1, direction: 'too-many' },
  ])
  assert.match(result.errors[0].message, /No radio questions were requested, but 1 were produced/)
})

test('generateQuestions refuses a mix that asks for nothing', async () => {
  const { chat, requests } = scriptedChat([EXAMPLE_QUESTIONS_JSON])
  await assert.rejects(
    () =>
      generateQuestions({
        article: GEN_ARTICLE,
        settings: { ...GEN_SETTINGS, typeCounts: { select: 0, radio: 0, text: 0 } },
        apiKey: 'sk-test',
        chat,
      }),
    (error) => error instanceof GenerationError && /No question types are selected/.test(error.message),
  )
  assert.equal(requests.length, 0)
})

test('validateGeneratedOutput checks the mix only when one is supplied', () => {
  const structural = validateGeneratedOutput(EXAMPLE_QUESTIONS_JSON)
  assert.equal(structural.ok, true)
  assert.deepEqual(structural.mismatches, [])
  assert.deepEqual(structural.actual, { select: 0, radio: 2, text: 2 })

  const asked = validateGeneratedOutput(EXAMPLE_QUESTIONS_JSON, { select: 1, radio: 2, text: 2 })
  assert.equal(asked.ok, false)
  assert.deepEqual(asked.mismatches, [
    { type: 'select', requested: 1, actual: 0, direction: 'too-few' },
  ])

  const matching = validateGeneratedOutput(EXAMPLE_QUESTIONS_JSON, EXAMPLE_MIX)
  assert.equal(matching.ok, true)
})

/* ------------------------------------------------------------------ */
/* Transport error messages                                            */
/* ------------------------------------------------------------------ */

test('describeChatError explains the common HTTP failures', () => {
  assert.match(describeChatError(401, ''), /rejected the API key/)
  assert.match(describeChatError(403, ''), /rejected the API key/)
  assert.match(describeChatError(404, ''), /Base URL/)
  assert.match(describeChatError(429, ''), /Rate limited/)
  assert.match(describeChatError(500, 'boom'), /HTTP 500: boom/)
})

test('describeChatError prefers the endpoint\'s own message', () => {
  const body = JSON.stringify({ error: { message: 'Model not found: gpt-9' } })
  assert.match(describeChatError(400, body), /Model not found: gpt-9/)
  // Non-JSON bodies (an HTML error page) still give the operator a clue.
  assert.match(describeChatError(502, '<html>bad gateway</html>'), /bad gateway/)
})

/* ================================================================== */
/* Marking engine                                                      */
/* ================================================================== */

/** A paper with one question of each type, plus an extra completion item. */
function gradingGroups() {
  return [
    {
      id: 'g1',
      rangeLabel: 'Questions 1–2',
      instruction: 'Complete the sentences. Write NO MORE THAN TWO WORDS.',
      questions: [
        {
          id: 'q1',
          number: 1,
          type: 'text',
          prompt: 'Seawater {{blank}} light within a short distance.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'absorbs',
          evidence: 'Light is absorbed by seawater within tens of metres.',
        },
        {
          id: 'q2',
          number: 2,
          type: 'text',
          prompt: 'The trapped layer is known as the {{blank}}.',
          inputHint: 'NO MORE THAN TWO WORDS',
          answer: 'sound channel',
          evidence: 'The layer became known as the sound channel.',
        },
      ],
    },
    {
      id: 'g2',
      rangeLabel: 'Questions 3–4',
      instruction: 'Choose the correct heading.',
      questions: [
        {
          id: 'q3',
          number: 3,
          type: 'select',
          prompt: 'Paragraph B',
          options: [
            { value: '', label: 'Select…' },
            { value: 'i', label: 'One' },
            { value: 'ii', label: 'Two' },
          ],
          answer: 'ii',
          explanation: 'Paragraph B describes the sound channel.',
        },
        {
          id: 'q4',
          number: 4,
          type: 'radio',
          prompt: 'Sound travels further through water than light does.',
          options: [
            { value: 'TRUE', label: 'TRUE' },
            { value: 'FALSE', label: 'FALSE' },
            { value: 'NOT GIVEN', label: 'NOT GIVEN' },
          ],
          answer: 'TRUE',
          evidence: 'Sound can travel for hundreds of kilometres.',
        },
      ],
    },
  ]
}

test('normalizeAnswerText ignores case, surrounding spaces and inner runs', () => {
  assert.equal(normalizeAnswerText('  Absorbs  '), 'absorbs')
  assert.equal(normalizeAnswerText('sound   channel'), 'sound channel')
  assert.equal(normalizeAnswerText('sound\t\tchannel'), 'sound channel')
  assert.equal(normalizeAnswerText('sound\u00a0channel'), 'sound channel')
  assert.equal(normalizeAnswerText(' Sound\nChannel '), 'sound channel')
  assert.equal(normalizeAnswerText(''), '')
  assert.equal(normalizeAnswerText(undefined), '')
  assert.equal(normalizeAnswerText(null), '')
  // Nothing else is forgiven.
  assert.equal(normalizeAnswerText('absorbtion'), 'absorbtion')
})

test('isBlankAnswer treats whitespace as empty', () => {
  assert.equal(isBlankAnswer(''), true)
  assert.equal(isBlankAnswer('   '), true)
  assert.equal(isBlankAnswer('\t\n'), true)
  assert.equal(isBlankAnswer(undefined), true)
  assert.equal(isBlankAnswer('a'), false)
  assert.equal(isBlankAnswer(' a '), false)
})

test('isAnswerCorrect matches choice answers exactly', () => {
  const [select, radio] = gradingGroups()[1].questions
  assert.equal(isAnswerCorrect(radio, 'TRUE'), true)
  assert.equal(isAnswerCorrect(radio, 'FALSE'), false)
  // Case is not forgiven for an option value: the control emits it verbatim.
  assert.equal(isAnswerCorrect(radio, 'true'), false)
  assert.equal(isAnswerCorrect(radio, ' TRUE'), false)

  assert.equal(isAnswerCorrect(select, 'ii'), true)
  assert.equal(isAnswerCorrect(select, 'i'), false)
  assert.equal(isAnswerCorrect(select, ''), false)
})

test('isAnswerCorrect normalises completion answers', () => {
  const [q1, q2] = gradingGroups()[0].questions
  assert.equal(isAnswerCorrect(q1, 'absorbs'), true)
  assert.equal(isAnswerCorrect(q1, 'ABSORBS'), true)
  assert.equal(isAnswerCorrect(q1, '   Absorbs   '), true)
  assert.equal(isAnswerCorrect(q1, 'absorb'), false)
  assert.equal(isAnswerCorrect(q1, ''), false)
  // Inner whitespace runs are collapsed before comparing.
  assert.equal(isAnswerCorrect(q2, 'sound   channel'), true)
  assert.equal(isAnswerCorrect(q2, ' Sound  Channel '), true)
  assert.equal(isAnswerCorrect(q2, 'soundchannel'), false)
  assert.equal(isAnswerCorrect(q2, 'sound chanels'), false)
})

test('isAnswerCorrect never marks a question with no key correct', () => {
  const noKey = { id: 'q', number: 1, type: 'text', prompt: 'x {{blank}}.', answer: '' }
  assert.equal(isAnswerCorrect(noKey, ''), false)
  assert.equal(isAnswerCorrect(noKey, 'anything'), false)
})

test('gradeQuestion reports correct, incorrect and blank with the trimmed answer', () => {
  const [q1] = gradingGroups()[0].questions
  assert.equal(gradeQuestion(q1, '  ABSORBS ').verdict, 'correct')
  assert.equal(gradeQuestion(q1, '  ABSORBS ').given, 'ABSORBS')
  assert.equal(gradeQuestion(q1, 'absorb').verdict, 'incorrect')
  assert.equal(gradeQuestion(q1, 'absorb').given, 'absorb')
  assert.equal(gradeQuestion(q1, '').verdict, 'blank')
  assert.equal(gradeQuestion(q1, '   ').verdict, 'blank')
  assert.equal(gradeQuestion(q1, '   ').given, '')
  // The key, evidence and explanation travel with the marked question.
  assert.equal(gradeQuestion(q1, 'x').answer, 'absorbs')
  assert.equal(gradeQuestion(q1, 'x').evidence, 'Light is absorbed by seawater within tens of metres.')
})

test('gradeAttempt totals, accuracy and the blank/answered split', () => {
  const answers = { 1: '  ABSORBS  ', 2: 'sound   channel', 3: 'i', 4: 'TRUE' }
  const result = gradeAttempt(gradingGroups(), answers)
  assert.equal(result.total, 4)
  assert.equal(result.correct, 3)
  assert.equal(result.answered, 4)
  assert.equal(result.blank, 0)
  assert.equal(result.accuracy, 75)
  assert.deepEqual(result.byType, {
    select: { correct: 0, total: 1 },
    radio: { correct: 1, total: 1 },
    text: { correct: 2, total: 2 },
  })
})

test('gradeAttempt counts unanswered questions as wrong', () => {
  const result = gradeAttempt(gradingGroups(), { 4: 'TRUE' })
  assert.equal(result.correct, 1)
  assert.equal(result.answered, 1)
  assert.equal(result.blank, 3)
  assert.equal(result.total, 4)
  assert.equal(result.accuracy, 25)
  const blanks = result.sections.flatMap((section) => section.questions)
    .filter((question) => question.verdict === 'blank')
    .map((question) => question.number)
    .sort((a, b) => a - b)
  assert.deepEqual(blanks, [1, 2, 3])
})

test('gradeAttempt groups by question type in canonical order', () => {
  const result = gradeAttempt(gradingGroups(), {})
  assert.deepEqual(
    result.sections.map((section) => section.type),
    ['select', 'radio', 'text'],
  )
  assert.deepEqual(
    result.sections.map((section) => [section.label, section.total]),
    [
      ['List / heading matching', 1],
      ['Multiple choice', 1],
      ['Sentence completion', 2],
    ],
  )
  // Questions keep their original numbers inside each section.
  const text = result.sections.find((section) => section.type === 'text')
  assert.deepEqual(text.questions.map((question) => question.number), [1, 2])
})

test('gradeAttempt omits types the paper does not contain but keeps zero scores', () => {
  const onlyCompletion = [gradingGroups()[0]]
  const result = gradeAttempt(onlyCompletion, { 1: 'absorbs' })
  assert.deepEqual(result.sections.map((section) => section.type), ['text'])
  assert.equal(result.correct, 1)
  assert.equal(result.total, 2)
  // byType still has the full shape, so the report can read it without guards.
  assert.deepEqual(result.byType.select, { correct: 0, total: 0 })
  assert.deepEqual(result.byType.radio, { correct: 0, total: 0 })
})

test('gradeAttempt is safe on an empty paper and on stray answers', () => {
  const empty = gradeAttempt([], {})
  assert.equal(empty.total, 0)
  assert.equal(empty.correct, 0)
  assert.equal(empty.blank, 0)
  assert.equal(empty.accuracy, 0)
  assert.deepEqual(empty.sections, [])

  // Answers for questions that are not in this paper are ignored.
  const stray = gradeAttempt(gradingGroups(), { 9: 'something', 4: 'TRUE' })
  assert.equal(stray.total, 4)
  assert.equal(stray.correct, 1)
})

test('verdictLabel names the three outcomes', () => {
  assert.equal(verdictLabel('correct'), 'Correct')
  assert.equal(verdictLabel('incorrect'), 'Incorrect')
  assert.equal(verdictLabel('blank'), 'Not answered')
})

test('explanationFor prefers the author, then frames the evidence', () => {
  const [q1] = gradingGroups()[0].questions
  const withAuthor = gradeQuestion(gradingGroups()[1].questions[0], 'ii')
  assert.match(explanationFor(withAuthor), /Paragraph B describes the sound channel/)

  const fromEvidence = gradeQuestion(q1, 'absorbs')
  assert.match(explanationFor(fromEvidence), /The passage says/)
  assert.match(explanationFor(fromEvidence), /absorbs/)

  const neither = gradeQuestion(
    { id: 'q', number: 7, type: 'text', prompt: 'x {{blank}}.', answer: 'y' },
    'y',
  )
  assert.match(explanationFor(neither), /No locating sentence/)
})

test('parseQuestionGroups keeps an optional explanation', () => {
  const payload = [
    {
      instruction: 'x',
      questions: [
        { number: 1, type: 'radio', prompt: 'P', options: ['A'], answer: 'A', explanation: 'Because A.' },
        { number: 2, type: 'radio', prompt: 'Q', options: ['A'], answer: 'A' },
      ],
    },
  ]
  const result = parseQuestionGroups(payload)
  assert.equal(result.ok, true)
  assert.equal(result.groups[0].questions[0].explanation, 'Because A.')
  assert.equal(result.groups[0].questions[1].explanation, undefined)
  // A missing explanation is never a warning (unlike a missing locating sentence).
  assert.equal(result.warnings.filter((issue) => /explanation/.test(issue.message)).length, 0)
})
