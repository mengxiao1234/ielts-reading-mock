import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AnswerMap,
  AppSettings,
  Exam,
  MarkMap,
  ParagraphLabelStyle,
  Submission,
} from '../types'
import TopBar from './TopBar'
import PassagePane from './PassagePane'
import AnswerPane from './AnswerPane'
import QuestionNavigator from './QuestionNavigator'
import ConfirmDialog from './ConfirmDialog'
import { useExamTimer } from '../hooks/useExamTimer'
import { usePersistentState } from '../hooks/usePersistentState'
import { useAnnotations } from '../hooks/useAnnotations'
import { gradeAttempt } from '../lib/grading'

interface ExamViewProps {
  exam: Exam
  settings: AppSettings
  /** Return to the main menu. */
  onExit: () => void
  /** Called once when the article is opened, to update "last practised". */
  onPracticed: (articleId: string) => void
  /**
   * Hand the paper in. Called when the candidate confirms Submit, or when the
   * countdown reaches zero (the paper is then marked with what it has).
   */
  onSubmit: (submission: Submission) => void
}

const MIN_RATIO = 0.25
const MAX_RATIO = 0.75

/**
 * The computer-delivered exam interface: passage on the left, questions on the
 * right, countdown above and the question navigator below.
 *
 * Candidate state is keyed by `exam.id`, which is the article id, so progress
 * follows the article rather than the session.
 */
