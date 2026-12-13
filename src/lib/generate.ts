/**
 * AI question generation, kept as pure logic wherever possible.
 *
 * The split is deliberate:
 *
 *  - `buildSystemPrompt` / `buildUserPrompt` decide what is asked for;
 *  - `extractQuestionGroupsJson` (in `lib/library`) cleans up the answer;
 *  - `parseQuestionGroups` (in `lib/library`) validates its structure, with
 *    exactly the same rules the manual importer uses — generated questions are
 *    held to the standard a human's paste is;
 *  - `checkTypeCounts` then compares the answer with the *requested mix*,
 *    because a structurally valid set can still ignore what was asked for;
 *  - `generateQuestions` drives the retry, feeding both kinds of complaint back;
 *  - `createChatCompletion` is the only part that touches the network, and it
 *    is injected into `generateQuestions`, so the whole chain is testable with
 *    no key and no connection.
 */

import type {
  ChatFn,
  ChatRequest,
  ChatResponse,
  GeneratedQuestions,
  LlmSettings,
  QuestionGroup,
  QuestionImportIssue,
  QuestionType,
  TypeCountMismatch,
  TypeCountReport,
  TypeCounts,
  StoredArticle,
} from '../types'
import { EXAMPLE_QUESTIONS_PRETTY } from '../data/exampleQuestions.ts'
import {
  QUESTION_TYPE_LABELS,
  extractQuestionGroupsJson,
  parseQuestionGroups,
} from './library.ts'
import {
  buildChatCompletionsUrl,
  countFor,
  normalizeTypeCounts,
  requestedTypes,
  totalRequestedQuestions,
} from './llmSettings.ts'

/* ------------------------------------------------------------------ */
/* Prompt                                                              */
/* ------------------------------------------------------------------ */

export const DEFAULT_GENERATION_SYSTEM_PROMPT = [
  'You are a senior IELTS Academic Reading item writer.',
  'You write computer-delivered IELTS Reading questions that are answerable from the passage alone.',
  'You always reply with a single JSON document and no commentary.',
].join(' ')

/** One request, plus one automatic retry when validation rejects the answer. */
export const MAX_GENERATION_ATTEMPTS = 2

/** What each question type means, phrased for the model rather than the UI. */
const TYPE_SPEC: Record<QuestionType, string> = {
  select:
    'list / heading matching: give one shared reference list (for example a List of Headings with values "i", "ii", …) in `referenceList`, then one question per paragraph with the full list repeated in `options`, preceded by {"value": "", "label": "Select…"}',
  radio: 'multiple choice or TRUE / FALSE / NOT GIVEN: 3–4 options with distinct values',
  text: 'sentence, note or table completion: put the token {{blank}} where the candidate types, and set `inputHint` to the official limit such as "NO MORE THAN TWO WORDS"',
}

/** Short lowercase names, for the sentences that ask for counts. */
const TYPE_PROMPT_NAME: Record<QuestionType, string> = {
  select: 'list / heading matching',
  radio: 'multiple choice or TRUE / FALSE / NOT GIVEN',
  text: 'sentence completion',
}

export function describeType(type: QuestionType): string {
  return `${type} (${QUESTION_TYPE_LABELS[type]}) — ${TYPE_SPEC[type]}`
}

/**
 * The worked example embedded in the system prompt: the same shape
 * `parseQuestionGroups` validates, so the model is shown rather than told.
 */
const EXAMPLE_CONTRACT = EXAMPLE_QUESTIONS_PRETTY

/**
 * The output contract. A worked example is embedded verbatim so the model is
 * shown the same shape the importer validates, instead of a prose description
 * it has to interpret.
 */
