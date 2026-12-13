/**
 * Domain types for the IELTS Reading mock test.
 *
 * Design note: everything the UI renders comes from this data shape, so the
 * future question-generation pipeline only has to emit `Exam` objects and the
 * whole computer-delivered interface keeps working unchanged.
 */

/** One paragraph of the reading passage. `label` is the IELTS-style letter (A, B, C...). */
export interface Paragraph {
  id: string
  label: string
  text: string
}

export interface Passage {
  /** e.g. "READING PASSAGE 1" */
  partLabel: string
  title: string
  /** Optional standfirst shown under the title. */
  subtitle?: string
  paragraphs: Paragraph[]
}

export type QuestionType = 'radio' | 'select' | 'text'

export interface QuestionOption {
  value: string
  label: string
}

export interface Question {
  id: string
  /** Global question number used by the navigator strip (1-40 in a real test). */
  number: number
  type: QuestionType
  /**
   * Question text. The token `{{blank}}` marks where an inline answer field is
   * rendered, which is how IELTS completion items are laid out.
   */
  prompt: string
  options?: QuestionOption[]
  /** Placeholder for completion items, e.g. "NO MORE THAN TWO WORDS". */
  inputHint?: string
  /**
   * Answer key. Populated in the sample data so grading can be added later;
   * this stage deliberately does NOT score anything.
   */
  answer?: string
  /**
   * The sentence in the passage that justifies the answer. Optional: it is not
   * needed to render or answer the question, but a question set is more useful
   * with it, so the importer warns when it is missing.
   */
  evidence?: string
  /**
   * Why the key is what it is, in the author's own words.
   *
   * Optional, like `evidence`: hand-written sets may skip it and models are not
   * required to produce it. The result screen shows it after the paper has been
   * submitted, and falls back to framing `evidence` when it is absent.
   */
  explanation?: string
}

export interface QuestionGroup {
  id: string
  /** e.g. "Questions 1-5" */
  rangeLabel: string
  /** The rubric printed above the questions, e.g. "Choose the correct heading...". */
  instruction: string
  /** Extra block printed before the questions (heading lists, word banks, ...). */
  referenceList?: { title?: string; items: { value: string; label: string }[] }
  questions: Question[]
}

export interface Exam {
  id: string
  title: string
  /** Countdown length in seconds. */
  durationSec: number
  passage: Passage
  groups: QuestionGroup[]
}

/* ------------------------------------------------------------------ */
/* Annotations (the CD "highlight / underline / note" tools)           */
/* ------------------------------------------------------------------ */

export type AnnotationType = 'highlight' | 'underline' | 'note'

export interface Annotation {
  id: string
  paraId: string
  /** Character offsets into the paragraph's plain text (end exclusive). */
  start: number
  end: number
  type: AnnotationType
  /** Highlight colour key; ignored for underline / note. */
  color?: HighlightColor
  /** Note body; only meaningful for `type === 'note'`. */
  note?: string
  createdAt: number
}

export type HighlightColor = 'yellow' | 'green' | 'pink' | 'blue'

/* ------------------------------------------------------------------ */
/* Runtime exam state                                                  */
/* ------------------------------------------------------------------ */

/** The current answer of a question. `string` covers every type we use today. */
export type AnswerMap = Record<number, string>

/** Questions the candidate flagged with the Mark button. */
export type MarkMap = Record<number, boolean>

export interface SelectionInfo {
  paraId: string
  start: number
  end: number
  /** Viewport rect of the selection, used to position the floating toolbar. */
  rect: { top: number; left: number; width: number; height: number }
}

export type ParagraphLabelStyle = 'letter' | 'number'

/* ------------------------------------------------------------------ */
/* Library, history and settings (multi-article practice)              */
/* ------------------------------------------------------------------ */

export type ArticleSource = 'builtin' | 'imported'

/**
 * Which slice of an article's questions to practise.
 *
 * A *set* rather than a single value: a candidate may drill any combination of
 * question types (completion + true/false, say), not just one. An EMPTY list
 * means "the whole question set" — the old `'all'` value is represented by the
 * absence of a filter, so no sentinel can collide with a real question type.
 *
 * Filtering never renumbers questions, so saved answers stay attached to the
 * question they belong to whichever types are selected.
 */
