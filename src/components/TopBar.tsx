import type { ExamTimer } from '../hooks/useExamTimer'
import { formatClock } from '../lib/format'
import { IconClock, IconHome, IconPause, IconPlay, IconReset } from './Icons'

interface TopBarProps {
  examTitle: string
  partLabel: string
  timer: ExamTimer
  /** Leave the exam and return to the main menu. */
  onExit: () => void
}

/** Test chrome: candidate banner on the left, countdown clock on the right. */
export default function TopBar({ examTitle, partLabel, timer, onExit }: TopBarProps) {
  const { remaining, running } = timer
  const state = remaining <= 60 ? 'is-critical' : remaining <= 300 ? 'is-warning' : ''

  return (
    <header className="topbar">
      <button type="button" className="btn btn-menu" onClick={onExit} title="Back to the main menu">
        <IconHome size={14} />
        Menu
      </button>

      <div className="brand">
        <span className="brand-mark">IELTS</span>
        <span className="brand-rule" aria-hidden="true" />
        <span className="brand-test">Reading</span>
        <span className="brand-exam">
          {examTitle} · {partLabel}
        </span>
      </div>

      <div className="topbar-right">
        <div className={`timer ${state}`} role="timer" aria-live="off">
          <IconClock size={20} />
          <div className="timer-text">
            <span className="timer-label">Time remaining</span>
            <span className="timer-clock">{formatClock(remaining)}</span>
          </div>
        </div>
        <div className="timer-controls">
          <button
            type="button"
            className="btn btn-light"
            onClick={timer.toggle}
            title={running ? 'Pause the countdown' : 'Start the countdown'}
          >
            {running ? <IconPause size={14} /> : <IconPlay size={14} />}
            {running ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            className="btn btn-ghost-light"
            onClick={() => timer.reset()}
            title="Reset the countdown"
          >
            <IconReset size={14} />
            Reset
          </button>
        </div>
      </div>
    </header>
  )
}