export function buildSystemPrompt(): string {
  const selected = Object.keys(TYPE_SPEC) as QuestionType[]
  return [
    DEFAULT_GENERATION_SYSTEM_PROMPT,
    '',
    'OUTPUT FORMAT — reply with a JSON array of question groups, nothing else:',
    EXAMPLE_CONTRACT,
    '',
    'Field contract:',
    '- Top level: an array of groups. Every group has `rangeLabel`, `instruction`, optional `referenceList` and a non-empty `questions` array.',
    '- `rangeLabel` uses consecutive numbering across the whole set, e.g. "Questions 1–5".',
    `- Allowed question types: ${selected.map(describeType).join('; ')}.`,
    '- Every question needs: `number` (positive integer, unique, consecutive across all groups), `type`, `prompt`, `answer`, `evidence`.',
    '- `select` and `radio` questions also need `options`: an array of {"value","label"} objects. `answer` must repeat one option\'s `value` exactly.',
    '- For `select`, put the shared list in the group\'s `referenceList` as {"title","items":[{"value","label"}]}, repeat every item in each question\'s `options`, and start that array with {"value": "", "label": "Select…"}.',
    '- `text` questions must contain the literal token {{blank}} in `prompt`; set `inputHint` and give a one- or two-word `answer` copied from the passage.',
    '- `evidence` is the sentence from the passage that justifies the answer, copied verbatim.',
    '- `explanation` is optional: one or two sentences saying why that is the answer (or why the statement is FALSE / NOT GIVEN). Keep the reasoning out of `prompt`.',
    '',
    'Quality rules:',
    '- Exactly one option is correct, and the answer must not be inferable without the passage.',
    '- Never leave a group with no questions, never repeat a question number, and never invent facts that are not in the passage.',
    '- Use British spelling. Keep each `prompt` under 30 words and each `instruction` under 40 words.',
    '- Output valid JSON: double quotes, no trailing commas, no markdown fences, no text before or after the array.',
  ].join('\n')
}

/** "4 × list / heading matching (`select`)" — one bullet of the requested mix. */
function mixClause(type: QuestionType, count: number): string {
  return `- ${count} × ${TYPE_PROMPT_NAME[type]} (\`${type}\`)`
}

/**
 * One line the model cannot misread, and that the offline stub can parse.
 *
 * The bullets above explain *what* each type is; this line states the exact
 * contract in a fixed shape (`select=4, radio=2, text=2`). Keeping it machine
 * readable is what lets `lib/mockChat` produce a conforming answer from the
 * prompt alone, so the end-to-end test exercises the real conformance path
 * rather than a hand-written fixture.
 */
export function mixContractLine(counts: TypeCounts): string {
  const parts = requestedTypes(counts).map((type) => `${type}=${countFor(counts, type)}`)
  return `Question mix (must match exactly): ${parts.join(', ')}. Total: ${totalRequestedQuestions(counts)} questions.`
}

/**
 * The passage plus an unambiguous request.
 *
 * The per-type counts are spelled out here rather than left to the system
 * prompt: "use these types" was exactly the wording that let a model decide its
 * own distribution. Types with a zero count are not mentioned at all, so there
 * is nothing to tempt the model into adding one.
 */
export function buildUserPrompt(input: {
  article: Pick<StoredArticle, 'title' | 'paragraphs'>
  typeCounts: TypeCounts
}): string {
  const counts = normalizeTypeCounts(input.typeCounts)
  const types = requestedTypes(counts)
  const total = totalRequestedQuestions(counts)
  const passage = input.article.paragraphs
    .map((paragraph) => `${paragraph.label}. ${paragraph.text}`)
    .join('\n\n')

  return [
    'Write the questions for the IELTS Academic Reading passage below.',
    '',
    `Produce exactly ${total} question${total === 1 ? '' : 's'}, in this exact breakdown by type:`,
    ...types.map((type) => mixClause(type, countFor(counts, type))),
    'Do not produce a type that is not listed, and do not exceed or fall short of any number above: the counts are checked against this breakdown.',
    'Group the questions by type — one group per type, and no group for a type that is not listed.',
    `Number the questions ${total === 1 ? '1' : `1–${total}`} consecutively in reading order across all groups.`,
    '',
    mixContractLine(counts),
    '',
    `TITLE: ${input.article.title}`,
    '',
    'PASSAGE:',
    passage,
    '',
    'Reply with the JSON array of groups only.',
  ].join('\n')
}