export type QuestionScope = QuestionType[]

/**
 * Anything the library helpers accept where a scope is expected.
 *
 * The stored shape is `QuestionScope`; the single-value form (`'all'` or one
 * `QuestionType`) is still accepted so data written by an older build keeps
 * working and is migrated by `normalizeQuestionScope()`.
 */
export type QuestionScopeLike = QuestionScope | QuestionType | 'all' | null | undefined

/**
 * One article in the candidate's library, together with whatever question
 * sets exist for it. `id` doubles as the localStorage prefix for that
 * article's answers, marks and annotations, so an article keeps its progress
 * as long as its id survives.
 */
export interface StoredArticle {
  id: string
  title: string
  /** e.g. "READING PASSAGE 1" */
  partLabel: string
  subtitle?: string
  paragraphs: Paragraph[]
  /** Empty until question generation is implemented. */
  groups: QuestionGroup[]
  /** Countdown length used when this article is practised. */
  durationSec: number
  /**
   * Question types to practise. Missing or empty means the whole set, so this
   * field never has to carry an explicit "all".
   */
  questionScope?: QuestionScope
  source: ArticleSource
  createdAt: number
  /** Set when the candidate opens the article in the exam view. */
  lastPracticedAt?: number
}

/**
 * One recorded attempt.
 *
 * Written by the marking engine since automatic grading landed: the previous
 * "enter a result by hand" form is still there for old attempts, but the normal
 * path is `submitPaper()` -> `createHistoryRecord()` -> `addRecord()`.
 */
export interface HistoryRecord {
  id: string
  articleId: string
  articleTitle: string
  correct: number
  total: number
  /** Percentage 0-100, rounded to one decimal place. */
  accuracy: number
  /** Time spent on the attempt, in seconds. */
  durationSec: number
  recordedAt: number
}

/* ------------------------------------------------------------------ */
/* Grading (the result screen)                                          */
/* ------------------------------------------------------------------ */

/** How one question was marked. */
export type AnswerVerdict =
  /** The candidate's answer matches the key. */
  | 'correct'
  /** An answer was given, but it does not match. */
  | 'incorrect'
  /** Nothing was entered; counted as wrong, exactly like the real test. */
  | 'blank'

/** One marked question, with everything the report needs to show it. */
export interface GradedQuestion {
  number: number
  type: QuestionType
  prompt: string
  /** What the candidate entered, trimmed; empty when unanswered. */
  given: string
  /** The answer key. */
  answer: string
  /** The locating sentence, when the question set supplied one. */
  evidence?: string
  /** The author's explanation, when the question set supplied one. */
  explanation?: string
  verdict: AnswerVerdict
}

/** Questions of one type, with that type's own score. */
export interface GradedSection {
  type: QuestionType
  /** e.g. "Multiple choice" */
  label: string
  questions: GradedQuestion[]
  correct: number
  total: number
}

/** Correct/total for one question type. */
export interface TypeScore {
  correct: number
  total: number
}

/** The whole marked paper. */
export interface GradingResult {
  correct: number
  total: number
  /** Questions with a non-empty answer. */
  answered: number
  /** Questions left empty (`total - answered`). */
  blank: number
  /** Percentage 0-100 with one decimal, the same rule the history uses. */
  accuracy: number
  /** One section per question type present, in canonical type order. */
  sections: GradedSection[]
  /** Per-type score, including types this paper did not contain (zeroes). */
  byType: Record<QuestionType, TypeScore>
}

/**
 * A handed-in paper: what `ExamView` sends to the result screen.
 *
 * The exam view fills this in because it is the only place that knows both the
 * answers and how long the attempt actually took.
 */
export interface Submission {
  articleId: string
  articleTitle: string
  partLabel: string
  result: GradingResult
  /** Seconds spent on the attempt (wall clock, at least 1). */
  durationSec: number
  /** True when the countdown reached zero and the clock handed the paper in. */
  timedOut: boolean
  submittedAt: number
}

export interface AppSettings {
  /** Countdown length applied to newly imported articles. */
  defaultDurationMin: number
  /** Label style for an article that has no saved preference yet. */
  defaultLabelStyle: ParagraphLabelStyle
  /** Passage text scale for an article with no saved preference (0.85 - 1.7). */
  defaultFontScale: number
}

