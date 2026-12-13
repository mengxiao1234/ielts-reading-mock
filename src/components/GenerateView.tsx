import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ChatFn,
  GeneratedQuestions,
  LlmSettings,
  QuestionGroup,
  QuestionType,
  StoredArticle,
  TypeCounts,
} from '../types'
import {
  QUESTION_TYPE_LABELS,
  countQuestions,
  questionCount,
} from '../lib/library'
import {
  MAX_PER_TYPE,
  MAX_TOTAL_QUESTIONS,
  buildChatCompletionsUrl,
  clampTypeCount,
  countFor,
  isGeneratableMix,
  requestedTypes,
  totalRequestedQuestions,
} from '../lib/llmSettings'
import { GenerationError, createChatCompletion, generateQuestions } from '../lib/generate'
import { desktopBridge, desktopChat, isDesktopApp } from '../lib/desktop'
import { displayPrompt } from '../lib/format'
import {
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconCopy,
  IconEye,
  IconFileText,
  IconHome,
  IconSparkles,
  IconStop,
} from './Icons'

interface GenerateViewProps {
  article: StoredArticle
  /** Persisted endpoint / model / question mix. Never the API key. */
  settings: LlmSettings
  onUpdateSettings: (patch: Partial<LlmSettings>) => void
  onBack: () => void
  /** Leave the preparation chain for the main menu. */
  onExit: () => void
  /** Fall back to the manual JSON importer. */
  onImportQuestions: () => void
  /** Write an accepted question set back to the article and return to the lobby. */
  onSave: (groups: QuestionGroup[]) => void
  /**
   * The transport. Defaults to the real chat-completions call; the end-to-end
   * test injects a stub so the whole chain runs with no key and no network.
   */
  chat?: ChatFn
}

/** Short names for the question-type rows. */
const TYPE_CHOICES: { value: QuestionType; label: string; hint: string }[] = [
  {
    value: 'select',
    label: 'Headings / matching',
    hint: 'List of Headings style, one shared list',
  },
  {
    value: 'radio',
    label: 'Multiple choice & TRUE / FALSE / NOT GIVEN',
    hint: 'One correct option out of 3–4',
  },
  {
    value: 'text',
    label: 'Sentence completion',
    hint: 'A word or two from the passage',
  },
]

/** The draft strings the three count fields are editing. */
function draftsFrom(counts: TypeCounts): Record<QuestionType, string> {
  return {
    select: String(countFor(counts, 'select')),
    radio: String(countFor(counts, 'radio')),
    text: String(countFor(counts, 'text')),
  }
}

/**
 * Resolve the transport for this page load.
 *
 * The real page always uses `createChatCompletion`. The end-to-end test needs to
 * run the same component with an offline endpoint, so the view honours two
 * opt-ins, both of which a normal visit never hits:
 *
 *  - `?llmMock=<scenario>` in the URL: the app itself picks the stub, so the
 *    test drives real buttons and real request building;
 *  - `window.__IELTS_LLM_MOCK__`, which the test sets at runtime to switch
 *    scenarios without reloading the page (a reload would restart the test
 *    harness).
 *
 * The packaged desktop app has no origin the provider will accept a browser
 * request from, so it goes through the main process instead (`desktopChat`).
 */
function resolveChat(injected?: ChatFn): { chat: ChatFn; mocked: boolean } {
  if (injected) return { chat: injected, mocked: true }

  const globalMock =
    typeof window === 'undefined'
      ? undefined
      : (window as { __IELTS_LLM_MOCK__?: string }).__IELTS_LLM_MOCK__
  const mockName =
    globalMock || (typeof window === 'undefined'
      ? ''
      : new URLSearchParams(window.location.search).get('llmMock') || '')

  if (mockName) {
    // Lazy, so the stub never runs (and is never fetched) in normal use.
    const mocked = ((request) =>
      import('../lib/mockChat').then((module) => module.mockChat(request, mockName))) as ChatFn
    return { chat: mocked, mocked: true }
  }
  if (desktopBridge()) return { chat: desktopChat, mocked: false }
  return { chat: createChatCompletion, mocked: false }
}

function typeLabel(type: QuestionType): string {
  return QUESTION_TYPE_LABELS[type]
}

