/**
 * Article library: parsing imported text, converting a stored article into the
 * `Exam` the computer-delivered interface consumes, and guarding everything
 * that comes back out of localStorage.
 *
 * Everything here is a pure function so it can be unit tested without a DOM.
 */

import type {
  AppSettings,
  Exam,
  HistoryRecord,
  Paragraph,
  Question,
  QuestionGroup,
  QuestionImportIssue,
  QuestionImportSummary,
  QuestionOption,
  QuestionScope,
  QuestionScopeLike,
  QuestionType,
  StoredArticle,
} from '../types'

// The validation result types are part of the domain shape (the generator
// reports them too), so they live in `types.ts` and are re-exported here for
// the modules that have always imported them from this file.
export type { QuestionImportIssue, QuestionImportSummary } from '../types'

/* ------------------------------------------------------------------ */
/* Storage keys                                                        */
/* ------------------------------------------------------------------ */

export const LIBRARY_KEY = 'ielts-reading:library'
export const HISTORY_KEY = 'ielts-reading:history'
export const SETTINGS_KEY = 'ielts-reading:settings'
export const ACTIVE_ARTICLE_KEY = 'ielts-reading:active-article'

/**
 * Per-article state keys, prefixed with the article id exactly as the exam view
 * has always written them, so existing progress keeps working.
 */
export const ARTICLE_KEY_SUFFIXES = [
  'answers',
  'marked',
  'annotations',
  'labelStyle',
  'fontScale',
  'splitRatio',
] as const

export function articleStorageKeys(articleId: string): string[] {
  return ARTICLE_KEY_SUFFIXES.map((suffix) => `${articleId}:${suffix}`)
}

/**
 * Per-article state keyed by *question number* rather than by passage. These
 * stop meaning anything once the question set is replaced, so importing new
 * questions clears them (annotations and UI preferences are left alone).
 */
export const QUESTION_STATE_SUFFIXES = ['answers', 'marked'] as const

