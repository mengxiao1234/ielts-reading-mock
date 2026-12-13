import { useEffect, useMemo, useState } from 'react'
import type {
  AppSettings,
  HistoryRecord,
  QuestionScope,
  QuestionType,
  StoredArticle,
} from '../types'
import {
  bestAccuracy,
  countQuestions,
  filterGroupsByScope,
  normalizeQuestionScope,
  questionCount,
  questionScopeOptions,
  questionTypesPresent,
} from '../lib/library'
import { formatDateTime } from '../lib/format'
import {
  IconAlert,
  IconArrowLeft,
  IconEye,
  IconFileText,
  IconPlay,
  IconPlus,
  IconSparkles,
  IconTarget,
  IconTrophy,
} from './Icons'

interface PrepViewProps {
  article: StoredArticle
  settings: AppSettings
  history: HistoryRecord[]
  onUpdateArticle: (id: string, patch: Partial<StoredArticle>) => void
  /** Enter the timed exam interface. */
  onBegin: () => void
  onBack: () => void
  /** Leave for the main menu and open the import dialog. */
  onImportArticle: () => void
  /** Open the manual JSON question importer for this article. */
  onImportQuestions: () => void
  /** Open the question-generation shell. */
  onGenerate: () => void
  /** Open the untimed read-and-annotate view. */
  onReadOnly: () => void
}

const TIME_PRESETS = [15, 20, 25, 30]

/**
 * Pre-game lobby ("prepare" step).
 *
 * START on the main menu lands here rather than in the exam, so the candidate
 * can see what they are about to practise, adjust the time limit and pick which
 * question set to drill, and is told clearly when a passage has no questions
 * yet. Begin Test is the only way into the timed interface.
 */
