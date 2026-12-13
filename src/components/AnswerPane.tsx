import type { AnswerMap, MarkMap, Question, QuestionGroup } from '../types'
import AnswerSelect from './AnswerSelect'
import { IconFlag } from './Icons'

interface AnswerPaneProps {
  passageLabel: string
  groups: QuestionGroup[]
  answers: AnswerMap
  marked: MarkMap
  current: number
  scrollRef: React.RefObject<HTMLDivElement>
  onAnswer: (questionNumber: number, value: string) => void
  onToggleMark: (questionNumber: number) => void
  onActivate: (questionNumber: number) => void
  registerRef: (questionNumber: number, el: HTMLElement | null) => void
  onScroll: () => void
}

/**
 * The answer side of the exam interface.
 *
 * ANSWER-KEY DISCIPLINE: nothing here may read `question.answer` or
 * `question.evidence`. The candidate is practising, so the practice screen must
 * not reveal, hint at or rank the correct option — no `is-answer` class, no
 * `data-answer` attribute, no explanation text. The key only ever appears on a
 * result screen after submission (which does not exist yet), and
 * `scripts/ui-test.mjs` ("practice screen: the answer key is never exposed")
 * asserts that a question set whose answers are unique tokens leaves no trace
 * in this DOM. Rendering the key here would fail that test on purpose.
 */
export default function AnswerPane({
  passageLabel,
  groups,
  answers,
  marked,
  current,
  scrollRef,
  onAnswer,
  onToggleMark,
  onActivate,
  registerRef,
  onScroll,
}: AnswerPaneProps) {
  /**
   * Completion items are authored as one string containing `{{blank}}`.
   * Only a single blank per question is supported today, matching the way the
   * data model stores one answer per question.
   */
  const renderPrompt = (question: Question) => {
    const value = answers[question.number] ?? ''
    if (question.type !== 'text' || !question.prompt.includes('{{blank}}')) {
      return <span className="prompt-text">{question.prompt}</span>
    }
    const parts = question.prompt.split('{{blank}}')
    return (
      <span className="prompt-text">
        {parts[0]}
        <input
          type="text"
          className="blank-input"
          value={value}
          placeholder={question.inputHint ?? 'your answer'}
          aria-label={`Answer for question ${question.number}`}
          onChange={(event) => onAnswer(question.number, event.target.value)}
        />
        {parts.slice(1).join(' ')}
      </span>
    )
  }

  const renderControl = (question: Question) => {
    if (question.type === 'radio' && question.options) {
      return (
        <div className="options" role="radiogroup" aria-label={`Question ${question.number}`}>
          {question.options.map((option) => {
            const selected = answers[question.number] === option.value
            return (
              <label key={option.value} className={`option${selected ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name={question.id}
                  value={option.value}
                  checked={selected}
                  onChange={() => onAnswer(question.number, option.value)}
                />
                <span className="option-label">{option.label}</span>
              </label>
            )
          })}
        </div>
      )
    }

    if (question.type === 'select' && question.options) {
      return (
        <AnswerSelect
          options={question.options}
          value={answers[question.number] ?? ''}
          ariaLabel={`Answer for question ${question.number}`}
          onChange={(value) => onAnswer(question.number, value)}
        />
      )
    }

    if (question.type === 'text' && !question.prompt.includes('{{blank}}')) {
      return (
        <input
          type="text"
          className="blank-input blank-input-block"
          value={answers[question.number] ?? ''}
          placeholder={question.inputHint ?? 'your answer'}
          aria-label={`Answer for question ${question.number}`}
          onChange={(event) => onAnswer(question.number, event.target.value)}
        />
      )
    }

    return null
  }

  const renderQuestion = (question: Question) => (
    <article
      key={question.number}
      id={`question-${question.number}`}
      data-question={question.number}
      ref={(el) => registerRef(question.number, el)}
      className={[
        'question',
        current === question.number ? 'is-current' : '',
        marked[question.number] ? 'is-marked' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onMouseDown={() => onActivate(question.number)}
    >
      <span className="qnum-badge" aria-hidden="true">
        {question.number}
      </span>
      <div className="question-content">
        <div className="question-prompt">{renderPrompt(question)}</div>
        {renderControl(question)}
      </div>
      <button
        type="button"
        className={`qflag${marked[question.number] ? ' is-on' : ''}`}
        aria-pressed={Boolean(marked[question.number])}
        onClick={() => onToggleMark(question.number)}
        title={marked[question.number] ? 'Remove mark' : 'Mark for review'}
      >
        <IconFlag size={14} />
        <span className="sr-only">
          {marked[question.number] ? 'Remove mark from' : 'Mark'} question {question.number}
        </span>
      </button>
    </article>
  )

  const hasQuestions = groups.length > 0

  return (
    <section className="pane pane-answers" aria-label="Questions">
      <div className="pane-head pane-head-answers">
        <span className="part-label">{passageLabel}</span>
        <span className="answers-hint">
          {hasQuestions
            ? 'Answer all questions. Your answers are saved automatically.'
            : 'This passage has no question set yet.'}
        </span>
      </div>

      <div className="pane-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="answers-body">
          {hasQuestions ? (
            <>
              {groups.map((group) => (
                <section className="qgroup" key={group.id}>
                  <div className="qgroup-head">
                    <h2 className="qgroup-range">{group.rangeLabel}</h2>
                    <p className="qgroup-instruction">{group.instruction}</p>
                  </div>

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

                  <div className="qgroup-body">{group.questions.map(renderQuestion)}</div>
                </section>
              ))}
              <p className="answers-end">End of questions</p>
            </>
          ) : (
            <div className="answers-empty">
              <h2 className="answers-empty-title">No questions yet</h2>
              <p className="answers-empty-text">
                This passage is in your library, but its question set has not been generated. You
                can still read it on the left and mark it up exactly as in the real test.
              </p>
              <ul className="answers-empty-list">
                <li>Highlight, underline and add notes to the passage</li>
                <li>Work against the countdown clock</li>
                <li>Questions are generated in a later stage</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