export default function ExamView({
  exam,
  settings,
  onExit,
  onPracticed,
  onSubmit,
}: ExamViewProps) {
  const questions = useMemo(() => exam.groups.flatMap((group) => group.questions), [exam])
  const questionNumbers = useMemo(
    () => new Set(questions.map((question) => question.number)),
    [questions],
  )

  /* ---------------- persisted candidate state ---------------- */

  const [answers, setAnswers] = usePersistentState<AnswerMap>(`${exam.id}:answers`, {})
  const [marked, setMarked] = usePersistentState<MarkMap>(`${exam.id}:marked`, {})
  const [labelStyle, setLabelStyle] = usePersistentState<ParagraphLabelStyle>(
    `${exam.id}:labelStyle`,
    settings.defaultLabelStyle,
  )
  const [fontScale, setFontScale] = usePersistentState<number>(
    `${exam.id}:fontScale`,
    settings.defaultFontScale,
  )
  const [splitRatio, setSplitRatio] = usePersistentState<number>(`${exam.id}:splitRatio`, 0.5)
  const marks = useAnnotations(`${exam.id}:annotations`)

  const [current, setCurrent] = useState(questions[0]?.number ?? 1)
  const [reviewMode, setReviewMode] = useState(false)
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false)

  /** Wall-clock start of the attempt, for the "time used" on the report. */
  const startedAtRef = useRef(Date.now())
  /**
   * Handing in must happen exactly once: a click and the clock can both fire,
   * and the second must not write a second history record.
   */
  const submittedRef = useRef(false)

  const submit = useCallback(
    (timedOut: boolean) => {
      if (submittedRef.current) return
      submittedRef.current = true
      onSubmit({
        articleId: exam.id,
        articleTitle: exam.passage.title,
        partLabel: exam.passage.partLabel,
        result: gradeAttempt(exam.groups, answers),
        durationSec: Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)),
        timedOut,
        submittedAt: Date.now(),
      })
    },
    [answers, exam, onSubmit],
  )

  // The clock running out hands the paper in with whatever is on it — the real
  // test does not let a candidate keep writing after time is called.
  const timer = useExamTimer(exam.durationSec, () => submit(true))

  // Record the visit once per article, not on every re-render.
  const practicedRef = useRef<string | null>(null)
  useEffect(() => {
    if (practicedRef.current === exam.id) return
    practicedRef.current = exam.id
    onPracticed(exam.id)
  }, [exam.id, onPracticed])

  /* ---------------- question navigation ---------------- */

  const questionRefs = useRef(new Map<number, HTMLElement>())
  const answerScrollRef = useRef<HTMLDivElement>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)
  /**
   * A jump scrolls the pane itself, which fires a scroll event. That event must
   * not be mistaken for the candidate scrolling and re-derive the current
   * question — otherwise clicking question 9 can leave the strip on 8, because
   * a jump near the bottom of the pane is clamped by the maximum scroll and the
   * "nearest to the anchor" rule then picks the neighbour.
   *
   * `jumpTargetRef` holds where our own scroll landed, so its event is
   * swallowed; `suppressUntilRef` covers the animation window in between.
   */
  const jumpTargetRef = useRef<number | null>(null)
  const suppressUntilRef = useRef(0)

  const registerRef = useCallback((number: number, el: HTMLElement | null) => {
    if (el) questionRefs.current.set(number, el)
    else questionRefs.current.delete(number)
  }, [])

  const jumpTo = useCallback(
    (number: number) => {
      if (!questionNumbers.has(number)) return
      setCurrent(number)

      const el = questionRefs.current.get(number)
      const scroller = answerScrollRef.current
      if (!el || !scroller) return

      const delta = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      const top = Math.max(0, scroller.scrollTop + delta - 12)

      // Honour the "reduce motion" preference, which also keeps automated UI
      // tests deterministic because smooth scrolling is an animation.
      const reduceMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      scroller.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' })

      // An instant scroll has already settled, so read back the real (possibly
      // clamped) position; a smooth one is still animating towards `top`.
      jumpTargetRef.current = reduceMotion ? scroller.scrollTop : top
      suppressUntilRef.current = Date.now() + 900
    },
    [questionNumbers],
  )

  const handleAnswerScroll = useCallback(() => {
    const scroller = answerScrollRef.current
    if (!scroller) return

    const target = jumpTargetRef.current
    if (target !== null && Math.abs(scroller.scrollTop - target) <= 2) {
      // This event came from our own jump; consume it and ignore it.
      jumpTargetRef.current = null
      return
    }
    if (Date.now() < suppressUntilRef.current) return
    jumpTargetRef.current = null

    const anchor = scroller.getBoundingClientRect().top + 24
    let best = current
    let bestDistance = Number.POSITIVE_INFINITY
    questionRefs.current.forEach((el, number) => {
      const distance = Math.abs(el.getBoundingClientRect().top - anchor)
      if (distance < bestDistance) {
        bestDistance = distance
        best = number
      }
    })
    if (best !== current) setCurrent(best)
  }, [current])

  /* ---------------- answers & marks ---------------- */

  const answerQuestion = useCallback(
    (number: number, value: string) => setAnswers((prev) => ({ ...prev, [number]: value })),
    [setAnswers],
  )

  const toggleMark = useCallback(
    (number: number) =>
      setMarked((prev) => {
        const next = { ...prev }
        if (next[number]) delete next[number]
        else next[number] = true
        return next
      }),
    [setMarked],
  )

  const answeredCount = useMemo(
    () => questions.filter((question) => (answers[question.number] ?? '').trim() !== '').length,
    [questions, answers],
  )
  const markedCount = useMemo(
    () => questions.filter((question) => marked[question.number]).length,
    [questions, marked],
  )
  const unanswered = questions.length - answeredCount

  /* ---------------- splitter ---------------- */

  const clampRatio = (value: number) =>
    Math.min(MAX_RATIO, Math.max(MIN_RATIO, Number(value.toFixed(4))))

  const handleSplitterDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const workspace = workspaceRef.current
      if (!workspace) return
      event.preventDefault()
      const rect = workspace.getBoundingClientRect()

      const onMove = (moveEvent: PointerEvent) => {
        setSplitRatio(clampRatio((moveEvent.clientX - rect.left) / rect.width))
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        document.body.classList.remove('is-resizing')
      }

      document.body.classList.add('is-resizing')
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [setSplitRatio],
  )

  const handleSplitterKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSplitRatio((prev) => clampRatio(prev - 0.03))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setSplitRatio((prev) => clampRatio(prev + 0.03))
    }
  }

  const ratio = clampRatio(splitRatio)

  return (
    <div className="app view-enter">
      <TopBar
        examTitle={exam.title}
        partLabel={exam.passage.partLabel}
        timer={timer}
        onExit={onExit}
      />

      <div
        className="workspace"
        ref={workspaceRef}
        style={{
          gridTemplateColumns: `minmax(300px, ${ratio}fr) 8px minmax(340px, ${1 - ratio}fr)`,
        }}
      >
        <PassagePane
          passage={exam.passage}
          annotations={marks.annotations}
          labelStyle={labelStyle}
          onLabelStyleChange={setLabelStyle}
          fontScale={fontScale}
          onFontScaleChange={setFontScale}
          onToggleMark={marks.toggle}
          onSetNote={marks.putNote}
          onUpdateNote={marks.updateNote}
          onSetColor={marks.setColor}
          onRemoveAnnotation={marks.remove}
          onClearRange={marks.clearRange}
          onClearAll={marks.clearAll}
        />

        <div
          className="splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the passage and question panes"
          aria-valuenow={Math.round(ratio * 100)}
          aria-valuemin={MIN_RATIO * 100}
          aria-valuemax={MAX_RATIO * 100}
          tabIndex={0}
          onPointerDown={handleSplitterDown}
          onKeyDown={handleSplitterKey}
        >
          <span className="splitter-grip" aria-hidden="true" />
        </div>

        <AnswerPane
          passageLabel={exam.passage.partLabel}
          groups={exam.groups}
          answers={answers}
          marked={marked}
          current={current}
          scrollRef={answerScrollRef}
          onAnswer={answerQuestion}
          onToggleMark={toggleMark}
          onActivate={setCurrent}
          registerRef={registerRef}
          onScroll={handleAnswerScroll}
        />
      </div>

      <QuestionNavigator
        questions={questions}
        answers={answers}
        marked={marked}
        current={current}
        reviewMode={reviewMode}
        answeredCount={answeredCount}
        markedCount={markedCount}
        onJump={jumpTo}
        onToggleMark={toggleMark}
        onToggleReview={() => setReviewMode((prev) => !prev)}
        onSubmit={() => setShowSubmitConfirm(true)}
      />

      {showSubmitConfirm && (
        <ConfirmDialog
          title="Submit your paper?"
          message={
            unanswered > 0
              ? `You have answered ${answeredCount} of ${questions.length} questions. ` +
                `${unanswered} question${unanswered === 1 ? ' is' : 's are'} still blank and will be marked wrong. ` +
                'Your answers cannot be changed after submitting.'
              : `All ${questions.length} questions are answered. You can still go back and check them, but once submitted the paper is marked and you cannot change your answers.`
          }
          confirmLabel="Submit and see results"
          onConfirm={() => {
            setShowSubmitConfirm(false)
            submit(false)
          }}
          onCancel={() => setShowSubmitConfirm(false)}
        />
      )}
    </div>
  )
}