/**
 * Why a structurally valid answer was rejected for its mix, phrased as
 * validator issues so the retry prompt can quote them verbatim.
 */
export function mismatchIssues(report: TypeCountReport): QuestionImportIssue[] {
  return report.mismatches.map((mismatch) => ({
    path: `byType.${mismatch.type}`,
    message:
      mismatch.requested === 0
        ? `No ${mismatch.type} questions were requested, but ${mismatch.actual} were produced.`
        : mismatch.actual === 0
          ? `${mismatch.requested} ${mismatch.type} questions were requested, but none were produced.`
          : `${mismatch.requested} ${mismatch.type} questions were requested, but ${mismatch.actual} were produced.`,
  }))
}

/**
 * Appended to the user prompt for the single automatic retry, when the first
 * answer failed validation. The concrete errors are quoted back so the model
 * can repair the exact fields instead of rewriting everything.
 */
export function buildRetryPrompt(basePrompt: string, errors: QuestionImportIssue[]): string {
  const listed = errors
    .slice(0, 8)
    .map((issue) => `- ${issue.path || '(root)'}: ${issue.message}`)
    .join('\n')
  return [
    basePrompt,
    '',
    'YOUR PREVIOUS ANSWER WAS REJECTED BY THE VALIDATOR. Fix every problem and resend the complete JSON array only.',
    listed,
  ].join('\n')
}

/**
 * Compare a *structurally valid* question set against the requested mix.
 *
 * `parseQuestionGroups` only checks that each question is well formed; it says
 * nothing about whether the set is the one that was asked for. A model that
 * happily returns nine TRUE/FALSE items for a "4 headings, 2 multiple choice,
 * 2 completion" request passes the structural check, which is precisely the
 * bug this function closes.
 *
 * Types are counted from each question's own `type`, so a model that mislabels
 * a group still gets counted correctly.
 */
export function checkTypeCounts(
  groups: QuestionGroup[],
  requestedCounts: TypeCounts,
): TypeCountReport {
  const requested = normalizeTypeCounts(requestedCounts)
  const actual = normalizeTypeCounts({})
  for (const group of groups) {
    for (const question of group.questions) {
      actual[question.type] = (actual[question.type] ?? 0) + 1
    }
  }

  const mismatches: TypeCountMismatch[] = []
  for (const type of Object.keys(actual) as QuestionType[]) {
    const want = requested[type] ?? 0
    const got = actual[type] ?? 0
    if (want === got) continue
    mismatches.push({ type, requested: want, actual: got, direction: got < want ? 'too-few' : 'too-many' })
  }

  return { ok: mismatches.length === 0, requested, actual, mismatches }
}

/* ------------------------------------------------------------------ */
/* Generate + validate                                                 */
/* ------------------------------------------------------------------ */

/** Thrown by `generateQuestions` when the request never produced an answer. */
export class GenerationError extends Error {
  /** True when the run was stopped with AbortController rather than failing. */
  readonly cancelled: boolean

  constructor(message: string, cancelled = false) {
    super(message)
    this.name = 'GenerationError'
    this.cancelled = cancelled
  }
}

function isAbort(error: unknown): boolean {
  return Boolean(error) && typeof error === 'object' && (error as { name?: string }).name === 'AbortError'
}

/**
 * Ask the model for a question set, validate its structure with the shared
 * importer, check it against the requested mix, and retry once with whichever
 * complaints came up fed back into the prompt.
 *
 * Returns a result rather than throwing for validation problems, so the view can
 * show the raw answer, the precise JSON paths that were rejected, and the
 * per-type deviations. It throws (or reports `cancelled`) only when there is no
 * answer to show at all.
 */