/* ------------------------------------------------------------------ */
/* Question generation (OpenAI-compatible chat completions)            */
/* ------------------------------------------------------------------ */

/** A single thing wrong (or worth flagging) in a question set. */
export interface QuestionImportIssue {
  /** JSON path of the offending node, e.g. `groups[1].questions[2].answer`. */
  path: string
  message: string
}

export interface QuestionImportSummary {
  groups: number
  questions: number
  byType: Record<QuestionType, number>
}

/**
 * How many questions of each type the model must produce.
 *
 * This is the request, not a wish list: after structural validation the answer
 * is compared against this map, and a mismatch costs a retry. A `0` means "do
 * not ask for this type at all".
 */
export type TypeCounts = Record<QuestionType, number>

/** One deviation between the requested mix and what the model produced. */
export interface TypeCountMismatch {
  type: QuestionType
  /** What the candidate configured. */
  requested: number
  /** How many questions of that type the model actually produced. */
  actual: number
  /** `'too-few'` when the model under-delivered, `'too-many'` when it over-delivered. */
  direction: 'too-few' | 'too-many'
}

/** The result of comparing a question set against the requested mix. */
export interface TypeCountReport {
  /** True when every type's count is exactly what was asked for. */
  ok: boolean
  requested: TypeCounts
  actual: TypeCounts
  /** Empty when `ok`; otherwise one entry per type that deviates. */
  mismatches: TypeCountMismatch[]
}

/**
 * The non-secret half of the generation configuration.
 *
 * The API key is deliberately NOT part of this shape: it lives in `useState`
 * inside `GenerateView` for as long as the tab is open and is never written to
 * storage. Anything persisted has to be safe to find in localStorage later.
 */
export interface LlmSettings {
  /** Chat-completions endpoint root, e.g. `https://api.deepseek.com`. */
  baseUrl: string
  /** Model name sent with the request, e.g. `deepseek-chat`. */
  model: string
  /**
   * Questions per type. The total asked for is the sum, so there is no separate
   * "question count" to fall out of step with the mix.
   */
  typeCounts: TypeCounts
}

/** One chat-completions request. */
export interface ChatRequest {
  url: string
  apiKey: string
  model: string
  system: string
  prompt: string
  signal?: AbortSignal
}

/** The model's raw answer; everything else is derived from `text`. */
export interface ChatResponse {
  text: string
  /** Token accounting when the endpoint reports it, for the status line. */
  usage?: { promptTokens?: number; completionTokens?: number }
}

/**
 * The seam that makes generation testable without a key or a network: the view
 * only ever talks to this function, and the end-to-end test swaps it for a stub.
 */
export type ChatFn = (request: ChatRequest) => Promise<ChatResponse>

/** What one generate-and-validate run produced. */
export interface GeneratedQuestions {
  ok: boolean
  groups: QuestionGroup[]
  /** The model's raw answer, shown when validation could not be satisfied. */
  raw: string
  /** Blocking validation problems from the last attempt. */
  errors: QuestionImportIssue[]
  /** Non-blocking notes, e.g. missing locating sentences. */
  warnings: QuestionImportIssue[]
  summary: QuestionImportSummary
  /** How many requests were sent (2 = the automatic retry was needed). */
  attempts: number
  /** Why the whole run failed, when it did not even reach a valid parse. */
  failure?: string
  /** True when the run stopped because the request was cancelled. */
  cancelled?: boolean
  /** The mix that was asked for on this run (zero counts included). */
  requested: TypeCounts
  /** The mix the model actually produced (from the last attempt). */
  actual: TypeCounts
  /**
   * Per-type deviations from the requested mix. Empty when the answer matched;
   * populated only when the set was structurally valid but the mix was wrong,
   * so the view can say "the model did not follow your mix" instead of "invalid
   * JSON".
   */
  mismatches: TypeCountMismatch[]
}

/** Which top-level screen is showing. */
export type ViewId =
  | 'menu'
  | 'prep'
  | 'exam'
  /** Read + annotate the passage with no questions and no timer. */
  | 'read'
  /** Question generation: configure the endpoint, generate, review, save. */
  | 'generate'
  /** The marked paper: score, per-type breakdown, answers and explanations. */
  | 'result'
  | 'history'
  | 'settings'