export function questionStateKeys(articleId: string): string[] {
  return QUESTION_STATE_SUFFIXES.map((suffix) => `${articleId}:${suffix}`)
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultDurationMin: 20,
  defaultLabelStyle: 'letter',
  defaultFontScale: 1,
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/* ------------------------------------------------------------------ */
/* Import parsing                                                      */
/* ------------------------------------------------------------------ */

/** 0 -> A, 25 -> Z, 26 -> AA — the IELTS paragraph labelling scheme. */
export function paragraphLabel(index: number): string {
  let remaining = index
  let label = ''
  do {
    label = String.fromCharCode(65 + (remaining % 26)) + label
    remaining = Math.floor(remaining / 26) - 1
  } while (remaining >= 0)
  return label
}

/**
 * Split pasted or uploaded prose into paragraphs.
 *
 * Blank lines are the primary separator. Prose pasted from a plain-text file
 * often has no blank lines at all, so a single-newline split is the fallback —
 * which is what "paragraphs separated by returns" means in practice.
 */
export function splitIntoParagraphs(raw: string): string[] {
  const text = raw.replace(/\r\n?/g, '\n').replace(/\uFEFF/g, '').trim()
  if (!text) return []

  const tidy = (block: string) => block.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()

  const byBlankLine = text
    .split(/\n[ \t]*\n+/)
    .map(tidy)
    .filter(Boolean)

  if (byBlankLine.length > 1) return byBlankLine

  const byLine = text.split(/\n+/).map(tidy).filter(Boolean)
  return byLine.length > 0 ? byLine : byBlankLine
}

export function buildParagraphs(texts: string[]): Paragraph[] {
  return texts.map((text, index) => ({
    id: `p${index + 1}`,
    label: paragraphLabel(index),
    text,
  }))
}

export interface ImportDraft {
  /** Detected or supplied title. */
  title: string
  /** Text with any detected title line removed. */
  body: string
  /** True when the first line was lifted out as the title. */
  titleTakenFromFirstLine: boolean
}

/**
 * Work out a title and body for pasted text.
 *
 * A short first line followed by a blank line is treated as the article's
 * title, which is how most copied articles and .txt exports are laid out.
 * `fallbackTitle` (usually the file name) is used when nothing is detected.
 */
export function prepareImport(raw: string, fallbackTitle = ''): ImportDraft {
  const text = raw.replace(/\r\n?/g, '\n').replace(/\uFEFF/g, '').trim()
  if (!text) return { title: fallbackTitle.trim(), body: '', titleTakenFromFirstLine: false }

  const lines = text.split('\n')
  const first = (lines[0] ?? '').trim()
  const followedByBlank = lines.length > 1 && (lines[1] ?? '').trim() === ''
  const hasBody = lines.slice(1).some((line) => line.trim() !== '')
  // A one-line paste has nothing to promote to a title, so it must never be
  // reduced to an empty body.
  const looksLikeTitle = first.length > 0 && first.length <= 90 && followedByBlank && hasBody

  if (looksLikeTitle) {
    const body = text.slice(text.indexOf('\n')).replace(/^\s*\n+/, '')
    return { title: first, body, titleTakenFromFirstLine: true }
  }

  return { title: fallbackTitle.trim(), body: text, titleTakenFromFirstLine: false }
}

export function createImportedArticle(input: {
  title: string
  paragraphs: Paragraph[]
  durationMin: number
}): StoredArticle {
  const minutes = Math.max(1, Math.round(input.durationMin))
  return {
    id: newId('article'),
    title: input.title.trim() || 'Untitled passage',
    partLabel: 'READING PASSAGE 1',
    subtitle: `You should spend about ${minutes} minutes on this passage.`,
    paragraphs: input.paragraphs,
    groups: [],
    durationSec: minutes * 60,
    source: 'imported',
    createdAt: Date.now(),
  }
}

/** The article that ships with the app lives in `data/builtinArticle`. */

/* ------------------------------------------------------------------ */
/* Article -> exam                                                     */
/* ------------------------------------------------------------------ */

export function questionCount(article: StoredArticle): number {
  return countQuestions(article.groups)
}

export function countQuestions(groups: QuestionGroup[]): number {
  return groups.reduce((sum, group) => sum + group.questions.length, 0)
}

/* ------------------------------------------------------------------ */
/* Question scope (drill any combination of question types)             */
/* ------------------------------------------------------------------ */

/** The question types the interface can render, in canonical order. */
export const QUESTION_TYPES: QuestionType[] = ['select', 'radio', 'text']

/** Human labels for the question types the answer pane can render. */
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  select: 'List / heading matching',
  radio: 'Multiple choice',
  text: 'Sentence completion',
}

/**
 * The value of a row in the lobby's scope picker.
 *
 * `'all'` is the "every question" shortcut rather than a question type, so it
 * cannot be confused with a real filter. Every other value is a type that can
 * be checked on its own.
 */
export type ScopeChoiceValue = 'all' | QuestionType

export interface QuestionScopeOption {
  value: ScopeChoiceValue
  label: string
  /** How many questions this option would present. */
  count: number
  /** e.g. "Questions 6–9", or "" when there is nothing to show. */
  rangeLabel: string
}

/** "Question 7" / "Questions 6–9" for a set of question numbers. */
export function questionRangeLabel(numbers: number[]): string {
  if (numbers.length === 0) return ''
  const sorted = [...numbers].sort((a, b) => a - b)
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  return first === last ? `Question ${first}` : `Questions ${first}–${last}`
}

/**
 * Build the scope choices offered on the pre-game lobby, in the order the
 * question types first appear in the passage.
 *
 * The first entry is always the `'all'` shortcut; the rest are the types the
 * passage actually contains, because a checkbox for a type with no questions
 * would only ever empty the attempt.
 */