export async function generateQuestions(input: {
  article: Pick<StoredArticle, 'title' | 'paragraphs'>
  settings: LlmSettings
  apiKey: string
  chat: ChatFn
  signal?: AbortSignal
}): Promise<GeneratedQuestions> {
  const requested = normalizeTypeCounts(input.settings.typeCounts)
  if (totalRequestedQuestions(requested) === 0) {
    // The view blocks this, but the function is the real contract: never spend
    // a request on a mix that asks for nothing.
    throw new GenerationError('No question types are selected: set at least one type above 0.')
  }

  const system = buildSystemPrompt()
  const basePrompt = buildUserPrompt({ article: input.article, typeCounts: requested })
  const url = buildChatCompletionsUrl(input.settings.baseUrl)
  if (!url) throw new GenerationError('The Base URL is empty.')

  let raw = ''
  let result = emptyResult(requested)
  const maxAttempts = MAX_GENERATION_ATTEMPTS

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const request: ChatRequest = {
      url,
      apiKey: input.apiKey,
      model: input.settings.model,
      system,
      prompt: attempt === 1 ? basePrompt : buildRetryPrompt(basePrompt, result.errors),
      signal: input.signal,
    }

    let response: ChatResponse
    try {
      response = await input.chat(request)
    } catch (error) {
      if (isAbort(error)) {
        return { ...result, raw, attempts: attempt, cancelled: true, failure: 'Generation cancelled.' }
      }
      throw error
    }

    raw = response.text ?? ''
    result = validate(raw, requested)
    result.attempts = attempt

    if (result.ok) return { ...result, raw, attempts: attempt }
  }

  return {
    ...result,
    raw,
    attempts: maxAttempts,
    failure: mixFailureMessage(result),
  }
}

/** Why the last attempt was rejected, in one sentence the view can show. */
function mixFailureMessage(result: GeneratedQuestions): string {
  if (result.mismatches.length > 0) {
    const detail = result.mismatches
      .map((mismatch) => `${mismatch.type} ${mismatch.actual}/${mismatch.requested}`)
      .join(', ')
    return (
      'The model did not follow the requested question mix, even after the automatic retry ' +
      `(produced/asked: ${detail}).`
    )
  }
  return result.errors.length > 0
    ? 'The model returned JSON that did not pass validation, even after the automatic retry.'
    : 'The model did not return a usable JSON question set, even after the automatic retry.'
}

function emptyResult(requested: TypeCounts = normalizeTypeCounts({})): GeneratedQuestions {
  return {
    ok: false,
    groups: [],
    raw: '',
    errors: [],
    warnings: [],
    summary: { groups: 0, questions: 0, byType: { select: 0, radio: 0, text: 0 } },
    attempts: 0,
    requested,
    actual: normalizeTypeCounts({}),
    mismatches: [],
  }
}

/**
 * Clean the answer up, run the shared structural validator, then — when a mix
 * is supplied — check the counts against it.
 *
 * The two checks are kept in this order on purpose: a mix complaint is only
 * meaningful once every question is well formed, and it must never mask a real
 * structural error in the message the candidate sees.
 */
export function validateGeneratedOutput(raw: string, requested?: TypeCounts): GeneratedQuestions {
  return { ...validate(raw, requested), raw, attempts: 1 }
}

