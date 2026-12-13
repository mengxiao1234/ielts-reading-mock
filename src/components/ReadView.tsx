import type { AppSettings, Exam, ParagraphLabelStyle } from '../types'
import PassagePane from './PassagePane'
import { usePersistentState } from '../hooks/usePersistentState'
import { useAnnotations } from '../hooks/useAnnotations'
import { IconArrowLeft, IconEye, IconHome } from './Icons'

interface ReadViewProps {
  exam: Exam
  settings: AppSettings
  onBackToPrep: () => void
  onExit: () => void
}

/**
 * Read-only practice: the passage with the full marking toolset, but no
 * questions, no answer pane and no countdown. Useful for a passage that has no
 * question set yet, and for straight reading practice.
 *
 * Annotations use the same per-article storage keys as the exam view, so marks
 * made here show up when the same passage is practised later.
 */
export default function ReadView({ exam, settings, onBackToPrep, onExit }: ReadViewProps) {
  const [labelStyle, setLabelStyle] = usePersistentState<ParagraphLabelStyle>(
    `${exam.id}:labelStyle`,
    settings.defaultLabelStyle,
  )
  const [fontScale, setFontScale] = usePersistentState<number>(
    `${exam.id}:fontScale`,
    settings.defaultFontScale,
  )
  const marks = useAnnotations(`${exam.id}:annotations`)

  return (
    <div className="app view-enter read-app">
      <header className="topbar">
        <button
          type="button"
          className="btn btn-menu"
          onClick={onBackToPrep}
          title="Back to the pre-game lobby"
        >
          <IconArrowLeft size={14} />
          Prepare
        </button>
        <div className="brand">
          <span className="brand-mark">IELTS</span>
          <span className="brand-rule" aria-hidden="true" />
          <span className="brand-test">Reading</span>
          <span className="brand-exam">{exam.passage.title}</span>
        </div>
        <div className="topbar-right">
          <span className="read-badge">
            <IconEye size={13} />
            Read only · untimed
          </span>
          <button
            type="button"
            className="btn btn-ghost-light"
            onClick={onExit}
            title="Back to the main menu"
          >
            <IconHome size={14} />
            Menu
          </button>
        </div>
      </header>

      <main className="read-body">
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
      </main>
    </div>
  )
}