export function questionScopeOptions(groups: QuestionGroup[]): QuestionScopeOption[] {
  const all = groups.flatMap((group) => group.questions)
  if (all.length === 0) return []

  const options: QuestionScopeOption[] = [
    {
      value: 'all',
      label: 'All questions',
      count: all.length,
      rangeLabel: questionRangeLabel(all.map((question) => question.number)),
    },
  ]

  const types = questionTypesPresent(groups)
  for (const type of types) {
    const numbers = all
      .filter((question) => question.type === type)
      .map((question) => question.number)
    options.push({
      value: type,
      label: QUESTION_TYPE_LABELS[type],
      count: numbers.length,
      rangeLabel: questionRangeLabel(numbers),
    })
  }

  return options
}

/** The question types this passage actually contains, in first-seen order. */
export function questionTypesPresent(groups: QuestionGroup[]): QuestionType[] {
  const types: QuestionType[] = []
  for (const group of groups) {
    for (const question of group.questions) {
      if (!types.includes(question.type)) types.push(question.type)
    }
  }
  return types
}

/**
 * Coerce any stored or in-memory scope into the canonical list form.
 *
 * Accepts:
 *  - the current list (`['radio', 'text']`), de-duplicated into the canonical
 *    `QUESTION_TYPES` order;
 *  - a single `QuestionType` written by an older build (`'radio'`), which is
 *    migrated to `['radio']`;
 *  - `'all'` or anything unusable, which becomes `[]` — the empty list already
 *    means "the whole set", so no migration flag is needed.
 */
export function normalizeQuestionScope(value: unknown): QuestionScope {
  if (typeof value === 'string') {
    // Legacy single-value scope: one type, or the 'all' sentinel.
    return QUESTION_TYPES.includes(value as QuestionType) ? [value as QuestionType] : []
  }
  if (!Array.isArray(value)) return []

  const wanted = new Set<QuestionType>()
  for (const item of value) {
    if (typeof item === 'string' && QUESTION_TYPES.includes(item as QuestionType)) {
      wanted.add(item as QuestionType)
    }
  }
  // Canonical order, so the stored value does not depend on click order.
  return QUESTION_TYPES.filter((type) => wanted.has(type))
}

/**
 * Narrow a passage's question set to the selected question types.
 *
 * An empty selection is "all questions" and returns the groups untouched.
 * Questions keep their original numbers, so an answer saved for question 6
 * still belongs to question 6 no matter which types are selected.
 */
export function filterGroupsByScope(
  groups: QuestionGroup[],
  scope: QuestionScopeLike,
): QuestionGroup[] {
  const types = normalizeQuestionScope(scope)
  if (types.length === 0) return groups
  return groups
    .map((group) => ({
      ...group,
      questions: group.questions.filter((question) => types.includes(question.type)),
    }))
    .filter((group) => group.questions.length > 0)
}

/**
 * Drop selected types the passage no longer contains.
 *
 * Used after a question set is replaced: keeping a type that is gone would make
 * the lobby show a checkbox that cannot be unticked (it has no row any more)
 * while the attempt silently ignores it.
 */
export function pruneQuestionScope(
  groups: QuestionGroup[],
  scope: QuestionScopeLike,
): QuestionScope {
  const present = questionTypesPresent(groups)
  return normalizeQuestionScope(scope).filter((type) => present.includes(type))
}

/* ------------------------------------------------------------------ */
/* Question sets: validation and write-back                            */
/* ------------------------------------------------------------------ */

export interface QuestionImportResult {
  ok: boolean
  groups: QuestionGroup[]
  /** Blocking problems; when non-empty `ok` is false. */
  errors: QuestionImportIssue[]
  /** Non-blocking notes, e.g. missing locating sentences. */
  warnings: QuestionImportIssue[]
  summary: QuestionImportSummary
}