export default function PrepView({
  article,
  settings,
  history,
  onUpdateArticle,
  onBegin,
  onBack,
  onImportArticle,
  onImportQuestions,
  onGenerate,
  onReadOnly,
}: PrepViewProps) {
  /**
   * Which question types are checked. The stored scope is a list; an empty
   * list means "all questions", which is also the state before anything has
   * been chosen, so the lobby never needs an explicit "all" flag.
   */
  const scope = useMemo(
    () => normalizeQuestionScope(article.questionScope),
    [article.questionScope],
  )
  const options = useMemo(() => questionScopeOptions(article.groups), [article.groups])
  /** Every type this passage actually has, in first-seen order. */
  const presentTypes = useMemo(() => questionTypesPresent(article.groups), [article.groups])
  const typeOptions = useMemo(
    () => options.filter((option) => option.value !== 'all'),
    [options],
  )
  const allOption = options.find((option) => option.value === 'all') ?? null
  const scopedGroups = useMemo(
    () => filterGroupsByScope(article.groups, scope),
    [article.groups, scope],
  )

  // Stored types the passage no longer contains are ignored by the filter and
  // by the checkboxes alike, so the visible selection cannot lie. (Importing a
  // new question set prunes them properly; this is the belt-and-braces read.)
  const checkedTypes = useMemo(
    () => scope.filter((type) => presentTypes.includes(type)),
    [scope, presentTypes],
  )
  const allChecked = presentTypes.length > 0 && checkedTypes.length === presentTypes.length
  const nothingChecked = checkedTypes.length === 0

  const scopeCount = countQuestions(scopedGroups)
  const totalQuestions = questionCount(article)
  const minutes = Math.round(article.durationSec / 60)

  const [minutesDraft, setMinutesDraft] = useState(() => String(Math.round(article.durationSec / 60)))
  // Re-seed the field when a different article is prepared.
  useEffect(() => {
    setMinutesDraft(String(Math.round(article.durationSec / 60)))
  }, [article.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const attempts = useMemo(
    () => history.filter((record) => record.articleId === article.id),
    [history, article.id],
  )
  const lastAttempt = attempts[0] ?? null

  const hasQuestions = scopeCount > 0
  const noQuestionsAtAll = totalQuestions === 0

  const applyMinutes = (value: number) => {
    const clamped = Math.min(180, Math.max(1, Math.round(value)))
    setMinutesDraft(String(clamped))
    if (clamped * 60 !== article.durationSec) {
      onUpdateArticle(article.id, { durationSec: clamped * 60 })
    }
  }

  /** Commit as soon as the typed value is usable, so the field never fights back. */
  const handleMinutesChange = (value: string) => {
    setMinutesDraft(value)
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 180) {
      const next = Math.round(parsed) * 60
      if (next !== article.durationSec) onUpdateArticle(article.id, { durationSec: next })
    }
  }

  /**
   * Commit a selection. Types are stored exactly as checked; an empty list is
   * the whole set, so "check nothing" and "check everything" both practise
   * every question while staying distinguishable in the picker.
   */
  const setScope = (types: QuestionScope) => {
    onUpdateArticle(article.id, { questionScope: types })
  }

  const toggleType = (type: QuestionType) => {
    const next = checkedTypes.includes(type)
      ? checkedTypes.filter((existing) => existing !== type)
      : presentTypes.filter((existing) => existing === type || checkedTypes.includes(existing))
    setScope(next)
  }

  /** The All shortcut: check every type, or clear the selection. */
  const toggleAll = () => setScope(allChecked ? [] : presentTypes)

  return (
    <div className="view view-prep view-enter">
      <div className="prep-inner">
        {/* `view-header` is the shared marker every screen uses for its top
            action row; `.btn-menu` is always the route back to the main menu. */}
        <div className="prep-topbar view-header">
          <button type="button" className="btn btn-menu" onClick={onBack}>
            <IconArrowLeft size={14} />
            Menu
          </button>
          <span className="prep-step">Prepare · nothing is timed yet</span>
        </div>

        <header className="prep-head">
          <span className="prep-eyebrow">{article.partLabel}</span>
          <h1 className="prep-title">{article.title}</h1>
          {article.subtitle && <p className="prep-sub">{article.subtitle}</p>}
        </header>

        <div className="prep-cols">
          <section className="prep-panel" aria-label="Passage overview">
            <h2 className="prep-panel-title">
              <IconFileText size={15} />
              Passage overview
            </h2>
            <dl className="prep-stats">
              <div className="prep-stat">
                <dt>Paragraphs</dt>
                <dd>{article.paragraphs.length}</dd>
              </div>
              <div className="prep-stat">
                <dt>Questions available</dt>
                <dd>{totalQuestions > 0 ? totalQuestions : 'None yet'}</dd>
              </div>
              <div className="prep-stat">
                <dt>In this attempt</dt>
                <dd className="prep-stat-strong">{hasQuestions ? String(scopeCount) : '—'}</dd>
              </div>
              <div className="prep-stat">
                <dt>Time limit</dt>
                <dd className="prep-stat-strong">{minutes} min</dd>
              </div>
              <div className="prep-stat">
                <dt>Last attempt</dt>
                <dd>
                  {lastAttempt
                    ? `${lastAttempt.correct}/${lastAttempt.total} · ${lastAttempt.accuracy}%`
                    : 'No attempts yet'}
                </dd>
              </div>
              {attempts.length > 0 && (
                <div className="prep-stat">
                  <dt>Best accuracy</dt>
                  <dd>{bestAccuracy(attempts)}%</dd>
                </div>
              )}
            </dl>
            {lastAttempt && (
              <p className="prep-hint">
                Last recorded {formatDateTime(lastAttempt.recordedAt)} · {attempts.length} attempt
                {attempts.length === 1 ? '' : 's'} on this passage.
              </p>
            )}
          </section>

          <section className="prep-panel" aria-label="Test settings">
            <h2 className="prep-panel-title">
              <IconTarget size={15} />
              Test settings
            </h2>

            <div className="prep-field">
              <label className="prep-field-label" htmlFor="prep-minutes">
                Time limit (minutes)
              </label>
              <div className="prep-field-row">
                <input
                  id="prep-minutes"
                  type="number"
                  className="prep-input"
                  min={1}
                  max={180}
                  value={minutesDraft}
                  onChange={(event) => handleMinutesChange(event.target.value)}
                  onBlur={() => applyMinutes(Number(minutesDraft) || minutes)}
                />
                <div className="prep-presets">
                  {TIME_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`prep-preset${minutes === preset ? ' is-active' : ''}`}
                      onClick={() => applyMinutes(preset)}
                      aria-pressed={minutes === preset}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <p className="prep-hint">
                Saved for this passage and used as its countdown. Default for new imports:{' '}
                {settings.defaultDurationMin} min
                {minutes !== settings.defaultDurationMin && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="prep-link"
                      onClick={() => applyMinutes(settings.defaultDurationMin)}
                    >
                      reset
                    </button>
                  </>
                )}
              </p>
            </div>

            <div className="prep-field">
              <div className="prep-scope-head">
                <span className="prep-field-label">Questions to practise</span>
                {options.length > 0 && (
                  <span
                    className="prep-scope-summary"
                    data-scope-count={scopeCount}
                    data-scope-total={totalQuestions}
                  >
                    <b>{scopeCount}</b>
                    {` of ${totalQuestions} question${totalQuestions === 1 ? '' : 's'} selected`}
                  </span>
                )}
              </div>
              {options.length === 0 ? (
                <p className="prep-hint">No question types available for this passage yet.</p>
              ) : (
                <>
                  <div className="prep-scope-tools">
                    <button
                      type="button"
                      className={`prep-scope-all${allChecked ? ' is-active' : ''}`}
                      data-scope-all={allChecked ? 'on' : 'off'}
                      aria-pressed={allChecked}
                      onClick={toggleAll}
                      title={
                        allChecked
                          ? 'Uncheck every type — an empty selection still practises the whole set'
                          : 'Check every question type'
                      }
                    >
                      {allChecked ? 'Clear all' : 'All questions'}
                    </button>
                    {allOption && (
                      <span className="prep-scope-total">
                        {allOption.count} · {allOption.rangeLabel}
                      </span>
                    )}
                  </div>

                  <div
                    className="prep-scope"
                    role="group"
                    aria-label="Questions to practise"
                    aria-describedby="prep-scope-hint"
                  >
                    {typeOptions.map((option) => {
                      const type = option.value as QuestionType
                      const checked = checkedTypes.includes(type)
                      return (
                        <label
                          key={option.value}
                          className={`prep-scope-option${checked ? ' is-active' : ''}`}
                          data-scope={type}
                        >
                          <input
                            type="checkbox"
                            className="prep-scope-input"
                            checked={checked}
                            data-scope-input={type}
                            onChange={() => toggleType(type)}
                          />
                          <span className="prep-scope-check" aria-hidden="true" />
                          <span className="prep-scope-label">{option.label}</span>
                          <span className="prep-scope-count">
                            {option.count} · {option.rangeLabel}
                          </span>
                        </label>
                      )
                    })}
                  </div>

                  <p className="prep-hint" id="prep-scope-hint">
                    {nothingChecked
                      ? `Nothing is checked, so every question (${totalQuestions}) is included. Check one or more types to practise a combination, e.g. completion + true/false.`
                      : 'Begin Test includes the checked types only. Check several to combine them.'}
                  </p>
                </>
              )}
            </div>
          </section>
        </div>

        {!hasQuestions && (
          <div className="prep-warning">
            <div className="prep-warning-head">
              <IconAlert size={17} />
              {noQuestionsAtAll ? 'No questions yet' : 'No questions of the selected types'}
            </div>
            <p className="prep-warning-text">
              {noQuestionsAtAll
                ? `“${article.title}” is in your library with ${article.paragraphs.length} paragraphs, but it has no question set. Import one from JSON, generate one, or just read the passage.`
                : `This passage has ${totalQuestions} questions, but none of the types you selected. Pick a different combination above, or use All questions.`}
            </p>
            <div className="prep-warning-actions">
              <button type="button" className="btn btn-primary" onClick={onImportQuestions}>
                <IconPlus size={14} />
                Import questions
              </button>
              <button type="button" className="btn btn-light" onClick={onGenerate}>
                <IconSparkles size={14} />
                Generate questions
              </button>
              <button type="button" className="btn btn-light" onClick={onReadOnly}>
                <IconEye size={14} />
                Read passage only
              </button>
              <button type="button" className="btn btn-toggle" onClick={onImportArticle}>
                <IconFileText size={14} />
                Import an article
              </button>
            </div>
            <p className="prep-warning-note">
              Begin Test unlocks as soon as this passage has questions.
            </p>
          </div>
        )}

        <div className="prep-actions">
          <button
            type="button"
            className="action-primary prep-begin"
            onClick={onBegin}
            disabled={!hasQuestions}
            title={hasQuestions ? 'Start the timed test' : 'This passage has no questions yet'}
          >
            <span className="action-primary-icon" aria-hidden="true">
              <IconPlay size={22} />
            </span>
            <span className="action-primary-label">Begin Test</span>
          </button>
          <p className="prep-begin-hint">
            {hasQuestions
              ? `${scopeCount} question${scopeCount === 1 ? '' : 's'} · ${minutes} minutes · the clock starts when you begin`
              : 'Begin Test is disabled until this passage has questions.'}
          </p>
          {attempts.length > 0 && (
            <p className="prep-begin-hint prep-begin-last">
              <IconTrophy size={13} /> Best so far on this passage: {bestAccuracy(attempts)}%
            </p>
          )}

          {/* With questions present the warning card is gone, so the secondary
              routes live here instead. */}
          {hasQuestions && (
            <div className="prep-secondary">
              <button type="button" className="btn btn-toggle" onClick={onReadOnly}>
                <IconEye size={14} />
                Read passage only
              </button>
              <button type="button" className="btn btn-toggle" onClick={onImportQuestions}>
                <IconPlus size={14} />
                Import questions
              </button>
              <button type="button" className="btn btn-toggle" onClick={onGenerate}>
                <IconSparkles size={14} />
                Generate questions
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
