import type { AnswerMap, MarkMap, Question } from '../types'
import { IconCheck, IconChevronLeft, IconChevronRight, IconEye, IconFlag } from './Icons'

interface QuestionNavigatorProps {
  questions: Question[]
  answers: AnswerMap
  marked: MarkMap
  current: number
  reviewMode: boolean
  answeredCount: number
  markedCount: number
  onJump: (questionNumber: number) => void
  onToggleMark: (questionNumber: number) => void
  onToggleReview: () => void
  /** Hand the paper in; the exam view asks for confirmation first. */
  onSubmit: () => void
}

/**
 * Bottom navigator strip, matching the computer-delivered test: a row of
 * question numbers with answered / marked states, plus Mark and Review.
 */
export default function QuestionNavigator({
  questions,
  answers,
  marked,
  current,
  reviewMode,
  answeredCount,
  markedCount,
  onJump,
  onToggleMark,
  onToggleReview,
  onSubmit,
}: QuestionNavigatorProps) {
  const first = questions[0]?.number ?? 1
  const last = questions[questions.length - 1]?.number ?? 1
  const hasQuestions = questions.length > 0

  return (
    <footer className="navigator">
      <div className="nav-left">
        <div className="nav-title">Questions</div>
        <div className="nav-counts">
          {hasQuestions ? (
            <>
              <span>
                <b>{answeredCount}</b> of {questions.length} answered
              </span>
              <span className="nav-marked-count">
                <b>{markedCount}</b> marked
              </span>
            </>
          ) : (
            <span className="nav-empty">No question set for this passage</span>
          )}
        </div>
        {hasQuestions && (
          <ul className="nav-legend">
            <li>
              <span className="legend-chip legend-answered" aria-hidden="true" /> Answered
            </li>
            <li>
              <span className="legend-chip legend-marked" aria-hidden="true" /> Marked
            </li>
            {reviewMode && (
              <li>
                <span className="legend-chip legend-review" aria-hidden="true" /> Needs review
              </li>
            )}
          </ul>
        )}
      </div>

      <div className="nav-strip-wrap">
        <div
          className="qstrip"
          data-review={reviewMode}
          role="group"
          aria-label="Question navigation"
        >
          {questions.map((question) => {
            const answered = Boolean(answers[question.number])
            const isMarked = Boolean(marked[question.number])
            const isCurrent = current === question.number
            const title = [
              `Question ${question.number}`,
              answered ? 'answered' : 'not answered',
              isMarked ? 'marked for review' : null,
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <button
                key={question.number}
                type="button"
                className="qnum-btn"
                data-answered={answered}
                data-marked={isMarked}
                data-current={isCurrent}
                data-review={reviewMode}
                onClick={() => onJump(question.number)}
                title={title}
                aria-label={title}
                aria-current={isCurrent ? 'true' : undefined}
              >
                {question.number}
              </button>
            )
          })}
        </div>
      </div>

      <div className="nav-right">
        <button
          type="button"
          className={`btn btn-toggle${reviewMode ? ' is-on' : ''}`}
          aria-pressed={reviewMode}
          onClick={onToggleReview}
          disabled={!hasQuestions}
          title="Show which questions still need attention"
        >
          <IconEye size={14} />
          Review
        </button>
        <button
          type="button"
          className={`btn btn-toggle${marked[current] ? ' is-on' : ''}`}
          aria-pressed={Boolean(marked[current])}
          onClick={() => onToggleMark(current)}
          disabled={!hasQuestions}
          title="Mark this question for review"
        >
          <IconFlag size={14} />
          Mark
        </button>
        <span className="nav-sep" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-ghost-light"
          onClick={() => onJump(Math.max(first, current - 1))}
          disabled={!hasQuestions || current <= first}
        >
          <IconChevronLeft size={14} />
          Back
        </button>
        <button
          type="button"
          className="btn btn-light"
          onClick={() => onJump(Math.min(last, current + 1))}
          disabled={!hasQuestions || current >= last}
        >
          Next
          <IconChevronRight size={14} />
        </button>
        {/* Handing the paper in is the one irreversible action, so it sits
            apart from the navigation buttons and is confirmed in ExamView. */}
        <button
          type="button"
          className="btn nav-submit"
          onClick={onSubmit}
          disabled={!hasQuestions}
          data-submit="paper"
          title="Finish this attempt and see your score"
        >
          <IconCheck size={14} />
          Submit
        </button>
      </div>
    </footer>
  )
}
