import { useMemo, useState } from 'react'
import type { GradedQuestion, Submission } from '../types'
import { QUESTION_TYPE_LABELS } from '../lib/library'
import { explanationFor, verdictLabel } from '../lib/grading'
import { displayPrompt, formatDateTime, formatDuration } from '../lib/format'
import {
  IconArrowLeft,
  IconCheck,
  IconEye,
  IconHome,
  IconPlay,
  IconTrophy,
} from './Icons'

interface ResultViewProps {
  submission: Submission
  /** Back to the pre-game lobby. The caller discards this attempt's answers. */
  onBackToPrep: () => void
  /** Start a fresh, re-timed attempt on the same passage. */
  onRetry: () => void
  /** Leave for the main menu. */
  onExit: () => void
}

/** "3 / 5" plus the percentage, in the same shape the history log uses. */
function scoreText(correct: number, total: number): string {
  return `${correct} / ${total}`
}

/**
 * The marked paper.
 *
 * This is the only screen allowed to show `question.answer`, `evidence` and
 * `explanation`: the candidate has handed the paper in, so the key is no longer
 * a spoiler — it is the point of the screen. The practice view keeps its own
 * "never render the key" guarantee (asserted in scripts/ui-test.mjs), and the
 * two are deliberately separate components so neither can leak into the other.
 */
export default function ResultView({
  submission,
  onBackToPrep,
  onRetry,
  onExit,
}: ResultViewProps) {
  const { result } = submission
  const [open, setOpen] = useState<number[]>([])

  /** Questions whose explanation panel is open, as a set for cheap lookup. */
  const openSet = useMemo(() => new Set(open), [open])
  const toggle = (number: number) =>
    setOpen((previous) =>
      previous.includes(number) ? previous.filter((n) => n !== number) : [...previous, number],
    )

  const accuracyTone =
    result.accuracy >= 70 ? ' is-good' : result.accuracy >= 50 ? ' is-mid' : ' is-low'

  return (
    <div className="view view-page view-result view-enter">
      <header className="view-header">
        <button type="button" className="btn btn-soft" onClick={onBackToPrep}>
          <IconArrowLeft size={14} />
          Prepare
        </button>
        <button type="button" className="btn btn-menu" onClick={onExit}>
          <IconHome size={14} />
          Menu
        </button>
        <div className="view-header-main">
          <h1 className="view-title">Result</h1>
          <p className="view-sub">
            {submission.articleTitle} · {submission.partLabel} · submitted{' '}
            {formatDateTime(submission.submittedAt)}
          </p>
        </div>
        <span className={`badge result-badge${accuracyTone}`}>
          {result.correct} / {result.total}
        </span>
      </header>

      <div className="view-body">
        {submission.timedOut && (
          <div className="result-timeup" data-result-timeup="true">
            <strong>Time was up.</strong> The countdown reached zero, so the paper was handed in
            automatically with the answers you had at that moment.
          </div>
        )}

        <div className="stat-grid result-stats">
          <div className="stat-card result-score-card">
            <span className="stat-value" data-result-score>
              {scoreText(result.correct, result.total)}
            </span>
            <span className="stat-label">Correct answers</span>
          </div>
          <div className="stat-card">
            <span className={`stat-value result-accuracy${accuracyTone}`} data-result-accuracy>
              {result.accuracy}%
            </span>
            <span className="stat-label">Accuracy</span>
          </div>
          <div className="stat-card">
            <span className="stat-value" data-result-duration>
              {formatDuration(submission.durationSec)}
            </span>
            <span className="stat-label">Time used</span>
          </div>
          <div className="stat-card">
            <span className="stat-value" data-result-blank>
              {result.blank}
            </span>
            <span className="stat-label">Not answered</span>
          </div>
        </div>

        <div className="panel result-summary">
          <div className="panel-head">
            <h2 className="panel-title">
              <IconTrophy size={15} /> How the paper was marked
            </h2>
            <p className="panel-sub">
              {result.answered} of {result.total} questions were answered; the {result.blank} left
              blank {result.blank === 1 ? 'was' : 'were'} counted as wrong, exactly as in the real
              test. Completion answers ignore capitalisation and extra spaces — nothing else is
              forgiven.
            </p>
          </div>

          <ul className="result-type-list" aria-label="Score by question type">
            {result.sections.map((section) => (
              <li className="result-type-row" key={section.type} data-result-type={section.type}>
                <span className="result-type-name">
                  {section.label}
                  <span className="mix-row-type">{section.type}</span>
                </span>
                <span className="result-type-bar" aria-hidden="true">
                  <span
                    className="result-type-fill"
                    style={{
                      width: section.total > 0
                        ? `${Math.round((section.correct / section.total) * 100)}%`
                        : '0%',
                    }}
                  />
                </span>
                <span className="result-type-score" data-result-type-score={section.type}>
                  {section.correct} / {section.total}
                </span>
              </li>
            ))}
            <li className="result-type-row result-type-total">
              <span className="result-type-name">All questions</span>
              <span className="result-type-bar" aria-hidden="true">
                <span
                  className="result-type-fill"
                  style={{ width: `${Math.round(result.accuracy)}%` }}
                />
              </span>
              <span className="result-type-score" data-result-type-score="all">
                {scoreText(result.correct, result.total)}
              </span>
            </li>
          </ul>
        </div>

        {result.sections.map((section) => (
          <section
            className="panel result-section"
            key={section.type}
            data-result-section={section.type}
            aria-label={`${section.label} questions`}
          >
            <div className="panel-head result-section-head">
              <h2 className="panel-title">
                {QUESTION_TYPE_LABELS[section.type]}
                <span className="mix-row-type">{section.type}</span>
              </h2>
              <span className="result-section-score">
                <IconCheck size={13} /> {section.correct} / {section.total} correct
              </span>
            </div>

            <ol className="result-questions">
              {section.questions.map((question) => (
                <ResultQuestion
                  key={question.number}
                  question={question}
                  open={openSet.has(question.number)}
                  onToggle={() => toggle(question.number)}
                />
              ))}
            </ol>
          </section>
        ))}

        <div className="result-actions">
          <button type="button" className="btn btn-primary result-retry" onClick={onRetry}>
            <IconPlay size={14} />
            Try again
          </button>
          <button type="button" className="btn btn-soft" onClick={onBackToPrep}>
            <IconArrowLeft size={14} />
            Back to prepare
          </button>
          <p className="result-actions-note">
            Both paths discard this attempt's saved answers, so the next attempt on this passage
            starts from a clean paper. The record you just made stays in History.
          </p>
        </div>
      </div>
    </div>
  )
}