function emptySummary(): QuestionImportSummary {
  return { groups: 0, questions: 0, byType: { select: 0, radio: 0, text: 0 } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeReferenceList(value: unknown): QuestionGroup['referenceList'] {
  if (!isRecord(value) || !Array.isArray(value.items)) return undefined
  const items = value.items
    .map((item) => {
      // A bare string is accepted as its own value and label: models often
      // emit `"items": ["i", "ii"]` for a heading list.
      if (typeof item === 'string') {
        const label = item.trim()
        return { value: label, label }
      }
      if (!isRecord(item)) return { value: '', label: '' }
      return { value: asText(item.value), label: asText(item.label) }
    })
    .filter((item) => item.value.length > 0 || item.label.length > 0)
  if (items.length === 0) return undefined
  // An item with only one side filled in reads as a plain label.
  return {
    title: asText(value.title) || undefined,
    items: items.map((item) =>
      item.value && item.label ? item : { value: item.value || item.label, label: item.value || item.label },
    ),
  }
}

/**
 * Validate a decoded payload into `QuestionGroup[]`.
 *
 * Accepts a `QuestionGroup[]`, an object with a `groups` array (an `Exam`-like
 * payload, so AI output can be pasted verbatim), or a single group object.
 * Every problem is reported with the path it was found at, so the UI can point
 * at the exact question instead of just saying "invalid".
 */
export function parseQuestionGroups(input: unknown): QuestionImportResult {
  const errors: QuestionImportIssue[] = []
  const warnings: QuestionImportIssue[] = []

  let rawGroups: unknown[]
  if (Array.isArray(input)) {
    rawGroups = input
  } else if (isRecord(input) && Array.isArray(input.groups)) {
    rawGroups = input.groups
  } else if (isRecord(input) && Array.isArray(input.questions)) {
    rawGroups = [input]
  } else {
    return {
      ok: false,
      groups: [],
      errors: [
        {
          path: '',
          message:
            'Expected an array of question groups, or an object with a "groups" array.',
        },
      ],
      warnings,
      summary: emptySummary(),
    }
  }

  if (rawGroups.length === 0) {
    return {
      ok: false,
      groups: [],
      errors: [{ path: '', message: 'The payload contains no question groups.' }],
      warnings,
      summary: emptySummary(),
    }
  }

  const groups: QuestionGroup[] = []
  const usedNumbers = new Set<number>()
  const byType: Record<QuestionType, number> = { select: 0, radio: 0, text: 0 }
  let questionTotal = 0

  rawGroups.forEach((rawGroup, groupIndex) => {
    const groupPath = `groups[${groupIndex}]`
    if (!isRecord(rawGroup)) {
      errors.push({ path: groupPath, message: 'Each group must be an object.' })
      return
    }

    const rawQuestions = rawGroup.questions
    if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
      errors.push({
        path: `${groupPath}.questions`,
        message: 'A group needs a non-empty "questions" array.',
      })
      return
    }

    const instruction = asText(rawGroup.instruction)
    if (!instruction) {
      warnings.push({
        path: `${groupPath}.instruction`,
        message: 'No instruction given, so a default rubric will be shown.',
      })
    }

    const questions: Question[] = []
    rawQuestions.forEach((rawQuestion, questionIndex) => {
      const questionPath = `${groupPath}.questions[${questionIndex}]`
      if (!isRecord(rawQuestion)) {
        errors.push({ path: questionPath, message: 'Each question must be an object.' })
        return
      }

      const number = rawQuestion.number
      if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) {
        errors.push({
          path: `${questionPath}.number`,
          message: 'A question needs a positive integer "number".',
        })
        return
      }
      if (usedNumbers.has(number)) {
        errors.push({
          path: `${questionPath}.number`,
          message: `Question number ${number} is already used by an earlier question.`,
        })
        return
      }

      const rawType = rawQuestion.type
      if (typeof rawType !== 'string' || !QUESTION_TYPES.includes(rawType as QuestionType)) {
        errors.push({
          path: `${questionPath}.type`,
          message: `"type" must be one of: ${QUESTION_TYPES.join(', ')}.`,
        })
        return
      }
      const type = rawType as QuestionType

      const prompt = asText(rawQuestion.prompt)
      if (!prompt) {
        errors.push({
          path: `${questionPath}.prompt`,
          message: 'A question needs a non-empty "prompt".',
        })
        return
      }

      let options: QuestionOption[] | undefined
      if (type === 'select' || type === 'radio') {
        const rawOptions = rawQuestion.options
        if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
          errors.push({
            path: `${questionPath}.options`,
            message: `A "${type}" question needs a non-empty "options" array.`,
          })
          return
        }
        const parsedOptions: QuestionOption[] = []
        rawOptions.forEach((rawOption, optionIndex) => {
          const optionPath = `${questionPath}.options[${optionIndex}]`
          if (typeof rawOption === 'string') {
            // Plain strings are accepted for convenience.
            const value = rawOption.trim()
            if (!value) {
              errors.push({ path: optionPath, message: 'An option cannot be empty.' })
              return
            }
            parsedOptions.push({ value, label: value })
            return
          }
          if (!isRecord(rawOption)) {
            errors.push({
              path: optionPath,
              message: 'An option must be a string or an object with "value" and "label".',
            })
            return
          }
          const value = asText(rawOption.value)
          const label = asText(rawOption.label)
          if (!value) {
            // An empty value with a label is the "Select…" placeholder the
            // built-in sample uses (and that the generation prompt asks for):
            // it is an affordance, not an answer, so it is accepted here. It
            // can never become the answer, because the answer must be non-empty.
            if (!label) {
              errors.push({
                path: `${optionPath}.value`,
                message: 'An option needs a non-empty "value" (or a "label" for a placeholder).',
              })
              return
            }
            parsedOptions.push({ value: '', label })
            return
          }
          parsedOptions.push({ value, label: label || value })
        })
        options = parsedOptions
      } else if (rawQuestion.options !== undefined) {
        warnings.push({
          path: `${questionPath}.options`,
          message: 'A "text" question ignores "options".',
        })
      }

      const answer = asText(rawQuestion.answer)
      if (!answer) {
        errors.push({
          path: `${questionPath}.answer`,
          message: 'A question needs a non-empty "answer".',
        })
        return
      }
      if (options && !options.some((option) => option.value === answer)) {
        errors.push({
          path: `${questionPath}.answer`,
          message: `"${answer}" is not one of the option values (${options
            .map((option) => option.value)
            .join(', ')}).`,
        })
        return
      }

      const evidence = asText(rawQuestion.evidence)
      if (!evidence) {
        warnings.push({
          path: `${questionPath}.evidence`,
          message: `Question ${number} has no locating sentence ("evidence").`,
        })
      }

      // `explanation` is optional and never warned about: the result screen
      // falls back to framing `evidence` when it is absent.
      const explanation = asText(rawQuestion.explanation)

      usedNumbers.add(number)
      byType[type] += 1
      questionTotal += 1
      questions.push({
        id: asText(rawQuestion.id) || `q${number}`,
        number,
        type,
        prompt,
        options,
        inputHint: asText(rawQuestion.inputHint) || undefined,
        answer,
        evidence: evidence || undefined,
        explanation: explanation || undefined,
      })
    })

    if (questions.length === 0) return

    groups.push({
      id: asText(rawGroup.id) || `g${groupIndex + 1}`,
      rangeLabel:
        asText(rawGroup.rangeLabel) ||
        questionRangeLabel(questions.map((question) => question.number)),
      instruction: instruction || 'Answer the questions below.',
      referenceList: normalizeReferenceList(rawGroup.referenceList),
      questions,
    })
  })

  if (errors.length > 0) {
    return {
      ok: false,
      groups: [],
      errors,
      warnings,
      summary: { groups: groups.length, questions: questionTotal, byType },
    }
  }

  if (groups.length === 0) {
    return {
      ok: false,
      groups: [],
      errors: [{ path: '', message: 'No usable questions were found in the payload.' }],
      warnings,
      summary: emptySummary(),
    }
  }

  return {
    ok: true,
    groups,
    errors,
    warnings,
    summary: { groups: groups.length, questions: questionTotal, byType },
  }
}

