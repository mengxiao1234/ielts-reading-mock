/**
 * Stub "endpoint" for the automated end-to-end test.
 *
 * The UI test has no API key and no network, but it still has to walk the whole
 * real chain: configure -> generate -> structural validation -> mix check ->
 * preview -> save -> Begin Test unlocks. Rather than monkey-patching
 * `window.fetch` (which would bypass the request building and the error
 * handling), the app itself resolves this module when the test asks for it,
 * through either opt-in:
 *
 *   - `?llmMock=<scenario>` in the page URL, or
 *   - `window.__IELTS_LLM_MOCK__ = '<scenario>'` set at runtime (a reload would
 *     restart the injected test harness, so the test switches scenarios in place).
 *
 * The `success` scenario *reads the requested mix out of the prompt* and builds
 * an answer that matches it, so the end-to-end run exercises the real
 * conformance check instead of comparing against a hand-written fixture that
 * could drift. The `fix-mix` and `wrong-mix` scenarios deliberately ignore the
 * mix, to cover the retry and the "did not follow my mix" report.
 *
 * Nothing imports it in normal use: `GenerateView` reaches it through a dynamic
 * `import()`, so it ships as a separate lazy chunk and a real visit never loads
 * it at all.
 */

import type { ChatRequest, ChatResponse, QuestionType } from '../types'

export type MockScenario =
  | 'success'
  | 'retry'
  | 'fix-mix'
  | 'wrong-mix'
  | 'invalid'
  | 'http-error'
  | 'network-error'

/** The order groups appear in, matching the prompt's breakdown. */
const TYPE_ORDER: QuestionType[] = ['select', 'radio', 'text']

const HEADINGS = [
  { value: 'i', label: 'The rising cost of ocean freight' },
  { value: 'ii', label: 'A layer of water that carries sound' },
  { value: 'iii', label: 'Practical steps towards a quieter ocean' },
]

/** One question of the given type, numbered by the caller. */
function question(type: QuestionType, number: number): Record<string, unknown> {
  if (type === 'select') {
    return {
      number,
      type,
      prompt: `Paragraph ${String.fromCharCode(65 + ((number - 1) % 8))}`,
      options: [{ value: '', label: 'Select…' }, ...HEADINGS],
      answer: 'ii',
      evidence: 'The layer became known as the sound channel.',
    }
  }
  if (type === 'radio') {
    return {
      number,
      type,
      prompt: 'Surface currents are powered mainly by wind.',
      options: [
        { value: 'TRUE', label: 'TRUE' },
        { value: 'FALSE', label: 'FALSE' },
        { value: 'NOT GIVEN', label: 'NOT GIVEN' },
      ],
      answer: 'TRUE',
      evidence: 'Surface currents are driven mainly by wind.',
    }
  }
  return {
    number,
    type,
    prompt: 'Surface currents are driven mainly by {{blank}}.',
    inputHint: 'NO MORE THAN TWO WORDS',
    answer: 'wind',
    evidence: 'Surface currents are driven mainly by wind.',
  }
}

const GROUP_INSTRUCTION: Record<QuestionType, string> = {
  select:
    'Choose the correct heading for each paragraph from the list of headings below.',
  radio:
    'Do the following statements agree with the information given in the passage? Write TRUE, FALSE or NOT GIVEN.',
  text:
    'Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage for each answer.',
}

/**
 * The mix the candidate asked for, read back out of the prompt's contract line:
 *
 *   Question mix (must match exactly): select=4, radio=2, text=2. Total: 8 questions.
 */
export function parseRequestedMix(prompt: string): Record<QuestionType, number> {
  const counts: Record<QuestionType, number> = { select: 0, radio: 0, text: 0 }
  const line = /Question mix \(must match exactly\):([^\n]+)/.exec(prompt)?.[1] ?? ''
  // `select=4, radio=2, text=2. Total: 8 questions.` — match the pairs rather
  // than splitting, so the trailing "Total: …" cannot pollute the last value.
  for (const pair of line.matchAll(/(select|radio|text)=(\d+)/g)) {
    counts[pair[1] as QuestionType] = Number(pair[2])
  }
  return counts
}

/** A set that matches the request exactly: one group per type, numbered 1..n. */
function conformingSet(counts: Record<QuestionType, number>): string {
  let number = 1
  const groups = []
  for (const type of TYPE_ORDER) {
    const count = counts[type] ?? 0
    if (count <= 0) continue
    const questions = []
    for (let index = 0; index < count; index += 1) {
      questions.push(question(type, number))
      number += 1
    }
    groups.push({
      rangeLabel: questions.length === 1 ? `Question ${number - 1}` : `Questions ${number - count}–${number - 1}`,
      instruction: GROUP_INSTRUCTION[type],
      ...(type === 'select' ? { referenceList: { title: 'List of Headings', items: HEADINGS } } : {}),
      questions,
    })
  }
  return JSON.stringify(groups, null, 2)
}

