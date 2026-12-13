/**
 * The non-secret half of the generation configuration.
 *
 * Deliberately separate from `AppSettings`: this is not a test preference, and
 * more importantly it must never grow a key field. Only the endpoint, the model
 * name and the requested question mix are stored; the API key stays in
 * `GenerateView`'s component state and dies with the tab.
 *
 * The mix is stored as **one count per question type** rather than a set of
 * selected types plus a total. That single source of truth is what stops the
 * prompt, the UI total and the conformance check from disagreeing: the total is
 * always the sum, and a type with count 0 is simply not asked for.
 */

import type { LlmSettings, QuestionType, TypeCounts } from '../types'
// The extension is required: the unit tests load this module through Node's
// native type stripping, which (unlike Vite) does not resolve extensionless
// specifiers.
import { QUESTION_TYPES } from './library.ts'

export const LLM_SETTINGS_KEY = 'ielts-reading:llm'

/**
 * The default mix: eight questions across all three types, which is a
 * believable single-passage set and keeps the old "8 questions" default.
 */
export const DEFAULT_TYPE_COUNTS: TypeCounts = {
  select: 4,
  radio: 2,
  text: 2,
}

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-chat',
  typeCounts: { ...DEFAULT_TYPE_COUNTS },
}

/** A single type may not be asked for more than this. */
export const MAX_PER_TYPE = 20

/**
 * Guard rail for the whole request. Above this the prompt asks for more
 * questions than one passage can support, so the view blocks it instead of
 * spending a request on it.
 */
export const MAX_TOTAL_QUESTIONS = 40

/** Clamp one type's count into the supported range (0 means "not asked for"). */
export function clampTypeCount(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(MAX_PER_TYPE, Math.max(0, Math.round(value)))
}

/** One type's count from a (possibly partial) mix. Never throws. */
export function countFor(counts: Partial<TypeCounts> | undefined, type: QuestionType): number {
  const value = counts?.[type]
  return typeof value === 'number' && Number.isFinite(value) ? clampTypeCount(value) : 0
}

/** Total questions the mix asks for. */
export function totalRequestedQuestions(counts: Partial<TypeCounts> | undefined): number {
  return QUESTION_TYPES.reduce((sum, type) => sum + countFor(counts, type), 0)
}

/** The types with a non-zero count, in the canonical question-type order. */
export function requestedTypes(counts: Partial<TypeCounts> | undefined): QuestionType[] {
  return QUESTION_TYPES.filter((type) => countFor(counts, type) > 0)
}

/** Is this mix usable as a request? At least one type must be asked for. */
export function isGeneratableMix(counts: Partial<TypeCounts> | undefined): boolean {
  const total = totalRequestedQuestions(counts)
  return total > 0 && total <= MAX_TOTAL_QUESTIONS
}

/** Fill in every type so callers can index the map without guards. */
export function normalizeTypeCounts(value: unknown): TypeCounts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_TYPE_COUNTS }
  }
  const raw = value as Record<string, unknown>
  const counts = {} as TypeCounts
  for (const type of QUESTION_TYPES) {
    counts[type] = clampTypeCount(typeof raw[type] === 'number' ? (raw[type] as number) : 0)
  }
  return counts
}

/**
 * Spread a legacy `{ types, questionCount }` pair over the type map.
 *
 * Builds before per-type counts stored "these types, N questions in total", so
 * the closest equivalent is to divide N as evenly as possible over exactly
 * those types. It is only used when reading old storage; new writes always
 * carry `typeCounts`.
 */
function countsFromLegacyShape(types: unknown, questionCount: unknown): TypeCounts | null {
  if (!Array.isArray(types)) return null
  const selected = QUESTION_TYPES.filter((type) => types.includes(type))
  if (selected.length === 0) return null

  const total =
    typeof questionCount === 'number' && Number.isFinite(questionCount)
      ? clampTypeCount(questionCount)
      : totalRequestedQuestions(DEFAULT_TYPE_COUNTS)
  if (total === 0) return null

  const counts = {} as TypeCounts
  for (const type of QUESTION_TYPES) counts[type] = 0
  const base = Math.floor(total / selected.length)
  let remainder = total - base * selected.length
  for (const type of selected) {
    counts[type] = clampTypeCount(base + (remainder > 0 ? 1 : 0))
    if (remainder > 0) remainder -= 1
  }
  return counts
}

/**
 * localStorage can be edited by hand or written by an older build, so read the
 * value back defensively. A blank endpoint or model is replaced by the default
 * rather than being allowed to produce a request to nowhere; a mix that cannot
 * be read at all falls back to the shipped default, but an explicitly empty mix
 * (`{select:0, radio:0, text:0}`) is preserved — the view, not the normaliser,
 * decides that nothing can be generated.
 */
export function normalizeLlmSettings(value: unknown): LlmSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_LLM_SETTINGS }
  const raw = value as Record<string, unknown>
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : ''
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  const typeCounts =
    raw.typeCounts !== undefined
      ? normalizeTypeCounts(raw.typeCounts)
      : (countsFromLegacyShape(raw.types, raw.questionCount) ?? { ...DEFAULT_TYPE_COUNTS })
  return {
    baseUrl: baseUrl || DEFAULT_LLM_SETTINGS.baseUrl,
    model: model || DEFAULT_LLM_SETTINGS.model,
    typeCounts,
  }
}

/**
 * Turn the endpoint the candidate typed into a chat-completions URL.
 *
 * Every realistic way of writing the endpoint is accepted, because getting a
 * 404 from a missing `/v1/chat/completions` is a miserable first experience:
 *
 *   https://api.deepseek.com                  -> …/chat/completions
 *   https://api.deepseek.com/                 -> …/chat/completions
 *   https://api.deepseek.com/v1               -> …/v1/chat/completions
 *   https://api.openai.com/v1/chat/completions-> unchanged
 *   https://host/v1/chat/completions?x=1      -> query string kept
 */
export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = (baseUrl ?? '').trim()
  if (!trimmed) return ''
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed

  const [withoutHash] = trimmed.split('#')
  const queryIndex = withoutHash.indexOf('?')
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  const query = queryIndex >= 0 ? withoutHash.slice(queryIndex) : ''
  // The OpenAI-compatible route is `<root>/chat/completions`. DeepSeek serves
  // it straight off the domain, and a `/v1` that the candidate did type is kept
  // as written, so no version segment is invented here.
  return `${path.replace(/\/+$/, '')}/chat/completions${query}`
}

/** Is this a key-shaped string? Used only for friendly pre-flight messages. */
export function looksLikeApiKey(value: string): boolean {
  const trimmed = (value ?? '').trim()
  return trimmed.length >= 8 && !/\s/.test(trimmed)
}