/**
 * Question generation.
 *
 * The screen owns exactly one responsibility: turn a passage plus an API
 * configuration into a question set the candidate has seen and approved. It
 * never validates by itself — the model's answer goes through
 * `parseQuestionGroups`, the same validator the manual JSON importer uses — and
 * it never writes storage by itself: saving calls `setArticleQuestions`, the
 * same write-back the importer uses.
 *
 * The API key lives in component state only. It is not in localStorage, not in
 * this component's props, and not in `LlmSettings`.
 */
export default function GenerateView({
  article,
  settings,
  onUpdateSettings,
  onBack,
  onExit,
  onImportQuestions,
  onSave,
  chat: injectedChat,
}: GenerateViewProps) {
  const { chat, mocked } = resolveChat(injectedChat)

  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<GeneratedQuestions | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRaw, setShowRaw] = useState(false)
  /**
   * Answers and locating sentences are hidden until asked for.
   *
   * The preview exists so a set can be checked before it is saved; showing the
   * key by default means the candidate reads the answer before ever practising
   * the question. It is one click away, and every render path below is written
   * so that nothing reveals the key while this is false — including the green
   * highlight on the correct option.
   */
  const [showAnswers, setShowAnswers] = useState(false)
  /**
   * Each count field keeps its own draft string: clamping a controlled number
   * input on every keystroke makes it impossible to type "12" (the "1" would be
   * rewritten before the "2" arrives).
   */
  const [countDrafts, setCountDrafts] = useState<Record<QuestionType, string>>(() =>
    draftsFrom(settings.typeCounts),
  )

  /** The in-flight request, so Cancel can abort it. */
  const abortRef = useRef<AbortController | null>(null)
  /** Guards against setting state after the view has been left. */
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
    }
  }, [])

  // Keep the drafts in step when the mix is changed from outside this screen
  // (a restored value, or one of the presets below).
  useEffect(() => {
    setCountDrafts(draftsFrom(settings.typeCounts))
  }, [settings.typeCounts])

  const existing = questionCount(article)
  const previewGroups = result?.ok ? result.groups : []
  const previewCount = countQuestions(previewGroups)

  const requestedTotal = totalRequestedQuestions(settings.typeCounts)
  const mixUsable = isGeneratableMix(settings.typeCounts)
  /** Why Generate is unavailable, or null when it is available. */
  const mixProblem =
    requestedTotal === 0
      ? 'Set at least one question type above 0 before generating.'
      : requestedTotal > MAX_TOTAL_QUESTIONS
        ? `That is ${requestedTotal} questions: reduce the mix to ${MAX_TOTAL_QUESTIONS} or fewer.`
        : null

  const runGeneration = useCallback(async () => {
    const key = apiKey.trim()
    // Pre-flight checks, so an obviously impossible run never leaves the page.
    if (!settings.baseUrl.trim()) {
      setFailure('Enter the Base URL of an OpenAI-compatible endpoint.')
      return
    }
    if (!settings.model.trim()) {
      setFailure('Enter the model name to send with the request.')
      return
    }
    if (!isGeneratableMix(settings.typeCounts)) {
      setFailure(
        totalRequestedQuestions(settings.typeCounts) === 0
          ? 'Set at least one question type above 0 before generating.'
          : `The requested mix is too large: ${totalRequestedQuestions(settings.typeCounts)} of at most ${MAX_TOTAL_QUESTIONS} questions.`,
      )
      return
    }
    if (!key) {
      setFailure('Enter your API key. It stays in this tab and is never saved.')
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setFailure(null)
    setNotice(null)
    setResult(null)
    setShowRaw(false)
    setShowAnswers(false)

    const finish = (next: GeneratedQuestions | null, message: string | null) => {
      if (!mountedRef.current) return
      setResult(next)
      setFailure(message)
      setBusy(false)
      abortRef.current = null
    }

    try {
      const generated = await generateQuestions({
        article,
        settings,
        apiKey: key,
        chat,
        signal: controller.signal,
      })

      if (generated.cancelled) {
        finish(null, 'Generation cancelled. Nothing was sent to the library.')
        return
      }
      if (generated.ok) {
        // A retry is worth mentioning: it means the first answer was rejected
        // and the validator's complaints were fed back into the request.
        finish(
          generated,
          generated.attempts > 1
            ? 'The first answer was rejected, so it was re-requested with the problems quoted back. This set passed on the second attempt.'
            : null,
        )
        return
      }
      finish(generated, generated.failure ?? 'The model did not return a usable question set.')
    } catch (error) {
      if (error instanceof GenerationError && error.cancelled) {
        finish(null, 'Generation cancelled. Nothing was sent to the library.')
        return
      }
      finish(
        null,
        error instanceof Error ? error.message : `Generation failed: ${String(error)}`,
      )
    }
  }, [apiKey, article, chat, settings])

  const cancel = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
    setFailure('Generation cancelled. Nothing was sent to the library.')
  }

  /** Commit one type's count; an empty field is kept as a draft until blurred. */
  const setCount = (type: QuestionType, raw: string) => {
    setCountDrafts((previous) => ({ ...previous, [type]: raw }))
    const trimmed = raw.trim()
    if (trimmed === '') return
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) return
    const next = clampTypeCount(parsed)
    if (next === countFor(settings.typeCounts, type)) return
    onUpdateSettings({ typeCounts: { ...settings.typeCounts, [type]: next } })
  }

  /** On blur an empty field means "none of this type", and out-of-range values snap back. */
  const commitCount = (type: QuestionType) => {
    const next = clampTypeCount(Number(countDrafts[type] || 0))
    setCountDrafts((previous) => ({ ...previous, [type]: String(next) }))
    if (next !== countFor(settings.typeCounts, type)) {
      onUpdateSettings({ typeCounts: { ...settings.typeCounts, [type]: next } })
    }
  }

  const copyRaw = async () => {
    const raw = result?.raw ?? ''
    if (!raw) return
    try {
      await navigator.clipboard.writeText(raw)
      setNotice('Raw model output copied to the clipboard.')
    } catch {
      // Clipboard access can be denied; the textarea below is selectable anyway.
      setNotice('Copying was blocked by the browser — select the text below instead.')
    }
  }

  const save = () => {
    if (previewGroups.length === 0) return
    onSave(previewGroups)
  }

  return (
    <div className="view view-page view-enter">
      <header className="view-header">
        <button type="button" className="btn btn-soft" onClick={onBack} disabled={busy}>
          <IconArrowLeft size={14} />
          Prepare
        </button>
        {/* Same pair as the read view: Prepare steps back one screen, Menu
            leaves the lobby chain entirely. */}
        <button type="button" className="btn btn-menu" onClick={onExit} disabled={busy}>
          <IconHome size={14} />
          Menu
        </button>
        <div className="view-header-main">
          <h1 className="view-title">Generate questions</h1>
          <p className="view-sub">
            {article.title} · {article.paragraphs.length} paragraphs ·{' '}
            {existing > 0 ? `${existing} questions already` : 'no questions yet'}
          </p>
        </div>
        <span className={`badge ${busy ? 'badge-busy' : 'badge-muted'}`}>
          {busy ? 'Generating…' : mocked ? 'Test stub endpoint' : 'OpenAI-compatible'}
        </span>
      </header>

      <div className="view-body">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">1 · API configuration</h2>
            <p className="panel-sub">
              {isDesktopApp()
                ? 'The desktop app sends this request for you, so the endpoint does not need to allow browser (CORS) requests. The key is held in this window only — it is never written to disk.'
                : 'The request goes straight from this page to your endpoint. The key is held in this tab only — it is never written to storage and never leaves the browser.'}
            </p>
          </div>
          <div className="panel-body">
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Base URL</span>
                <input
                  type="text"
                  className="input"
                  value={settings.baseUrl}
                  placeholder="https://api.deepseek.com"
                  spellCheck={false}
                  onChange={(event) => onUpdateSettings({ baseUrl: event.target.value })}
                />
                {/* Showing the resolved route turns "404 / no route" into an
                    obvious mistake: the path is built from what was typed. */}
                <span className="field-hint generate-endpoint">
                  POST <code>{buildChatCompletionsUrl(settings.baseUrl) || '—'}</code>
                </span>
              </label>
              <label className="field">
                <span className="field-label">Model</span>
                <input
                  type="text"
                  className="input"
                  value={settings.model}
                  placeholder="deepseek-chat"
                  spellCheck={false}
                  onChange={(event) => onUpdateSettings({ model: event.target.value })}
                />
              </label>
            </div>

            <div className="field generate-mix">
              <div className="generate-mix-head">
                <span className="field-label">Question mix</span>
                {/* The total is derived, never typed: it cannot drift from the
                    per-type counts that the prompt and the check both use. */}
                <span
                  className={`generate-mix-total${mixProblem ? ' is-problem' : ''}`}
                  data-total-questions={requestedTotal}
                >
                  {requestedTotal} question{requestedTotal === 1 ? '' : 's'} in total
                </span>
              </div>

              <div className="generate-mix-grid">
                {TYPE_CHOICES.map((choice) => {
                  const count = countFor(settings.typeCounts, choice.value)
                  return (
                    <label
                      key={choice.value}
                      className={`mix-row${count > 0 ? ' is-on' : ''}`}
                      data-mix-row={choice.value}
                    >
                      <span className="mix-row-main">
                        <span className="mix-row-label">{choice.label}</span>
                        <span className="mix-row-hint">{choice.hint}</span>
                      </span>
                      <span className="mix-row-type">{choice.value}</span>
                      <input
                        type="number"
                        className="input mix-input"
                        min={0}
                        max={MAX_PER_TYPE}
                        value={countDrafts[choice.value]}
                        data-type-count={choice.value}
                        aria-label={`How many ${choice.label} questions`}
                        onChange={(event) => setCount(choice.value, event.target.value)}
                        onBlur={() => commitCount(choice.value)}
                      />
                    </label>
                  )
                })}
              </div>

              <span className="field-hint">
                {mixProblem ? (
                  <span className="generate-mix-problem" data-mix-problem="true">
                    {mixProblem}
                  </span>
                ) : (
                  <>
                    The model is asked for exactly these counts, one group per type; the answer is
                    checked against them and re-requested once if it does not match. A type set to
                    0 is not requested at all.
                  </>
                )}
              </span>
            </div>

            <label className="field">
              <span className="field-label">API key</span>
              <input
                type="password"
                className="input"
                value={apiKey}
                placeholder="sk-…"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setApiKey(event.target.value)}
              />
              <span className="field-hint">
                {isDesktopApp()
                  ? 'Held in this window only — not written to your progress file, cleared when the app closes.'
                  : 'Kept in this tab only — not in localStorage, not in your library, cleared when the tab closes.'}
              </span>
            </label>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">2 · Generate &amp; review</h2>
            <p className="panel-sub">
              The answer is checked twice: structurally (the same rules the manual importer uses)
              and against the question mix above. Nothing is written to your library until you press{' '}
              <em>Save to article</em>.
            </p>
          </div>
          <div className="panel-body">
            {busy && (
              <div className="generate-loading" role="status">
                <span className="generate-spinner" aria-hidden="true" />
                <div>
                  <p className="generate-loading-title">
                    Asking {settings.model || 'the model'} for {requestedTotal} question
                    {requestedTotal === 1 ? '' : 's'}…
                  </p>
                  <p className="generate-loading-sub">
                    {requestedTypes(settings.typeCounts)
                      .map((type) => `${countFor(settings.typeCounts, type)} ${type}`)
                      .join(' · ')}{' '}
                    · {article.paragraphs.length} paragraphs sent to <code>{settings.baseUrl}</code>.
                    This usually takes 10–40 seconds.
                  </p>
                </div>
                <button type="button" className="btn btn-soft btn-sm" onClick={cancel}>
                  <IconStop size={12} />
                  Cancel
                </button>
              </div>
            )}

            {!busy && previewGroups.length === 0 && (
              <div className="empty-state generate-placeholder">
                <span className="empty-state-icon" aria-hidden="true">
                  <IconSparkles size={28} />
                </span>
                <h3 className="empty-state-title">
                  {result?.mismatches.length
                    ? 'The model did not follow your question mix'
                    : failure
                      ? 'No question set to preview'
                      : 'No preview yet'}
                </h3>
                <p className="empty-state-text">
                  {result?.mismatches.length
                    ? 'The answer was well formed, but its type counts are not the ones you asked for. See the deviations below, then generate again or import a JSON set by hand.'
                    : failure
                      ? 'Fix the problem above and generate again, or import a JSON set by hand.'
                      : 'Fill in the endpoint, the mix and the key, then press Generate questions. The returned question groups are rendered here for review before they touch your library.'}
                </p>
              </div>
            )}

            {!busy && previewGroups.length > 0 && (
              <div
                className="generate-preview"
                data-preview="ok"
                data-answers-hidden={showAnswers ? 'false' : 'true'}
              >
                <div className="generate-preview-head">
                  <span className="generate-preview-title">
                    <IconCheck size={14} />
                    Valid question set
                  </span>
                  <span className="generate-mix-ok" data-mix="ok">
                    <IconCheck size={12} />
                    Matches your mix
                  </span>
                  <span className="generate-preview-summary">
                    {result?.summary.groups} group{result?.summary.groups === 1 ? '' : 's'} ·{' '}
                    {result?.summary.questions} question
                    {result?.summary.questions === 1 ? '' : 's'} · {result?.summary.byType.select}{' '}
                    matching · {result?.summary.byType.radio} multiple choice ·{' '}
                    {result?.summary.byType.text} completion
                  </span>
                  {/* The key is hidden by default: checking the wording of a set
                      should not spoil the questions you are about to practise. */}
                  <button
                    type="button"
                    className="btn btn-soft btn-sm generate-answer-toggle"
                    data-answer-toggle="preview"
                    aria-pressed={showAnswers}
                    onClick={() => setShowAnswers((previous) => !previous)}
                  >
                    <IconEye size={12} />
                    {showAnswers ? 'Hide answers' : 'Show answers'}
                  </button>
                </div>

                {!showAnswers && (
                  <p className="generate-preview-note generate-answers-hidden">
                    Answers and locating sentences are hidden so a review cannot spoil the
                    questions. Use <em>Show answers</em> to check the key.
                  </p>
                )}

                {result && result.warnings.length > 0 && (
                  <ul className="generate-warnings">
                    {result.warnings.slice(0, 6).map((issue, index) => (
                      <li key={index}>
                        {issue.path && <code className="import-q-path">{issue.path}</code>}
                        <span>{issue.message}</span>
                      </li>
                    ))}
                    {result.warnings.length > 6 && (
                      <li>…and {result.warnings.length - 6} more.</li>
                    )}
                  </ul>
                )}

                <div className="generate-preview-body">
                  {previewGroups.map((group) => (
                    <section className="generate-group" key={group.id}>
                      <div className="generate-group-head">
                        <span className="generate-group-range">{group.rangeLabel}</span>
                        <span className="generate-group-type">
                          {typeLabel(group.questions[0]?.type ?? 'radio')}
                        </span>
                      </div>
                      <p className="generate-group-instruction">{group.instruction}</p>

                      {group.referenceList && (
                        <div className="ref-list">
                          {group.referenceList.title && (
                            <div className="ref-list-title">{group.referenceList.title}</div>
                          )}
                          <ul>
                            {group.referenceList.items.map((item) => (
                              <li key={item.value}>
                                <span className="ref-key">{item.value}</span>
                                <span className="ref-label">{item.label}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <ol className="generate-question-list">
                        {group.questions.map((question) => (
                          <li className="generate-question" key={question.number}>
                            <span className="generate-question-num">{question.number}</span>
                            <div className="generate-question-main">
                              <p className="generate-question-prompt">
                                {displayPrompt(question.prompt)}
                              </p>
                              {question.options && question.options.length > 0 && (
                                <ul className="generate-options">
                                  {question.options.map((option) => (
                                    <li
                                      key={option.value}
                                      className={
                                        // The green "this is the answer" highlight
                                        // is part of the key, so it waits for the
                                        // toggle like the answer line below.
                                        showAnswers &&
                                        option.value &&
                                        option.value === question.answer
                                          ? 'generate-option is-answer'
                                          : 'generate-option'
                                      }
                                    >
                                      {option.value
                                        ? `${option.value} — ${option.label}`
                                        : option.label}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <p
                                className="generate-answer"
                                data-generate-answer={question.number}
                                hidden={!showAnswers}
                              >
                                Answer: <b>{question.answer}</b>
                                {question.inputHint && (
                                  <span className="generate-input-hint"> · {question.inputHint}</span>
                                )}
                              </p>
                              <p
                                className={`generate-evidence${question.evidence ? '' : ' is-missing'}`}
                                data-generate-evidence={question.number}
                                hidden={!showAnswers}
                              >
                                {question.evidence
                                  ? `“${question.evidence}”`
                                  : 'No locating sentence was supplied for this question.'}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </div>

                <p className="generate-preview-note">
                  Saving replaces this passage's current question set
                  {existing > 0 ? ` (${existing} questions)` : ''} and clears saved answers and
                  marks. Highlights, notes and the time limit are kept.
                </p>
              </div>
            )}

            {/* Structural problems and mix deviations are different failures and
                get different panels: "invalid JSON" would be a lie about a set
                that parsed perfectly but ignored the requested counts. */}
            {!busy && result && !result.ok && result.mismatches.length === 0 && (
              <div className="import-q-errors generate-errors" role="alert">
                <div className="import-q-errors-head">
                  <IconAlert size={15} />
                  The model's answer was rejected by the validator
                  {result.attempts > 1 ? ' on both attempts' : ''}
                </div>
                <ul>
                  {result.errors.slice(0, 8).map((issue, index) => (
                    <li key={index}>
                      {issue.path && <code className="import-q-path">{issue.path}</code>}
                      <span>{issue.message}</span>
                    </li>
                  ))}
                  {result.errors.length > 8 && (
                    <li>…and {result.errors.length - 8} more.</li>
                  )}
                </ul>
              </div>
            )}

            {!busy && result && result.mismatches.length > 0 && (
              <div className="generate-mix-error" role="alert" data-mix="mismatch">
                <div className="generate-mix-error-head">
                  <IconAlert size={15} />
                  The model did not follow your question mix
                  {result.attempts > 1 ? ' (re-requested once, same result)' : ''}
                </div>
                <p className="generate-mix-error-text">
                  The questions were well formed, but the type counts are not the ones you asked
                  for, so nothing can be saved. Generate again, adjust the mix, or import a JSON set
                  by hand.
                </p>
                <table className="generate-mix-table">
                  <thead>
                    <tr>
                      <th scope="col">Question type</th>
                      <th scope="col">Asked</th>
                      <th scope="col">Produced</th>
                      <th scope="col">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.mismatches.map((mismatch) => (
                      <tr key={mismatch.type} data-mismatch={mismatch.type}>
                        <th scope="row">
                          {QUESTION_TYPE_LABELS[mismatch.type]}
                          <span className="mix-row-type">{mismatch.type}</span>
                        </th>
                        <td>{mismatch.requested}</td>
                        <td>{mismatch.actual}</td>
                        <td
                          className={
                            mismatch.direction === 'too-few' ? 'is-short' : 'is-over'
                          }
                        >
                          {mismatch.actual - mismatch.requested > 0 ? '+' : ''}
                          {mismatch.actual - mismatch.requested}
                          {mismatch.direction === 'too-few' ? ' (too few)' : ' (too many)'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!busy && result?.raw && (
              <div className="generate-raw">
                <div className="generate-raw-head">
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => setShowRaw((previous) => !previous)}
                  >
                    {showRaw ? 'Hide raw output' : 'Show raw output'}
                  </button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={copyRaw}>
                    <IconCopy size={12} />
                    Copy
                  </button>
                  <span className="generate-raw-hint">
                    The full reply from the model, for diagnosis{result.attempts > 1 ? ' (last attempt)' : ''}.
                  </span>
                </div>
                {/* Kept in the DOM when collapsed so the text can always be
                    selected, and so tests can read what the model actually
                    returned without a click. */}
                <pre
                  className="generate-raw-body"
                  data-raw="model-output"
                  hidden={!showRaw}
                >
                  {result.raw}
                </pre>
              </div>
            )}
          </div>
        </section>

        <div className="generate-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={runGeneration}
            disabled={busy || !mixUsable}
            title={mixProblem ?? undefined}
          >
            <IconSparkles size={14} />
            {busy ? 'Generating…' : previewGroups.length > 0 ? 'Generate again' : 'Generate questions'}
          </button>
          <button
            type="button"
            className="btn btn-soft"
            onClick={onImportQuestions}
            disabled={busy}
          >
            <IconFileText size={14} />
            Paste JSON instead
          </button>
          <button
            type="button"
            className="btn btn-primary generate-save"
            onClick={save}
            disabled={previewGroups.length === 0}
            title={
              previewGroups.length === 0
                ? 'Generate a question set that matches your mix first'
                : `Write ${previewCount} questions to this article`
            }
          >
            <IconCheck size={14} />
            Save to article
          </button>
          {previewGroups.length > 0 && (
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => {
                setResult(null)
                setFailure(null)
                setShowAnswers(false)
                setNotice('Preview discarded. The generated set was not saved.')
              }}
            >
              Discard
            </button>
          )}
        </div>

        {failure && (
          <p className="generate-notice generate-notice-error" role="alert">
            <IconAlert size={14} />
            {failure}
          </p>
        )}

        {notice && (
          <p className="generate-notice" role="status">
            <IconAlert size={14} />
            {notice}
          </p>
        )}

        {mocked && (
          <p className="generate-mock-note">
            Mock endpoint active (<code>?llmMock=…</code>) — requests never leave this page. Used by
            the automated end-to-end test.
          </p>
        )}
      </div>
    </div>
  )
}