/**
 * A set that is structurally perfect but ignores the breakdown: the questions
 * cycle through the types instead of following the requested counts. This is
 * the most common real failure (the model "spreads" the types), and it is wrong
 * for any mix that is not exactly an even cycle.
 */
function spreadEvenly(total: number): string {
  const questions = []
  for (let index = 0; index < Math.max(1, total); index += 1) {
    questions.push(question(TYPE_ORDER[index % TYPE_ORDER.length], index + 1))
  }
  return JSON.stringify(
    [
      {
        rangeLabel: `Questions 1–${questions.length}`,
        instruction: 'Answer the questions below.',
        referenceList: { title: 'List of Headings', items: HEADINGS },
        questions,
      },
    ],
    null,
    2,
  )
}

/**
 * JSON that parses but must be rejected: its answer is not one of its own
 * options, which is exactly the mistake a weaker model makes most often.
 */
function invalidSet(): string {
  return JSON.stringify(
    [
      {
        rangeLabel: 'Question 1',
        instruction: 'Choose the correct heading for each paragraph.',
        questions: [
          {
            number: 1,
            type: 'radio',
            prompt: 'Surface currents are powered mainly by wind.',
            options: ['TRUE', 'FALSE', 'NOT GIVEN'],
            answer: 'MAYBE',
          },
        ],
      },
    ],
    null,
    2,
  )
}

/** First attempt fails the *structural* check (question number 0). */
function brokenNumbering(): string {
  return JSON.stringify([
    {
      rangeLabel: 'Questions 0\u20130',
      instruction: 'Complete the sentences below.',
      questions: [
        {
          number: 0,
          type: 'text',
          prompt: 'Deep currents are driven by differences in {{blank}}.',
          answer: 'density',
        },
      ],
    },
  ])
}

/** The one-line "here you go" wrapper a chat model loves to add. */
function fenced(payload: string): string {
  return ['Here are the questions you asked for:', '```json', payload, '```'].join('\n')
}

const SCENARIOS: Record<string, (attempt: number, prompt: string) => string> = {
  success: (_attempt, prompt) => fenced(conformingSet(parseRequestedMix(prompt))),
  // Structurally broken first, then conforming: the structural retry path.
  retry: (attempt, prompt) =>
    attempt === 1 ? brokenNumbering() : fenced(conformingSet(parseRequestedMix(prompt))),
  // Valid JSON, wrong mix first, conforming on the retry: the mix retry path.
  'fix-mix': (attempt, prompt) => {
    const counts = parseRequestedMix(prompt)
    const total = TYPE_ORDER.reduce((sum, type) => sum + (counts[type] ?? 0), 0)
    return attempt === 1 ? spreadEvenly(total) : fenced(conformingSet(counts))
  },
  // Valid JSON, wrong mix, every time: the "did not follow my mix" report.
  'wrong-mix': (_attempt, prompt) => {
    const counts = parseRequestedMix(prompt)
    const total = TYPE_ORDER.reduce((sum, type) => sum + (counts[type] ?? 0), 0)
    return spreadEvenly(total)
  },
  // Both attempts reject, so the view has to show the validator's complaints
  // together with the raw answer the model produced.
  invalid: () => invalidSet(),
}

/**
 * Answer one request. Deliberately asynchronous (and abort-aware) so the view's
 * loading state and Cancel button take the same path they would in production.
 */
export async function mockChat(
  request: ChatRequest,
  scenarioName: string,
  options: { delayMs?: number } = {},
): Promise<ChatResponse> {
  if (!request.apiKey.trim()) {
    throw new Error('mockChat: the view sent an empty API key')
  }

  // Attempts are counted per scenario so the `retry` script can fail once and
  // then succeed, however many requests the view sends in between.
  const counters = ((globalThis as Record<string, unknown>).__llmMockAttempts ??= {}) as Record<
    string,
    number
  >
  const attempt = (counters[scenarioName] ?? 0) + 1
  counters[scenarioName] = attempt

  const delayMs = options.delayMs ?? 320
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delayMs)
    request.signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
    })
  })

  if (scenarioName === 'http-error') {
    throw new Error(
      'The endpoint rejected the API key (HTTP 401). Check the key and that it belongs to this Base URL.',
    )
  }
  if (scenarioName === 'network-error') {
    throw new Error(
      `Could not reach ${request.url}. Check the Base URL, your connection, and whether the endpoint allows browser (CORS) requests. (Failed to fetch)`,
    )
  }

  const builder = SCENARIOS[scenarioName] ?? SCENARIOS.success
  return { text: builder(attempt, request.prompt), usage: { promptTokens: 1, completionTokens: 1 } }
}