function validate(raw: string, requested?: TypeCounts): GeneratedQuestions {
  const mix = requested ? normalizeTypeCounts(requested) : undefined
  const json = extractQuestionGroupsJson(raw)
  if (!json) {
    return {
      ...emptyResult(mix),
      errors: [{ path: '', message: 'The model returned an empty answer.' }],
    }
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(json)
  } catch (error) {
    return {
      ...emptyResult(mix),
      errors: [
        {
          path: '',
          message: `The model's answer is not valid JSON: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      ],
    }
  }

  const parsed = parseQuestionGroups(decoded)
  if (!parsed.ok) {
    return {
      ok: false,
      groups: parsed.groups,
      raw,
      errors: parsed.errors,
      warnings: parsed.warnings,
      summary: parsed.summary,
      attempts: 1,
      requested: mix ?? normalizeTypeCounts({}),
      actual: actualCounts(parsed.groups),
      mismatches: [],
    }
  }

  // Without a requested mix this is a structure-only check (the manual
  // importer's contract); with one, the counts must match too.
  const report = checkTypeCounts(parsed.groups, mix ?? normalizeTypeCounts({}))
  const conforming = mix ? report.ok : true
  return {
    ok: conforming,
    groups: parsed.groups,
    raw,
    // Mix deviations are errors for the retry loop, but the view tells them
    // apart from structural problems via `mismatches`.
    errors: conforming ? [] : mismatchIssues(report),
    warnings: parsed.warnings,
    summary: parsed.summary,
    attempts: 1,
    requested: report.requested,
    actual: report.actual,
    mismatches: conforming ? [] : report.mismatches,
  }
}

/** How many questions of each type a set actually contains. */
function actualCounts(groups: QuestionGroup[]): TypeCounts {
  const counts = normalizeTypeCounts({})
  for (const group of groups) {
    for (const question of group.questions) counts[question.type] += 1
  }
  return counts
}

/* ------------------------------------------------------------------ */
/* The one part that talks to the network                              */
/* ------------------------------------------------------------------ */

/** Flatten an OpenAI-compatible error body into one readable line. */
export function describeChatError(status: number, body: string): string {
  const trimmed = (body ?? '').trim()
  let detail = trimmed.slice(0, 300)
  try {
    const decoded = JSON.parse(trimmed) as { error?: { message?: unknown }; message?: unknown }
    const message = decoded.error?.message ?? decoded.message
    if (typeof message === 'string' && message.trim()) detail = message.trim()
  } catch {
    // Not JSON: the raw body (usually an HTML error page) is the best clue.
  }

  if (status === 401 || status === 403) {
    return (
      `The endpoint rejected the API key (HTTP ${status}). Check the key and that it belongs to this Base URL.` +
      (detail ? ` Provider said: ${detail}` : '')
    )
  }
  if (status === 404) {
    return (
      'No chat-completions route at that address (HTTP 404). Check the Base URL - for OpenAI it ends in /v1.' +
      (detail ? ` Provider said: ${detail}` : '')
    )
  }
  if (status === 429) {
    return `Rate limited or out of quota (HTTP 429). ${detail}`
  }
  return `The endpoint replied HTTP ${status}${detail ? `: ${detail}` : '.'}`
}

/**
 * Turn a chat-completions response body into the model's text.
 *
 * Shared by the browser transport below and the desktop main-process proxy
 * (`src/lib/desktop.ts`), so both report exactly the same failures for a reply
 * that is not JSON or carries no message content.
 */
export function readChatCompletion(text: string): ChatResponse {
  let decoded: unknown
  try {
    decoded = JSON.parse(text)
  } catch {
    throw new GenerationError(
      `The endpoint replied with something that is not JSON: ${text.slice(0, 200)}`,
    )
  }

  const choice = (decoded as { choices?: unknown }).choices
  const first = Array.isArray(choice) ? (choice[0] as Record<string, unknown> | undefined) : undefined
  const message = first?.message as Record<string, unknown> | undefined
  const content = message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new GenerationError(
      `The endpoint returned no message content. Raw reply: ${text.slice(0, 200)}`,
    )
  }

  const usage = (decoded as { usage?: Record<string, unknown> }).usage
  return {
    text: content,
    usage: usage
      ? {
          promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined,
          completionTokens:
            typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined,
        }
      : undefined,
  }
}

/**
 * Real chat-completions call. Only `fetch` and `AbortController` are used, so
 * the project keeps its zero-runtime-dependency promise.
 */
export const createChatCompletion: ChatFn = async (request: ChatRequest): Promise<ChatResponse> => {
  let response: Response
  try {
    response = await fetch(request.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${request.apiKey}`,
      },
      body: JSON.stringify({
        model: request.model,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.prompt },
        ],
        // Deterministic-ish output: question writing needs no creative sampling.
        temperature: 0.4,
        stream: false,
      }),
      signal: request.signal,
    })
  } catch (error) {
    if (isAbort(error)) throw error
    const reason = error instanceof Error ? error.message : String(error)
    throw new GenerationError(
      `Could not reach ${request.url}. Check the Base URL, your connection, and whether the endpoint allows browser (CORS) requests. (${reason})`,
    )
  }

  const text = await response.text()
  if (!response.ok) {
    throw new GenerationError(describeChatError(response.status, text))
  }

  return readChatCompletion(text)
}
