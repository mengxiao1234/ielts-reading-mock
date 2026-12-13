import { useState } from 'react'
import type { AppSettings } from '../types'
import ConfirmDialog from './ConfirmDialog'
import { IconArrowLeft, IconReset, IconTrash, IconTrophy } from './Icons'
import { storagePlaceLabel } from '../lib/desktop'

interface SettingsViewProps {
  settings: AppSettings
  articleCount: number
  recordCount: number
  onUpdate: (patch: Partial<AppSettings>) => void
  onRestoreBuiltin: () => void
  onResetAllProgress: () => void
  onClearHistory: () => void
  onBack: () => void
}

const FONT_MIN = 0.85
const FONT_MAX = 1.7

export default function SettingsView({
  settings,
  articleCount,
  recordCount,
  onUpdate,
  onRestoreBuiltin,
  onResetAllProgress,
  onClearHistory,
  onBack,
}: SettingsViewProps) {
  const [confirm, setConfirm] = useState<'reset' | 'history' | null>(null)

  const stepFont = (delta: number) => {
    const next = Math.min(FONT_MAX, Math.max(FONT_MIN, Number((settings.defaultFontScale + delta).toFixed(2))))
    onUpdate({ defaultFontScale: next })
  }

  return (
    <div className="view view-page view-enter">
      <header className="view-header">
        <button type="button" className="btn btn-soft" onClick={onBack}>
          <IconArrowLeft size={14} />
          Menu
        </button>
        <div className="view-header-main">
          <h1 className="view-title">Settings</h1>
          <p className="view-sub">Defaults for new passages, and everything stored in {storagePlaceLabel()}.</p>
        </div>
      </header>

      <div className="view-body">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Test defaults</h2>
            <p className="panel-sub">Used when an article has no saved preference of its own.</p>
          </div>

          <div className="panel-row">
            <div className="panel-row-main">
              <span className="panel-row-label">Time limit for imported articles</span>
              <span className="panel-row-hint">
                Applied when a passage is imported. The sample passage keeps its own 20 minutes.
              </span>
            </div>
            <div className="panel-row-control panel-row-control-narrow">
              <input
                type="number"
                className="input"
                min={1}
                max={180}
                value={settings.defaultDurationMin}
                onChange={(event) =>
                  onUpdate({ defaultDurationMin: Number(event.target.value) || 1 })
                }
              />
              <span className="panel-unit">min</span>
            </div>
          </div>

          <div className="panel-row">
            <div className="panel-row-main">
              <span className="panel-row-label">Paragraph labels</span>
              <span className="panel-row-hint">
                A B C follows the IELTS convention; 1 2 3 is easier to scan.
              </span>
            </div>
            <div className="panel-row-control">
              <div className="tool-group" role="group" aria-label="Default paragraph labels">
                <button
                  type="button"
                  className={`seg-btn${settings.defaultLabelStyle === 'letter' ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ defaultLabelStyle: 'letter' })}
                >
                  A B C
                </button>
                <button
                  type="button"
                  className={`seg-btn${settings.defaultLabelStyle === 'number' ? ' is-active' : ''}`}
                  onClick={() => onUpdate({ defaultLabelStyle: 'number' })}
                >
                  1 2 3
                </button>
              </div>
            </div>
          </div>

          <div className="panel-row">
            <div className="panel-row-main">
              <span className="panel-row-label">Passage text size</span>
              <span className="panel-row-hint">
                Currently {Math.round(settings.defaultFontScale * 100)}%.
              </span>
            </div>
            <div className="panel-row-control">
              <div className="tool-group" role="group" aria-label="Default text size">
                <button
                  type="button"
                  className="seg-btn"
                  onClick={() => stepFont(-0.1)}
                  disabled={settings.defaultFontScale <= FONT_MIN}
                >
                  A−
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  onClick={() => stepFont(0.1)}
                  disabled={settings.defaultFontScale >= FONT_MAX}
                >
                  A+
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Library &amp; saved data</h2>
            <p className="panel-sub">
              {articleCount} article{articleCount === 1 ? '' : 's'} · {recordCount} recorded attempt
              {recordCount === 1 ? '' : 's'} · stored in {storagePlaceLabel()} only.
            </p>
          </div>

          <div className="panel-row">
            <div className="panel-row-main">
              <span className="panel-row-label">Restore the built-in sample passage</span>
              <span className="panel-row-hint">
                Adds “Charting the Deep” back with its 13 questions if you deleted it.
              </span>
            </div>
            <div className="panel-row-control">
              <button type="button" className="btn btn-soft" onClick={onRestoreBuiltin}>
                <IconReset size={14} />
                Restore
              </button>
            </div>
          </div>

          <div className="panel-row panel-row-danger">
            <div className="panel-row-main">
              <span className="panel-row-label">Reset answers, marks and notes</span>
              <span className="panel-row-hint">
                Clears saved answers for every article. Your articles and history stay.
              </span>
            </div>
            <div className="panel-row-control">
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => setConfirm('reset')}
              >
                <IconTrash size={14} />
                Reset
              </button>
            </div>
          </div>

          <div className="panel-row panel-row-danger">
            <div className="panel-row-main">
              <span className="panel-row-label">Clear attempt history</span>
              <span className="panel-row-hint">
                Removes all {recordCount} recorded attempt{recordCount === 1 ? '' : 's'}.
              </span>
            </div>
            <div className="panel-row-control">
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => setConfirm('history')}
                disabled={recordCount === 0}
              >
                <IconTrophy size={14} />
                Clear
              </button>
            </div>
          </div>
        </section>

        <p className="settings-footnote">
          This stage does not mark answers yet — scores are entered by hand on the History page.
        </p>
      </div>

      {confirm === 'reset' && (
        <ConfirmDialog
          title="Reset all saved answers?"
          message="Answers, marked questions, highlights, underlines and notes will be cleared for every article. Your imported articles and recorded attempts are kept."
          confirmLabel="Reset everything"
          danger
          onConfirm={() => {
            onResetAllProgress()
            setConfirm(null)
          }}
          onCancel={() => setConfirm(null)}
        />
      )}

      {confirm === 'history' && (
        <ConfirmDialog
          title="Clear attempt history?"
          message={`All ${recordCount} recorded attempt${recordCount === 1 ? '' : 's'} will be deleted. This cannot be undone.`}
          confirmLabel="Clear history"
          danger
          onConfirm={() => {
            onClearHistory()
            setConfirm(null)
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