interface ResultQuestionProps {
  question: GradedQuestion
  open: boolean
  onToggle: () => void
}

/** One marked question: the two answers side by side, then the working. */
function ResultQuestion({ question, open, onToggle }: ResultQuestionProps) {
  const detailId = `result-detail-${question.number}`
  return (
    <li
      className={`result-q is-${question.verdict}`}
      data-result-question={question.number}
      data-verdict={question.verdict}
    >
      <span className="result-q-num" aria-hidden="true">
        {question.number}
      </span>

      <div className="result-q-main">
        <p className="result-q-prompt">{displayPrompt(question.prompt)}</p>

        <div className="result-q-answers">
          <span className="result-q-given">
            Your answer: <b data-result-given={question.number}>{question.given || '—'}</b>
          </span>
          <span className="result-q-expected">
            Correct answer: <b data-result-answer={question.number}>{question.answer}</b>
          </span>
          <span
            className={`result-chip is-${question.verdict}`}
            data-result-verdict={question.number}
          >
            {verdictLabel(question.verdict)}
          </span>
        </div>

        <button
          type="button"
          className="result-q-toggle"
          aria-expanded={open}
          aria-controls={detailId}
          data-result-toggle={question.number}
          onClick={onToggle}
        >
          <IconEye size={13} />
          {open ? 'Hide explanation' : 'Show explanation'}
        </button>

        {open && (
          <div className="result-q-detail" id={detailId} data-result-detail={question.number}>
            {question.evidence ? (
              <p className="result-q-evidence" data-result-evidence={question.number}>
                “{question.evidence}”
              </p>
            ) : (
              <p className="result-q-evidence is-missing">
                No locating sentence was supplied for this question.
              </p>
            )}
            <p className="result-q-explanation" data-result-explanation={question.number}>
              {explanationFor(question)}
            </p>
          </div>
        )}
      </div>
    </li>
  )
}