/** Parse JSON text and validate it as a question set. */
export function importQuestionsFromJson(text: string): QuestionImportResult {
  const trimmed = text.trim()
  if (!trimmed) {
    return {
      ok: false,
      groups: [],
      errors: [{ path: '', message: 'Paste the questions JSON first.' }],
      warnings: [],
      summary: emptySummary(),
    }
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(trimmed)
  } catch (error) {
    return {
      ok: false,
      groups: [],
      errors: [
        {
          path: '',
          message: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      warnings: [],
      summary: emptySummary(),
    }
  }

  return parseQuestionGroups(decoded)
}

/**
 * Pull the JSON payload out of a model's answer.
 *
 * Chat models wrap JSON in ```-fences, introduce it with a sentence, or both.
 * Everything here is mechanical cleanup — interpretation is still
 * `importQuestionsFromJson`'s job, so generated and hand-pasted question sets
 * are held to exactly the same standard.
 */
export function extractQuestionGroupsJson(raw: string): string {
  let text = (raw ?? '').replace(/\uFEFF/g, '').trim()
  if (!text) return ''

  // 1. A fenced block is the strongest signal: prefer one that is tagged JSON.
  const fences = [...text.matchAll(/```([A-Za-z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g)]
  if (fences.length > 0) {
    const jsonFence = fences.find((fence) => /json/i.test(fence[1] ?? ''))
    text = ((jsonFence ?? fences[0])[2] ?? '').trim()
  }

  // 2. Drop anything before the first brace / bracket and after the last one,
  //    which removes "Here are the questions:" style preambles.
  const starts = [text.indexOf('['), text.indexOf('{')].filter((index) => index >= 0)
  if (starts.length === 0) return text
  const start = Math.min(...starts)
  const end = Math.max(text.lastIndexOf(']'), text.lastIndexOf('}'))
  if (end <= start) return text
  return text.slice(start, end + 1).trim()
}

/**
 * Is a stored question scope still meaningful for this question set?
 * Used after importing questions so a drill scope that no longer exists does
 * not leave the passage looking empty.
 *
 * An empty scope means "all questions", so it is meaningful whenever the set
 * has any question at all. Otherwise at least one selected type has to survive.
 */
export function scopeStillAvailable(
  groups: QuestionGroup[],
  scope: QuestionScopeLike,
): boolean {
  const types = normalizeQuestionScope(scope)
  if (types.length === 0) return groups.some((group) => group.questions.length > 0)
  return groups.some((group) =>
    group.questions.some((question) => types.includes(question.type)),
  )
}

/**
 * Example payload for the manual importer, and the shape AI output must match.
 * The payload itself lives in `data/exampleQuestions` so the generation prompt
 * and this importer can never drift apart.
 */
import { EXAMPLE_QUESTIONS_JSON as EXAMPLE_QUESTIONS_JSON_VALUE } from '../data/exampleQuestions.ts'

export const EXAMPLE_QUESTIONS_JSON = EXAMPLE_QUESTIONS_JSON_VALUE

/** Shape the stored article into the object the exam interface renders. */
export function examFromArticle(article: StoredArticle, scope?: QuestionScopeLike): Exam {
  const effective = scope ?? article.questionScope
  return {
    id: article.id,
    title: 'Academic Reading',
    durationSec: article.durationSec,
    passage: {
      partLabel: article.partLabel,
      title: article.title,
      subtitle: article.subtitle,
      paragraphs: article.paragraphs,
    },
    groups: filterGroupsByScope(article.groups, effective),
  }
}

/* ------------------------------------------------------------------ */
/* History helpers                                                     */
/* ------------------------------------------------------------------ */

/** Percentage 0-100 with one decimal, clamped to a sane range. */
export function accuracyOf(correct: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  const safe = Math.min(Math.max(0, correct), total)
  return Math.round((safe / total) * 1000) / 10
}

/**
 * Create a history record.
 *
 * Called by the shell when a paper is submitted (the numbers come from
 * `lib/grading`), and by the history screen's manual form. Both paths write the
 * same shape, so a hand-recorded attempt and a marked one read identically.
 */
export function createHistoryRecord(input: {
  articleId: string
  articleTitle: string
  correct: number
  total: number
  durationSec: number
  recordedAt?: number
}): HistoryRecord {
  const total = Math.max(1, Math.round(input.total))
  const correct = Math.min(Math.max(0, Math.round(input.correct)), total)
  return {
    id: newId('attempt'),
    articleId: input.articleId,
    articleTitle: input.articleTitle,
    correct,
    total,
    accuracy: accuracyOf(correct, total),
    durationSec: Math.max(0, Math.round(input.durationSec)),
    recordedAt: input.recordedAt ?? Date.now(),
  }
}

export function averageAccuracy(records: HistoryRecord[]): number {
  if (records.length === 0) return 0
  const sum = records.reduce((total, record) => total + record.accuracy, 0)
  return Math.round((sum / records.length) * 10) / 10
}

export function bestAccuracy(records: HistoryRecord[]): number {
  return records.reduce((best, record) => Math.max(best, record.accuracy), 0)
}

/* ------------------------------------------------------------------ */
/* Defensive reads                                                     */
/* ------------------------------------------------------------------ */

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeParagraphs(value: unknown): Paragraph[] {  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, index) => ({
      id: asString(item.id, `p${index + 1}`),
      label: asString(item.label, paragraphLabel(index)),
      text: asString(item.text),
    }))
    .filter((paragraph) => paragraph.text.length > 0)
}

/**
 * localStorage can hold data written by an older build, or be edited by hand.
 * Anything unusable is dropped rather than allowed to crash a render.
 */
export function normalizeLibrary(value: unknown): StoredArticle[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const articles: StoredArticle[] = []

  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const id = asString(raw.id).trim()
    const paragraphs = normalizeParagraphs(raw.paragraphs)
    if (!id || seen.has(id) || paragraphs.length === 0) continue
    seen.add(id)
    articles.push({
      id,
      title: asString(raw.title, 'Untitled passage'),
      partLabel: asString(raw.partLabel, 'READING PASSAGE 1'),
      subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : undefined,
      paragraphs,
      groups: Array.isArray(raw.groups) ? (raw.groups as StoredArticle['groups']) : [],
      durationSec: Math.max(60, asNumber(raw.durationSec, 20 * 60)),
      questionScope: normalizeQuestionScope(raw.questionScope),
      source: raw.source === 'builtin' ? 'builtin' : 'imported',
      createdAt: asNumber(raw.createdAt, 0),
      lastPracticedAt:
        typeof raw.lastPracticedAt === 'number' ? raw.lastPracticedAt : undefined,
    })
  }

  return articles
}

export function normalizeHistory(value: unknown): HistoryRecord[] {
  if (!Array.isArray(value)) return []
  const records: HistoryRecord[] = []

  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const total = Math.round(asNumber(raw.total))
    if (total <= 0) continue
    const correct = Math.min(Math.max(0, Math.round(asNumber(raw.correct))), total)
    records.push({
      id: asString(raw.id, newId('attempt')),
      articleId: asString(raw.articleId),
      articleTitle: asString(raw.articleTitle, 'Untitled passage'),
      correct,
      total,
      accuracy: accuracyOf(correct, total),
      durationSec: Math.max(0, Math.round(asNumber(raw.durationSec))),
      recordedAt: asNumber(raw.recordedAt),
    })
  }

  return records.sort((a, b) => b.recordedAt - a.recordedAt)
}

export function normalizeSettings(value: unknown): AppSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS }
  const raw = value as Record<string, unknown>
  const minutes = Math.round(asNumber(raw.defaultDurationMin, DEFAULT_SETTINGS.defaultDurationMin))
  const scale = asNumber(raw.defaultFontScale, DEFAULT_SETTINGS.defaultFontScale)
  return {
    defaultDurationMin: Math.min(180, Math.max(1, minutes)),
    defaultLabelStyle: raw.defaultLabelStyle === 'number' ? 'number' : 'letter',
    defaultFontScale: Math.min(1.7, Math.max(0.85, Math.round(scale * 100) / 100)),
  }
}
